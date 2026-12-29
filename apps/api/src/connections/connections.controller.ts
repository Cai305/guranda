import { Controller, Get, Headers, NotFoundException, Param, Post, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { gatewayKey } from '../automation-gateway/gateway-key';
import { ConnectionsService } from './connections.service';
import type { StepName } from './connections.service';

const STEPS: StepName[] = ['book', 'calendar', 'offer'];

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// No user session here. Steps are for n8n: they need the shared gateway key and
// the one-time ticket of a run that is in progress right now.
@Controller('connections')
export class ConnectionsController {
  constructor(private connections: ConnectionsService) {}

  /** Whether the n8n round trip works. Says nothing but that. */
  @Get('health')
  health() {
    return this.connections.health();
  }

  @Post('steps/:step')
  step(
    @Param('step') step: StepName,
    @Headers('x-gateway-key') key = '',
    @Headers('x-connection-ticket') ticket = '',
  ) {
    const expected = gatewayKey();
    if (!expected || !same(key, expected)) throw new UnauthorizedException();
    if (!STEPS.includes(step)) throw new NotFoundException();
    return this.connections.step(ticket, step);
  }
}
