import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { HttpException, UseGuards } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { GameSocketGuard, attachGameSocketAuth } from '../common/game-socket-auth';
import { PrismaService } from '../prisma.service';
import { LudoPlayer, LudoService, LudoSettings } from './ludo.service';

/** `userId`, `displayName` and `avatarUrl` are stamped on by GameSocketGuard from the login token. */
type Signed<T = object> = T & LudoPlayer;
type InGame<T = object> = Signed<T & { gameId: string }>;

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/ludo',
})
@UseGuards(GameSocketGuard)
export class LudoGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  constructor(
    private readonly ludo: LudoService,
    private readonly prisma: PrismaService,
  ) {}

  afterInit(server: Server) {
    attachGameSocketAuth(server, this.prisma);
    this.ludo.onUpdate((game) => this.server.to(game.id).emit('game_updated', game));
  }

  handleDisconnect(client: Socket) {
    this.ludo.removeFromQueue(client.id);
  }

  /** Runs an action and tells the caller why if it can't be done. */
  private async attempt(client: Socket, work: () => Promise<unknown>) {
    try {
      await work();
    } catch (error) {
      const message = error instanceof HttpException ? error.message : 'That did not work. Try again.';
      if (!(error instanceof HttpException)) console.error('Ludo:', error);
      client.emit('ludo_error', { message });
    }
  }

  private player(data: LudoPlayer): LudoPlayer {
    return { userId: data.userId, displayName: data.displayName, avatarUrl: data.avatarUrl };
  }

  @SubscribeMessage('join_queue')
  async handleJoinQueue(@MessageBody() data: Signed<LudoSettings>, @ConnectedSocket() client: Socket) {
    await this.attempt(client, async () => {
      const match = await this.ludo.joinQueue(data, this.player(data), client.id);
      if (!match) return;
      for (const socketId of match.socketIds) {
        this.server.to(socketId).emit('match_found', { gameId: match.game.id });
      }
    });
  }

  @SubscribeMessage('leave_queue')
  handleLeaveQueue(@ConnectedSocket() client: Socket) {
    this.ludo.removeFromQueue(client.id);
  }

  @SubscribeMessage('start_ai_game')
  async handleStartAIGame(@MessageBody() data: Signed<LudoSettings>, @ConnectedSocket() client: Socket) {
    await this.attempt(client, async () => {
      const game = await this.ludo.startAIGame(data, this.player(data));
      client.emit('game_created', { gameId: game.id });
    });
  }

  @SubscribeMessage('create_room')
  async handleCreateRoom(@MessageBody() data: Signed<LudoSettings>, @ConnectedSocket() client: Socket) {
    await this.attempt(client, async () => {
      const game = await this.ludo.createRoom(data, this.player(data));
      client.emit('game_created', { gameId: game.id });
    });
  }

  @SubscribeMessage('join_room')
  async handleJoinRoom(@MessageBody() data: Signed<{ code: string }>, @ConnectedSocket() client: Socket) {
    await this.attempt(client, async () => {
      const game = await this.ludo.joinRoom(data.code, this.player(data));
      client.emit('game_created', { gameId: game.id });
    });
  }

  @SubscribeMessage('join_game')
  async handleJoinGame(@MessageBody() data: InGame, @ConnectedSocket() client: Socket) {
    await this.attempt(client, async () => {
      await client.join(data.gameId);
      const game = await this.ludo.getGame(data.gameId);
      if (game) client.emit('game_updated', game);
      await this.ludo.ensureRunning(data.gameId);
    });
  }

  @SubscribeMessage('start_room')
  async handleStartRoom(@MessageBody() data: InGame, @ConnectedSocket() client: Socket) {
    await this.attempt(client, () => this.ludo.startRoom(data.gameId, data.userId));
  }

  @SubscribeMessage('leave_game')
  async handleLeaveGame(@MessageBody() data: InGame, @ConnectedSocket() client: Socket) {
    await this.attempt(client, () => this.ludo.leave(data.gameId, data.userId));
  }

  @SubscribeMessage('roll_dice')
  async handleRollDice(@MessageBody() data: InGame, @ConnectedSocket() client: Socket) {
    await this.attempt(client, async () => {
      if (!(await this.ludo.rollDice(data.gameId, data.userId))) {
        client.emit('invalid_action', { reason: 'roll' });
      }
    });
  }

  @SubscribeMessage('move_token')
  async handleMoveToken(
    @MessageBody() data: InGame<{ tokenIndex: number }>,
    @ConnectedSocket() client: Socket,
  ) {
    await this.attempt(client, async () => {
      if (!(await this.ludo.moveToken(data.gameId, data.userId, data.tokenIndex))) {
        client.emit('invalid_action', { reason: 'move' });
      }
    });
  }

  @SubscribeMessage('rematch')
  async handleRematch(@MessageBody() data: InGame, @ConnectedSocket() client: Socket) {
    await this.attempt(client, async () => {
      const state = await this.ludo.rematch(data.gameId, data.userId);
      if (!state) return;
      if (state.gameId) this.server.to(data.gameId).emit('rematch_ready', { gameId: state.gameId });
      else this.server.to(data.gameId).emit('rematch_state', state);
    });
  }

  // Reactions and table chat are not stored: they belong to the match being
  // played. Only the people at the table may send them; anyone watching sees them.

  @SubscribeMessage('send_emoji')
  async handleSendEmoji(@MessageBody() data: InGame<{ emoji: string }>) {
    const emoji = String(data.emoji || '').slice(0, 8);
    if (!emoji || !(await this.ludo.isPlayer(data.gameId, data.userId))) return;
    this.server.to(data.gameId).emit('emoji_received', { userId: data.userId, emoji });
  }

  @SubscribeMessage('send_chat')
  async handleSendChat(@MessageBody() data: InGame<{ text: string }>) {
    const text = String(data.text || '').trim().slice(0, 200);
    if (!text || !(await this.ludo.isPlayer(data.gameId, data.userId))) return;
    this.server.to(data.gameId).emit('chat_received', {
      userId: data.userId,
      displayName: data.displayName,
      text,
    });
  }
}
