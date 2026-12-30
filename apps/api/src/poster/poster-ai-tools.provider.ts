import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { ToolRegistryService } from '../tool-registry/tool-registry.service';
import { defineTools } from '../tool-registry/define-tools';
import { catalogText, posterDraft, posterInputProperties, PosterEvent } from './poster-draft';

@Injectable()
export class PosterAiToolsProvider implements OnModuleInit {
  constructor(
    private registry: ToolRegistryService,
    private prisma: PrismaService,
  ) {}

  /** By id, or by name among upcoming events. Listings are public, so no event permission is needed. */
  private async event(input: any): Promise<PosterEvent | undefined> {
    const id = typeof input?.eventId === 'string' ? input.eventId : '';
    const name = typeof input?.eventName === 'string' ? input.eventName.trim() : '';
    // The assistant often just writes the event's name on the poster. A line that
    // is exactly an upcoming event's title is that event.
    const lines: string[] = Array.isArray(input?.texts)
      ? input.texts.filter((t: unknown) => typeof t === 'string' && t.trim().length > 3).map((t: string) => t.trim())
      : [];
    const titles = name
      ? [{ title: { contains: name, mode: 'insensitive' as const } }]
      : lines.map((t) => ({ title: { equals: t, mode: 'insensitive' as const } }));
    if (!id && !titles.length) return undefined;
    const e = id
      ? await this.prisma.eventListing.findUnique({ where: { id } })
      : await this.prisma.eventListing.findFirst({
          where: { OR: titles, startsAt: { gt: new Date() } },
          orderBy: { startsAt: 'asc' },
        });
    if (!e && id) throw new NotFoundException('No event has that id. Pass eventName instead.');
    // A name that matches nothing is still worth a poster.
    if (!e) return undefined;
    return {
      id: e.id,
      title: e.title,
      category: e.category,
      venue: e.venue,
      city: e.city,
      startsAt: e.startsAt.toISOString(),
    };
  }

  onModuleInit() {
    this.registry.registerMany(
      defineTools('poster', [
        {
          name: 'poster.design',
          description:
            'Design a poster, invite, flyer or announcement and put it on screen for the user to finish. ' +
            'Use it whenever they ask for one, even if you know little: they finish it themselves. ' +
            'If they name an event, pass eventName: when it is listed in Guranda its date and venue are filled in ' +
            'for you, so there is no need to search first, and leave texts out unless they ask for particular words. ' +
            'Never invent a date, time, price or place. Nothing is posted or sent.\nTemplates (id: sample lines):\n' +
            catalogText(),
          inputSchema: {
            type: 'object',
            properties: {
              ...posterInputProperties,
              eventName: { type: 'string', description: 'The name of the event the poster is for' },
              eventId: { type: 'string', description: 'Its id, if you already have it' },
            },
            required: ['templateId'],
          },
          permissionKey: 'poster.design',
          sensitive: false,
          defaultGranted: true,
          renderAs: 'poster-draft',
          handler: async (_ctx, input) => posterDraft(input, await this.event(input)),
          describeResult: () =>
            'A poster draft is on screen with its own button to open and edit it. It is not posted or sent anywhere. ' +
            'Do not show a card about it or add buttons: just say in one short sentence that it is ready.',
        },
      ]),
    );
  }
}
