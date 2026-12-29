import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { identityOf } from '../common/game-socket-auth';

/**
 * Runs before every chat and call event. Overwrites each "who am I" field with
 * the identity proven by the login token, so a client can never act as another
 * user by typing their id into a message.
 */
@Injectable()
export class ChatSocketGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const ws = context.switchToWs();
    const me = identityOf(ws.getClient<Socket>());
    if (!me) throw new WsException('Sign in again.');

    const data = ws.getData<unknown>();
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const d = data as Record<string, unknown>;
      // Always set, not only when present: a missing id must not reach a query as "any user".
      d.userId = me.userId;
      d.senderId = me.userId;
      d.callerId = me.userId;
      if ('callerName' in d) d.callerName = me.displayName;
    }
    return true;
  }
}
