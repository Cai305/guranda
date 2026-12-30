import { Injectable, OnModuleInit, BadRequestException } from '@nestjs/common';
import { ToolRegistryService } from '../tool-registry/tool-registry.service';
import { defineTools } from '../tool-registry/define-tools';
import { RideService } from './ride.service';
import { RideSocialService } from './ride-social.service';
import { PrismaService } from '../prisma.service';
import { geocodeAddress } from '../common/geocoding';

@Injectable()
export class RideAiToolsProvider implements OnModuleInit {
  constructor(
    private registry: ToolRegistryService,
    private ride: RideService,
    private social: RideSocialService,
    private prisma: PrismaService,
  ) {}

  /** Who the user means: a username, or the name of someone they already chat with. */
  private async person(userId: string, who: string): Promise<{ id: string; name: string }> {
    const wanted = String(who ?? '').trim().replace(/^@/, '');
    if (!wanted) throw new BadRequestException('Say who it is for');
    const select = { id: true, username: true, profile: { select: { displayName: true } } } as const;
    const byUsername = await this.prisma.user.findFirst({
      where: { username: { equals: wanted, mode: 'insensitive' } },
      select,
    });
    const matches = byUsername
      ? [byUsername]
      : await this.prisma.user.findMany({
          where: {
            id: { not: userId },
            profile: { displayName: { equals: wanted, mode: 'insensitive' } },
            chatMemberships: { some: { chat: { type: 'DIRECT', members: { some: { userId } } } } },
          },
          select,
          take: 2,
        });
    if (matches.length !== 1) {
      throw new BadRequestException(`I can't tell who "${wanted}" is. Ask the user for their username.`);
    }
    return { id: matches[0].id, name: matches[0].profile?.displayName || matches[0].username };
  }

  private async places(pickupAddress: string, dropoffAddress: string) {
    const [pickup, dropoff] = await Promise.all([geocodeAddress(pickupAddress), geocodeAddress(dropoffAddress)]);
    if (!pickup)
      throw new BadRequestException(
        `Couldn't find a location matching pickup address "${pickupAddress}" — ask for a more specific address.`,
      );
    if (!dropoff)
      throw new BadRequestException(
        `Couldn't find a location matching dropoff address "${dropoffAddress}" — ask for a more specific address.`,
      );
    return {
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      pickupAddress,
      dropoffLat: dropoff.lat,
      dropoffLng: dropoff.lng,
      dropoffAddress,
    };
  }

  onModuleInit() {
    this.registry.registerMany(
      defineTools('ride', [
        {
          name: 'request',
          description:
            'Book a ride that the user pays for, for themselves or for someone else. Fill both addresses from what the user told you; ask if the pickup is unclear. Requires approval.',
          inputSchema: {
            type: 'object',
            properties: {
              pickupAddress: {
                type: 'string',
                description: 'Where to pick the user up',
              },
              dropoffAddress: {
                type: 'string',
                description: 'Where the user is going',
              },
              rideClass: {
                type: 'string',
                enum: ['GO', 'COMFORT', 'XL'],
                description: 'Type of car. GO unless the user asks for comfort or needs room for more than four.',
              },
              forPerson: {
                type: 'string',
                description:
                  'Only when the ride is for someone else: their username or name. Omit when the user is the one travelling.',
              },
            },
            required: ['pickupAddress', 'dropoffAddress'],
          },
          permissionKey: 'ride.book',
          legacyAliases: ['rideBook'],
          sensitive: true,
          defaultGranted: false,
          renderAs: 'ride-status',
          handler: async (ctx, input) => {
            const passengerId = input.forPerson ? (await this.person(ctx.userId, input.forPerson)).id : undefined;
            // Fare is computed server-side from the coordinates — never
            // passed in here, same rule as the REST path.
            return this.social.book(ctx.userId, {
              ...(await this.places(input.pickupAddress, input.dropoffAddress)),
              rideClass: input.rideClass,
              passengerId,
            });
          },
          describeAction: (input) =>
            `Request a ride${input.forPerson ? ` for ${input.forPerson}` : ''} from "${input.pickupAddress}" to "${input.dropoffAddress}"${input.forPerson ? ', paid from your wallet' : ''}`,
          describeResult: (input, output) =>
            `Ride requested${input.forPerson ? ` for ${input.forPerson}, who has been told in your chat` : ''} (id ${output.id.slice(0, 8)}), fare ${output.fare} R. Status: ${output.status} — from "${input.pickupAddress}" to "${input.dropoffAddress}". The user can track it in the Ride module.`,
        },
        {
          name: 'ask',
          description:
            'Ask another person to book and pay for a ride for the user. It sends that person a request in chat, which they can book or decline. Requires approval.',
          inputSchema: {
            type: 'object',
            properties: {
              person: { type: 'string', description: 'Who to ask: their username or name' },
              pickupAddress: { type: 'string', description: 'Where the user needs to be picked up' },
              dropoffAddress: { type: 'string', description: 'Where the user is going' },
              rideClass: { type: 'string', enum: ['GO', 'COMFORT', 'XL'] },
            },
            required: ['person', 'pickupAddress', 'dropoffAddress'],
          },
          permissionKey: 'ride.book',
          sensitive: true,
          defaultGranted: false,
          handler: async (ctx, input) => {
            const asked = await this.person(ctx.userId, input.person);
            return this.social.ask(ctx.userId, {
              ...(await this.places(input.pickupAddress, input.dropoffAddress)),
              rideClass: input.rideClass,
              toUserId: asked.id,
            });
          },
          describeAction: (input) =>
            `Ask ${input.person} to book you a ride from "${input.pickupAddress}" to "${input.dropoffAddress}"`,
          describeResult: (_input, output) =>
            `Sent ${output.askedName} a ride request, about R${output.fare}. They can book or decline it in your chat.`,
        },
        {
          name: 'status',
          description: "Check the user's currently active ride, if any.",
          inputSchema: { type: 'object', properties: {} },
          permissionKey: 'ride.read',
          sensitive: false,
          defaultGranted: true,
          renderAs: 'ride-status',
          handler: (ctx) => this.ride.getActiveRideForRider(ctx.userId),
          describeResult: (_i, output) =>
            output
              ? `Active ride: ${output.status} — from "${output.pickupAddress}" to "${output.dropoffAddress}".`
              : 'No active ride right now.',
        },
      ]),
    );
  }
}
