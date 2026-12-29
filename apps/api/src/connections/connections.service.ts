import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma.service';
import { ToolRegistryService } from '../tool-registry/tool-registry.service';
import { AutomationGatewayService } from '../automation-gateway/automation-gateway.service';
import { gatewayKey } from '../automation-gateway/gateway-key';
import { BookingDetails, CONNECTIONS, Connection, Offer, formatWhen } from './connections';

export type StepName = 'book' | 'calendar' | 'offer';

interface Run {
  userId: string;
  toolName: string;
  input: any;
  connection: Connection;
  /** The approved action itself. Set once, so it can never run twice. */
  booking?: Promise<any>;
  details?: Promise<BookingDetails | null>;
  calendar?: Promise<string[]>;
  offer?: Offer;
}

const N8N_TIMEOUT_MS = 25_000;

/**
 * The hand-off between an approved action and n8n. Each run gets a one-time
 * ticket that can only perform that action and its connected steps; the ticket
 * dies with the request. The API keeps the money rules and runs the action
 * itself, so if n8n is down or misconfigured the action still happens exactly
 * once.
 */
@Injectable()
export class ConnectionsService {
  private readonly logger = new Logger(ConnectionsService.name);
  private readonly runs = new Map<string, Run>();

  constructor(
    private prisma: PrismaService,
    private registry: ToolRegistryService,
    private gateway: AutomationGatewayService,
  ) {}

  private checked?: { at: number; result: Promise<{ n8n: string }> };

  /**
   * A full round trip with a made-up ticket: only a published workflow with the
   * right key, able to reach this API, comes back with "expired". Nothing runs.
   */
  health(): Promise<{ n8n: string }> {
    if (!this.checked || Date.now() - this.checked.at > 30_000) {
      this.checked = { at: Date.now(), result: this.probe() };
    }
    return this.checked.result;
  }

