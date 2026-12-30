import { PosterAiToolsProvider } from './poster-ai-tools.provider';

const listed = {
  id: 'e1',
  title: 'Sunset Sessions',
  category: 'Festival',
  venue: 'Zoo Lake',
  city: 'Johannesburg',
  startsAt: new Date('2030-01-04T17:00:00Z'),
};

const setup = () => {
  let tool: any;
  const prisma: any = {
    eventListing: {
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async ({ where }) => {
        const hit = where.OR.some(({ title }: any) => {
          const wanted = (title.equals ?? title.contains).toLowerCase();
          const actual = listed.title.toLowerCase();
          return title.equals ? actual === wanted : actual.includes(wanted);
        });
        return hit ? listed : null;
      }),
    },
  };
  const registry: any = { registerMany: (tools: any[]) => (tool = tools[0]) };
  new PosterAiToolsProvider(registry, prisma).onModuleInit();
  return { prisma, design: (input: any) => tool.handler({ userId: 'u1' }, input) };
};

describe('poster.design and events', () => {
  it('fills in an event named by the assistant', async () => {
    const draft = await setup().design({ templateId: 'event-invited', eventName: 'sunset' });
    expect(draft.event).toMatchObject({ id: 'e1', venue: 'Zoo Lake' });
  });

  it('recognises an event written as a line of the poster', async () => {
    const draft = await setup().design({
      templateId: 'event-invited',
      texts: ["YOU'RE INVITED", 'Sunset Sessions', 'Date and venue'],
    });
    expect(draft.event?.id).toBe('e1');
  });

  it('does not attach an event to words that only resemble its title', async () => {
    const draft = await setup().design({ templateId: 'event-invited', texts: ['Sunset', 'Our sunset braai'] });
    expect(draft.event).toBeUndefined();
  });

  it('still makes the poster when the named event is not listed', async () => {
    const draft = await setup().design({ templateId: 'event-invited', eventName: 'Nowhere Fest' });
    expect(draft).toMatchObject({ templateId: 'event-invited' });
    expect(draft.event).toBeUndefined();
  });

  it('refuses an id that matches no event', async () => {
    await expect(setup().design({ templateId: 'event-invited', eventId: 'gone' })).rejects.toThrow('No event has that id');
  });
});
