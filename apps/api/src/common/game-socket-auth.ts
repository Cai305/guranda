import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { WsException } from '@nestjs/websockets';
import type { Namespace, Server, Socket } from 'socket.io';
import { JWT_SECRET } from '../auth/jwt-secret';
import type { PrismaService } from '../prisma.service';

/**
 * Who a game / mini-app socket belongs to, taken from the login token and the
 * user's real profile — never from what the client says in a message.
 *
 * Before this, every game gateway (Ludo, Pool, Word Battle, Cards, …) trusted a
 * `userId` and `displayName` typed into each message by the app, so anyone could
 * play, roll dice or resign "as" another user, and names/photos could be made up.
 *
 *   afterInit(server) { attachGameSocketAuth(server, this.prisma); }   // proves the token once
 *   @UseGuards(GameSocketGuard)                                        // stamps the identity onto every message
 */
export interface SocketIdentity {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
}

const jwt = new JwtService({ secret: JWT_SECRET });

export function identityOf(client: Socket): SocketIdentity | null {
  return (client.data?.identity as SocketIdentity | undefined) ?? null;
}

/** Who the handshake's login token belongs to, or null if it has none that is valid. */
async function identify(socket: Socket, prisma: PrismaService): Promise<SocketIdentity | null> {
  try {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return null;
    const payload = jwt.verify<{ sub: string }>(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true } } },
    });
    if (!user) return null;
    return {
      userId: user.id,
      displayName: user.profile?.displayName || user.username,
      avatarUrl: user.profile?.avatarUrl ?? null,
    };
  } catch {
    return null;
  }
}

/** Namespace middleware: the connection is refused unless the handshake carries a valid login token. */
export function attachGameSocketAuth(server: Server | Namespace, prisma: PrismaService) {
  server.use(async (socket: Socket, next: (err?: Error) => void) => {
    const identity = await identify(socket, prisma);
    if (!identity) return next(new Error('unauthorized'));
    socket.data.identity = identity;
    next();
  });
}

/**
 * For channels anyone may watch: every connection is let in, and only a valid
 * token gives it an identity. The gateway must check identityOf() before it
 * accepts anything the socket sends.
 */
export function attachOptionalSocketAuth(server: Server | Namespace, prisma: PrismaService) {
  server.use(async (socket: Socket, next: (err?: Error) => void) => {
    socket.data.identity = await identify(socket, prisma);
    next();
  });
}

/**
 * Runs before every message handler: rejects sockets with no verified identity and overwrites any
 * "who am I" fields in the payload with the verified ones, so handlers can keep reading
 * `data.userId` / `data.displayName` safely.
 */
@Injectable()
export class GameSocketGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const ws = context.switchToWs();
    const client = ws.getClient<Socket>();
    const me = identityOf(client);
    if (!me) throw new WsException('Sign in again to play.');

    const data = ws.getData<unknown>();
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const d = data as Record<string, unknown>;
      d.userId = me.userId;
      d.displayName = me.displayName;
      d.avatarUrl = me.avatarUrl ?? undefined;
      // other spellings of "the caller" used by individual games
      if ('hostId' in d) d.hostId = me.userId;
      if ('requesterId' in d) d.requesterId = me.userId;
      if ('hostDisplayName' in d) d.hostDisplayName = me.displayName;
      if ('hostAvatarUrl' in d) d.hostAvatarUrl = me.avatarUrl ?? undefined;
      if ('name' in d) d.name = me.displayName;
    }
    return true;
  }
}