  private async probe(): Promise<{ n8n: string }> {
    const url = process.env.N8N_CONNECTIONS_WEBHOOK_URL;
    const key = gatewayKey();
    if (!url || !key) return { n8n: 'not configured' };
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-gateway-key': key },
        body: JSON.stringify({ ticket: 'health-check', kind: 'other' }),
        signal: AbortSignal.timeout(10_000),
      });
      const data: any = await res.json().catch(() => null);
      return { n8n: data?.error === 'This ticket has expired.' ? 'ready' : `not ready (${res.status})` };
    } catch {
      return { n8n: 'unreachable' };
    }
  }

  handles(toolName: string): boolean {
    return toolName in CONNECTIONS;
  }

  /** The approval prompt: what will be booked, and what else it will touch. */
  async describe(userId: string, toolName: string, input: any): Promise<string | null> {
    const connection = CONNECTIONS[toolName];
    const details = await connection?.details?.(this.prisma, input).catch(() => null);
    if (!details) return null;
    const calendar = details.calendar && (await this.mayUseCalendar(userId));
    return `Book ${details.summary}${calendar ? ', and add it to your calendar' : ''}`;
  }

  async run(userId: string, toolName: string, input: any): Promise<{ output: any; notes: string[] }> {
    const run: Run = { userId, toolName, input, connection: CONNECTIONS[toolName] };
    const ticket = randomBytes(32).toString('hex');
    try {
      const orchestrated = await this.orchestrate(ticket, run);
      const output = await this.book(run);
      // n8n chooses the connected steps. Without it, do what the approval promised.
      if (!orchestrated) {
        await this.calendar(run);
        await this.makeOffer(run);
      }
      const notes = run.calendar ? await run.calendar : [];
      if (run.offer) {
        notes.push(`Offer this next as a card button labelled "${run.offer.label}" with the prompt "${run.offer.prompt}".`);
      }
      return { output, notes };
    } finally {
      this.runs.delete(ticket);
    }
  }

  /** Called by the n8n workflow, authorised by the run's ticket. */
  async step(ticket: string, step: StepName): Promise<{ ok: boolean; result?: any; error?: string }> {
    const run = this.runs.get(ticket);
    if (!run) return { ok: false, error: 'This ticket has expired.' };
    try {
      if (step === 'book') {
        const output = await this.book(run);
        return { ok: true, result: { bookingId: output?.id ?? null } };
      }
      // Follow-ups only ever follow a successful booking.
      if (!run.booking) return { ok: false, error: 'Nothing has been booked yet.' };
      await run.booking;
      if (step === 'calendar') return { ok: true, result: await this.calendar(run) };
      return { ok: true, result: (await this.makeOffer(run)) ?? null };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'The action failed.' };
    }
  }

  private async orchestrate(ticket: string, run: Run): Promise<boolean> {
    if (!process.env.N8N_CONNECTIONS_WEBHOOK_URL) return false;
    this.runs.set(ticket, run);
    try {
      const execution = await this.gateway.trigger(
        run.userId,
        'connections',
        { ticket, kind: run.connection.kind, action: run.toolName },
        { timeoutMs: N8N_TIMEOUT_MS },
      );
      if (execution.status === 'COMPLETED' && run.booking) return true;
      // A refused booking also lands here; book() below reports the reason.
      if (!run.booking) this.logger.warn(`n8n did not run ${run.toolName}: ${execution.errorMessage ?? 'no booking step called'}`);
    } catch (e: any) {
      this.logger.warn(`n8n unavailable for ${run.toolName}: ${e?.message}`);
    }
    return false;
  }

  private book(run: Run): Promise<any> {
    if (!run.booking) {
      // Read the details first: booking can change what they are read from.
      run.details = Promise.resolve(run.connection.details?.(this.prisma, run.input) ?? null).catch(() => null);
      run.booking = run.details.then(() =>
        this.registry.getTool(run.toolName).handler({ userId: run.userId }, run.input),
      );
    }
    return run.booking;
  }

  private calendar(run: Run): Promise<string[]> {
    run.calendar ??= this.addToCalendar(run);
    return run.calendar;
  }

  private async makeOffer(run: Run): Promise<Offer | undefined> {
    run.offer = (await run.details)?.offer;
    return run.offer;
  }

  private async permissions(userId: string): Promise<Record<string, boolean>> {
    const agent = await this.prisma.aiAgent.findUnique({ where: { userId } });
    return (agent?.permissions || {}) as Record<string, boolean>;
  }

  /** The approval prompt names the calendar, so only an explicit "off" blocks it. */
  private async mayUseCalendar(userId: string): Promise<boolean> {
    const perms = await this.permissions(userId);
    return perms['calendar.edit'] !== false && perms['calendarEdit'] !== false;
  }

  private async addToCalendar(run: Run): Promise<string[]> {
    const entry = (await run.details)?.calendar;
    if (!entry || !(await this.mayUseCalendar(run.userId))) return [];
    const ctx = { userId: run.userId };
    const notes: string[] = [];

    const remindAt = new Date(
      Math.max(entry.start.getTime() - entry.remindMinutesBefore * 60_000, Date.now() + 60_000),
    );
    try {
      await this.registry.getTool('calendar.create').handler(ctx, {
        title: entry.title,
        fireAtIso: remindAt.toISOString(),
        prepNote: `Starts ${formatWhen(entry.start)}${entry.location ? ` at ${entry.location}` : ''}`,
      });
      notes.push(`Added to their Guranda calendar: "${entry.title}", reminder ${formatWhen(remindAt)}.`);
    } catch (e: any) {
      this.logger.warn(`Calendar reminder failed: ${e?.message}`);
      notes.push('Adding it to their calendar failed.');
    }

    // Writing to a third-party account needs that permission explicitly.
    if ((await this.permissions(run.userId))['googleCalendar.createEvent']) {
      try {
        await this.registry.getTool('googleCalendar.createEvent').handler(ctx, {
          title: entry.title,
          startTime: entry.start.toISOString(),
          endTime: entry.end.toISOString(),
          location: entry.location,
        });
        notes.push('Also added to their Google Calendar.');
      } catch (e: any) {
        this.logger.warn(`Google Calendar skipped: ${e?.message}`);
      }
    }
    return notes;
  }
}
