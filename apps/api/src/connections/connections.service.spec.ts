import { ConnectionsService } from './connections.service';

const flight = {
  id: 'f1',
  flightNumber: 'LA101',
  origin: 'Johannesburg',
  destination: 'Cape Town',
  departureTime: new Date('2030-01-01T05:00:00Z'),
  arrivalTime: new Date('2030-01-01T07:00:00Z'),
  price: 1450,
};

type N8n = (service: ConnectionsService, ticket: string) => Promise<'COMPLETED' | 'FAILED'>;

function setup(n8n: N8n, permissions: Record<string, boolean> = {}) {
  const book = jest.fn().mockResolvedValue({ id: 'b1' });
  const remind = jest.fn().mockResolvedValue({});
  const prisma: any = {
    travelFlight: { findUnique: jest.fn().mockResolvedValue(flight) },
    aiAgent: { findUnique: jest.fn().mockResolvedValue({ permissions }) },
  };
  const registry: any = {
    getTool: (name: string) => ({ handler: name === 'calendar.create' ? remind : book }),
  };
  const gateway: any = {
    trigger: jest.fn(async (_user: string, _key: string, payload: any) => ({
      status: await n8n(service, payload.ticket),
    })),
  };
  const service = new ConnectionsService(prisma, registry, gateway);
  const run = () => service.run('u1', 'travel.bookFlight', { flightId: 'f1' });
  return { service, run, book, remind, gateway };
}

describe('ConnectionsService', () => {
  const webhook = process.env.N8N_CONNECTIONS_WEBHOOK_URL;
  beforeAll(() => (process.env.N8N_CONNECTIONS_WEBHOOK_URL = 'http://n8n.test/webhook'));
  afterAll(() => (process.env.N8N_CONNECTIONS_WEBHOOK_URL = webhook));

  it('books once, and runs the steps n8n asks for, even if it asks twice', async () => {
    const t = setup(async (s, ticket) => {
      await Promise.all([s.step(ticket, 'book'), s.step(ticket, 'book')]);
      await s.step(ticket, 'calendar');
      await s.step(ticket, 'calendar');
      await s.step(ticket, 'offer');
      return 'COMPLETED';
    });
    const { output, notes } = await t.run();
    expect(output).toEqual({ id: 'b1' });
    expect(t.book).toHaveBeenCalledTimes(1);
    expect(t.remind).toHaveBeenCalledTimes(1);
    expect(notes.join('\n')).toContain('Ride to the airport');
  });

  it('leaves out a connected step that the workflow does not ask for', async () => {
    const t = setup(async (s, ticket) => {
      await s.step(ticket, 'book');
      return 'COMPLETED';
    });
    expect((await t.run()).notes).toEqual([]);
    expect(t.remind).not.toHaveBeenCalled();
  });

  it('books and adds to the calendar itself when n8n cannot be reached', async () => {
    const t = setup(async () => 'FAILED');
    await t.run();
    expect(t.book).toHaveBeenCalledTimes(1);
    expect(t.remind).toHaveBeenCalledTimes(1);
  });

  it('does not book twice when n8n fails after booking', async () => {
    const t = setup(async (s, ticket) => {
      await s.step(ticket, 'book');
      return 'FAILED';
    });
    await t.run();
    expect(t.book).toHaveBeenCalledTimes(1);
  });

  it('reports a refused booking and adds nothing to the calendar', async () => {
    const t = setup(async (s, ticket) => {
      expect(await s.step(ticket, 'book')).toEqual({ ok: false, error: 'Insufficient R balance' });
      return 'FAILED';
    });
    t.book.mockRejectedValue(new Error('Insufficient R balance'));
    await expect(t.run()).rejects.toThrow('Insufficient R balance');
    expect(t.book).toHaveBeenCalledTimes(1);
    expect(t.remind).not.toHaveBeenCalled();
  });

  it('kills the ticket when the run ends, and rejects unknown ones', async () => {
    let used = '';
    const t = setup(async (_s, ticket) => {
      used = ticket;
      return 'COMPLETED';
    });
    await t.run();
    expect((await t.service.step(used, 'book')).ok).toBe(false);
    expect((await t.service.step('made-up', 'book')).ok).toBe(false);
    expect(t.book).toHaveBeenCalledTimes(1);
  });

  it('respects calendar access being switched off', async () => {
    const t = setup(async () => 'FAILED', { 'calendar.edit': false });
    await t.run();
    expect(t.remind).not.toHaveBeenCalled();
    expect(await t.service.describe('u1', 'travel.bookFlight', { flightId: 'f1' })).not.toContain('calendar');
  });
});
