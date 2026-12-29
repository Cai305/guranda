import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Namespace, Server, Socket } from 'socket.io';
import { randomUUID } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma.service';
import { JWT_SECRET } from '../auth/jwt-secret';
import { attachOptionalSocketAuth, identityOf, type SocketIdentity } from '../common/game-socket-auth';
import { mentionsAi } from '../chat/chat-ai.service';
import { LiveAiService, LIVE_AI_ID, LIVE_AI_NAME, type LiveComment } from './live-ai.service';

const MAX_COMMENT = 500;
const RECENT_KEPT = 20;

// Real-time layer for Guranda Live: room-scoped chat and reactions,
// plus the "stream ended" signal broadcast when a host stops.
// Namespaced like ChessGateway so event names never collide with
// the default chat/presence gateway.
//
// Anyone may connect and watch. Sending anything needs a login: who the sender
// is comes from their token, never from what the message claims.
@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/live',
})
export class LiveGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  constructor(
    private prisma: PrismaService,
    private liveAi: LiveAiService,
  ) {}

  afterInit(server: Server) {
    attachOptionalSocketAuth(server, this.prisma);
  }

  // roomName -> the last few comments, so @ai knows what is being talked about.
  private recent = new Map<string, LiveComment[]>();

  private remember(roomName: string, comment: LiveComment) {
    const list = this.recent.get(roomName) ?? [];
    list.push(comment);
    if (list.length > RECENT_KEPT) list.splice(0, list.length - RECENT_KEPT);
    this.recent.set(roomName, list);
  }

  /** The signed-in sender, if they are in this room. Otherwise tells them why not. */
  private sender(client: Socket, roomName: string): SocketIdentity | null {
    const me = identityOf(client);
    if (!me) {
      client.emit('live_chat_refused', { message: 'Sign in again to chat in this live.' });
      return null;
    }
    return client.rooms.has(roomName) ? me : null;
  }

  // roomName -> userId -> { socketId, username } — the live viewer roster,
  // same pattern as CardsGateway's roomParticipants. Lets the host/mod
  // panel show who's actually here, and lets kick/ban target a specific
  // socket rather than broadcasting blind.
  private roomParticipants = new Map<
    string,
    Map<string, { socketId: string; username: string }>
  >();
  // socket.id -> { roomName, userId } — reverse lookup so a disconnect
  // (tab closed, app backgrounded) can find and clean up its roster entry
  // without the client having to explicitly emit leave_live_room first.
  private socketMeta = new Map<string, { roomName: string; userId: string }>();
  // roomName -> Set<userId> currently chat-muted — cached here (rather than
  // hit the DB on every message) and kept in sync by LiveService calling
  // setMuted() right after it persists a mute/unmute.
  private mutedUsers = new Map<string, Set<string>>();

  // ── Watercooler shared state + staff signals ───────────────────────────
  // roomName -> the room's shared presentation state (current slide, song,
  // offer, stock...). Only host/moderators can change it, and only through
  // the authenticated REST routes in LiveController — never straight from a
  // socket, because this gateway does not verify the userId a client claims.
  private wcState = new Map<string, Record<string, unknown>>();
  // roomName -> recent viewer signals, so a moderator who opens the live
  // late still sees what is waiting (song requests, hands up...).
  private wcSignals = new Map<string, Array<Record<string, unknown>>>();
  private jwt = new JwtService({ secret: JWT_SECRET });

  isMuted(roomName: string, userId: string): boolean {
    return !!this.mutedUsers.get(roomName)?.has(userId);
  }

  /** A chat message that used a command (@host / @all / @mods). Same event as a comment, plus `mention`. */
  emitMention(
    roomName: string,
    msg: { senderId: string; senderName: string; text: string; command: string; role: string },
  ) {
    const out = {
      id: randomUUID(),
      senderId: msg.senderId,
      senderName: msg.senderName,
      text: msg.text,
      ts: Date.now(),
      mention: { command: msg.command, role: msg.role },
    };
    this.remember(roomName, { senderName: msg.senderName, text: msg.text });
    this.server.to(roomName).emit('live_chat_message', out);
    return out;
  }

  getWcState(roomName: string) {
    return this.wcState.get(roomName) ?? {};
  }

  patchWcState(roomName: string, patch: Record<string, unknown>) {
    const next = { ...this.getWcState(roomName), ...patch };
    this.wcState.set(roomName, next);
    this.server.to(roomName).emit('wc_state', next);
    return next;
  }

  /** Relay a viewer/staff signal to the host and moderators only. */
  sendStaffSignal(roomName: string, signal: Record<string, unknown>) {
    const list = this.wcSignals.get(roomName) ?? [];
    list.push(signal);
    if (list.length > 150) list.splice(0, list.length - 150);
    this.wcSignals.set(roomName, list);
    this.server.to(`${roomName}#staff`).emit('wc_signal', signal);
  }

  // A host/moderator socket proves who it is with a real JWT, then joins the
  // staff-only socket.io room that signals are delivered to.
  @SubscribeMessage('wc_staff_join')
  async handleStaffJoin(
    @MessageBody() data: { roomName: string; token: string },
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const payload = this.jwt.verify<{ sub: string }>(data.token);
      if (!(await this.canModerate(data.roomName, payload.sub))) {
        client.emit('wc_staff_denied');
        return;
      }
      client.join(`${data.roomName}#staff`);
      client.emit('wc_staff_ok', { signals: this.wcSignals.get(data.roomName) ?? [] });
    } catch {
      client.emit('wc_staff_denied');
    }
  }

  getParticipantCount(roomName: string): number {
    return this.roomParticipants.get(roomName)?.size ?? 0;
  }

  handleDisconnect(client: Socket) {
    const meta = this.socketMeta.get(client.id);
    if (!meta) return;
    this.socketMeta.delete(client.id);
    const participants = this.roomParticipants.get(meta.roomName);
    if (participants && participants.get(meta.userId)?.socketId === client.id) {
      participants.delete(meta.userId);
      this.broadcastParticipants(meta.roomName);
    }
  }

  @SubscribeMessage('join_live_room')
  async handleJoin(
    @MessageBody() data: { roomName: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (typeof data?.roomName !== 'string') return;
    const me = identityOf(client);
    if (me && (await this.isBanned(data.roomName, me.userId))) {
      client.emit('live_kicked', { reason: 'banned' });
      return;
    }
    client.join(data.roomName);
    // Late joiners get the room's current shared state straight away.
    client.emit('wc_state', this.getWcState(data.roomName));
    client.emit('live_ai_state', { enabled: await this.liveAi.isEnabled(data.roomName) });
    if (!me) return; // watching only: not on the roster
    let participants = this.roomParticipants.get(data.roomName);
    if (!participants) {
      participants = new Map();
      this.roomParticipants.set(data.roomName, participants);
    }
    participants.set(me.userId, { socketId: client.id, username: me.displayName });
    this.socketMeta.set(client.id, { roomName: data.roomName, userId: me.userId });
    this.broadcastParticipants(data.roomName);
  }

  private async isBanned(roomName: string, userId: string): Promise<boolean> {
    const room = await this.prisma.liveRoom.findUnique({ where: { roomName }, select: { id: true } });
    if (!room) return false;
    return !!(await this.prisma.liveRoomModerationAction.findUnique({
      where: { roomId_userId_type: { roomId: room.id, userId, type: 'BANNED' } },
    }));
  }

  @SubscribeMessage('leave_live_room')
  handleLeave(
    @MessageBody() data: { roomName: string },
    @ConnectedSocket() client: Socket,
  ) {
    client.leave(data.roomName);
    this.handleDisconnect(client);
  }

  private broadcastParticipants(roomName: string) {
    const participants = this.roomParticipants.get(roomName);
    const list = participants
      ? Array.from(participants.entries()).map(([userId, p]) => ({
          userId,
          username: p.username,
        }))
      : [];
    this.server.to(roomName).emit('live_participants_update', { participants: list });
  }

  @SubscribeMessage('live_chat_message')
  handleChatMessage(
    @MessageBody() data: { roomName: string; text: string },
    @ConnectedSocket() client: Socket,
  ) {
    const text = typeof data?.text === 'string' ? data.text.trim().slice(0, MAX_COMMENT) : '';
    if (!text) return;
    const me = this.sender(client, data.roomName);
    if (!me || this.isMuted(data.roomName, me.userId)) return;
    this.server.to(data.roomName).emit('live_chat_message', {
      id: randomUUID(),
      senderId: me.userId,
      senderName: me.displayName,
      text,
      ts: Date.now(),
    });
    this.remember(data.roomName, { senderName: me.displayName, text });
    if (mentionsAi(text)) void this.answerAi(client, data.roomName, me, text);
  }

  /** Puts the AI's reply in the chat, or tells the asker why there isn't one. */
  private async answerAi(client: Socket, roomName: string, me: SocketIdentity, text: string) {
    const question = { senderName: me.displayName, text };
    const enabled = await this.liveAi.isEnabled(roomName);
    if (enabled) this.server.to(roomName).emit('live_ai_thinking', { thinking: true });
    try {
      const reply = await this.liveAi.answer(roomName, me.userId, question, this.recent.get(roomName) ?? []);
      if (!reply) return;
      this.remember(roomName, { senderName: LIVE_AI_NAME, text: reply });
      this.server.to(roomName).emit('live_chat_message', {
        id: randomUUID(),
        senderId: LIVE_AI_ID,
        senderName: LIVE_AI_NAME,
        text: reply,
        ts: Date.now(),
        ai: true,
        replyTo: question,
      });
    } catch (e: any) {
      client.emit('live_chat_refused', { message: e?.message });
    } finally {
      if (enabled) this.server.to(roomName).emit('live_ai_thinking', { thinking: false });
    }
  }

  /** Called when the host flips the switch (LiveController, after saving it). */
  setAiEnabled(roomName: string, enabled: boolean) {
    this.server.to(roomName).emit('live_ai_state', { enabled });
    if (!enabled) this.server.to(roomName).emit('live_ai_thinking', { thinking: false });
  }

  @SubscribeMessage('delete_chat_message')
  async handleDeleteChatMessage(
    @MessageBody() data: { roomName: string; messageId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const me = identityOf(client);
    if (!me || !(await this.canModerate(data.roomName, me.userId))) return;
    this.server.to(data.roomName).emit('live_chat_message_deleted', {
      messageId: data.messageId,
    });
  }

  private async canModerate(roomName: string, userId: string): Promise<boolean> {
    const room = await this.prisma.liveRoom.findUnique({ where: { roomName } });
    if (!room) return false;
    if (room.hostId === userId) return true;
    const mod = await this.prisma.liveRoomModerator.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
    });
    return !!mod;
  }

  @SubscribeMessage('live_reaction')
  handleReaction(
    @MessageBody() data: { roomName: string; emoji: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (typeof data?.emoji !== 'string' || !this.sender(client, data.roomName)) return;
    this.server.to(data.roomName).emit('live_reaction', { emoji: data.emoji.slice(0, 16) });
  }

  broadcastRoomEnded(roomName: string) {
    this.recent.delete(roomName);
    this.liveAi.forget(roomName);
    this.wcState.delete(roomName);
    this.wcSignals.delete(roomName);
    this.server.to(roomName).emit('live_room_ended');
  }

  // Generic event relay used by every category feature (pinned
  // product/food, linked game, scoreboard, quizzes, polls,
  // predictions, job postings, questions) — one socket.io room per
  // LiveKit roomName, one event name per feature so viewer screens
  // only need to subscribe to the events their category cares about.
  broadcastToRoom(roomName: string, event: string, payload: any) {
    this.server.to(roomName).emit(event, payload);
  }

  /** Deliver an event to the host and moderators only. */
  broadcastToStaff(roomName: string, event: string, payload: any) {
    this.server.to(`${roomName}#staff`).emit(event, payload);
  }

  @SubscribeMessage('live_audio_room_event')
  async handleAudioRoomEvent(
    @MessageBody() data: { roomName: string; type: string; payload: any },
    @ConnectedSocket() client: Socket,
  ) {
    if (!['raise_hand', 'lower_hand', 'allocate_time'].includes(data?.type)) return;
    const me = this.sender(client, data.roomName);
    if (!me) return;
    let payload: { username: string; durationMs?: number };
    if (data.type === 'raise_hand') {
      payload = { username: me.displayName }; // only ever your own hand
    } else {
      const target = String(data.payload?.username ?? '');
      const own = data.type === 'lower_hand' && target === me.displayName;
      if (!own && !(await this.canModerate(data.roomName, me.userId))) return;
      payload =
        data.type === 'allocate_time'
          ? { username: target, durationMs: Number(data.payload?.durationMs) || 0 }
          : { username: target };
    }
    this.server.to(data.roomName).emit('live_audio_room_event', { type: data.type, payload, ts: Date.now() });
  }

  broadcastGift(
    roomName: string,
    gift: {
      giftType: string;
      icon: string;
      label: string;
      amount: number;
      senderName: string;
      message: string | null;
    },
  ) {
    this.server.to(roomName).emit('live_gift', gift);
  }

  // ── Moderation enforcement (called from LiveController after the REST
  // action persists to the DB) ────────────────────────────────────────────
  setMuted(roomName: string, userId: string, muted: boolean) {
    let set = this.mutedUsers.get(roomName);
    if (muted) {
      if (!set) {
        set = new Set();
        this.mutedUsers.set(roomName, set);
      }
      set.add(userId);
    } else {
      set?.delete(userId);
    }
  }

  kickUser(roomName: string, userId: string, reason: 'kicked' | 'banned') {
    const participant = this.roomParticipants.get(roomName)?.get(userId);
    if (!participant) return;
    // With a namespace, @WebSocketServer() is the Namespace itself and its
    // `sockets` is the id -> Socket map.
    const sockets = (this.server as unknown as Namespace).sockets;
    const socket = sockets.get(participant.socketId);
    if (!socket) return;
    socket.emit('live_kicked', { reason });
    socket.leave(roomName);
    socket.disconnect(true);
    this.roomParticipants.get(roomName)?.delete(userId);
    this.broadcastParticipants(roomName);
  }
}
