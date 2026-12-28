import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ChessService } from './chess.service';
import { JWT_SECRET } from '../auth/jwt-secret';

// The client no longer says who it is in each message — the socket proves it
// once with the login token, and every action uses that identity. (Before,
// anyone could send a move or resignation "as" another user.)
@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/chess',
})
export class ChessGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private jwt = new JwtService({ secret: JWT_SECRET });
  // gameId -> user who asked for a rematch
  private rematchAsks = new Map<string, string>();

  constructor(private readonly chess: ChessService) {}

  afterInit() {
    this.chess.events.on('update', (game: { id: string }) => {
      this.server.to(game.id).emit('game_updated', game);
    });
    this.chess.events.on(
      'match',
      (m: { whiteId: string; blackId: string; game: { id: string } }) => {
        this.server
          .to(`user:${m.whiteId}`)
          .to(`user:${m.blackId}`)
          .emit('match_found', {
            gameId: m.game.id,
            whiteId: m.whiteId,
            blackId: m.blackId,
          });
      },
    );
  }

  handleConnection(client: Socket) {
    const token = client.handshake.auth?.token as string | undefined;
    if (!token) return; // can still watch games, can't play
    try {
      const payload = this.jwt.verify<{ sub: string }>(token);
      client.data.userId = payload.sub;
      client.join(`user:${payload.sub}`);
    } catch {
      /* bad token: treated as a spectator */
    }
  }

  handleDisconnect(client: Socket) {
    this.chess.removeFromQueue(client.id);
  }

  private uid(client: Socket): string | null {
    return (client.data.userId as string | undefined) ?? null;
  }

  private deny(client: Socket) {
    client.emit('chess_error', { message: 'Sign in again to play.' });
  }

  @SubscribeMessage('find_match')
  async handleFindMatch(
    @MessageBody()
    data: { timeControl: number; increment?: number; rated?: boolean },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    const base = Math.max(0, Math.floor(Number(data?.timeControl) || 0));
    const inc = Math.max(0, Math.floor(Number(data?.increment) || 0));
    await this.chess.joinQueue(userId, client.id, base, inc, !!data?.rated);
    client.emit('searching', { base, increment: inc, rated: !!data?.rated });
  }

  @SubscribeMessage('cancel_search')
  handleCancelSearch(@ConnectedSocket() client: Socket) {
    const userId = this.uid(client);
    if (userId) this.chess.cancelSearch(userId);
    client.emit('search_cancelled', { ok: true });
  }

  @SubscribeMessage('join_game')
  async handleJoinGame(
    @MessageBody() data: { gameId: string },
    @ConnectedSocket() client: Socket,
  ) {
    await client.join(data.gameId);
    // Send the current state so a reconnect (or late joiner) catches up at once.
    const game = await this.chess.getGame(data.gameId);
    if (game) client.emit('game_updated', game);
  }

  @SubscribeMessage('chess_move')
  async handleMakeMove(
    @MessageBody()
    data: { gameId: string; from: string; to: string; promotion?: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    const game = await this.chess.makeMove(
      data.gameId,
      userId,
      data.from,
      data.to,
      data.promotion,
    );
    // Accepted moves reach everyone through the service's 'update' event.
    if (!game) client.emit('invalid_move', { gameId: data.gameId });
  }

  @SubscribeMessage('resign_game')
  async handleResign(
    @MessageBody() data: { gameId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    await this.chess.resign(data.gameId, userId);
  }

  @SubscribeMessage('abort_game')
  async handleAbort(
    @MessageBody() data: { gameId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    await this.chess.abort(data.gameId, userId);
  }

  @SubscribeMessage('offer_draw')
  async handleOfferDraw(
    @MessageBody() data: { gameId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    await this.chess.offerDraw(data.gameId, userId);
  }

  @SubscribeMessage('answer_draw')
  async handleAnswerDraw(
    @MessageBody() data: { gameId: string; accept: boolean },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    await this.chess.answerDraw(data.gameId, userId, !!data.accept);
  }

  @SubscribeMessage('request_rematch')
  async handleRequestRematch(
    @MessageBody() data: { gameId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    const game = await this.chess.rawGame(data.gameId);
    if (!game || game.status === 'active') return;
    if (game.whiteId !== userId && game.blackId !== userId) return;
    this.rematchAsks.set(data.gameId, userId);
    this.server.to(data.gameId).emit('rematch_requested', {
      gameId: data.gameId,
      requestedBy: userId,
    });
  }

  @SubscribeMessage('accept_rematch')
  async handleAcceptRematch(
    @MessageBody() data: { gameId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    const asker = this.rematchAsks.get(data.gameId);
    // Only the other player can accept, and only if a request is actually open.
    if (!asker || asker === userId) return;
    const game = await this.chess.rawGame(data.gameId);
    if (!game || (game.whiteId !== userId && game.blackId !== userId)) return;
    this.rematchAsks.delete(data.gameId);
    const next = await this.chess.createRematch(data.gameId);
    if (next) {
      this.server.to(data.gameId).emit('rematch_started', {
        gameId: next.id,
        whiteId: next.whiteId,
        blackId: next.blackId,
      });
    }
  }

  @SubscribeMessage('decline_rematch')
  handleDeclineRematch(
    @MessageBody() data: { gameId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.uid(client);
    if (!userId) return this.deny(client);
    this.rematchAsks.delete(data.gameId);
    this.server.to(data.gameId).emit('rematch_declined', {
      gameId: data.gameId,
      declinedBy: userId,
    });
  }
}
