import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { BlocksService } from '../blocks/blocks.service';
import { ChatService } from '../chat/chat.service';
import { ChatGateway } from '../chat/chat.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { RideService } from './ride.service';
import { RideGateway } from './ride.gateway';
import { sendCategorizedPush } from '../common/push';

// Decoded by apps/mobile/src/components/cards/RideChatCards.tsx. A card only
// carries an id: what it shows comes from the server, so a typed-in copy of the
// JSON shows nothing.
const ASK_CARD = '__rideAskCard';
const TRIP_CARD = '__rideCard';

const ASK_TTL_MS = 30 * 60_000;
/** Booking or asking for someone lands in their chat, so it is limited. */
const MAX_PER_WINDOW = 6;
const WINDOW_MS = 10 * 60_000;

/** Everything to do with rides between two people. */
@Injectable()
export class RideSocialService {
  private sent = new Map<string, number[]>();

  constructor(
    private prisma: PrismaService,
    private ride: RideService,
    private gateway: RideGateway,
    private chat: ChatService,
    private chatGateway: ChatGateway,
    private notifications: NotificationsService,
    private blocks: BlocksService,
  ) {}

  private limit(userId: string) {
    const recent = (this.sent.get(userId) ?? []).filter((t) => t > Date.now() - WINDOW_MS);
    if (recent.length >= MAX_PER_WINDOW) {
      throw new BadRequestException("That's a lot of ride requests. Try again in a few minutes.");
    }
    this.sent.set(userId, [...recent, Date.now()]);
  }

  private async nameOf(userId: string) {
    return this.chat.getDisplayName(userId);
  }

  /** In the notification list, and on their phone if they allow it. */
  private async tell(userId: string, type: string, title: string, body: string, data: Record<string, string>) {
    await this.notifications.create(userId, type, title, body, data);
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { expoPushToken: true } });
    if (user?.expoPushToken) {
      await sendCategorizedPush(this.prisma, userId, 'social', user.expoPushToken, title, body, { type, ...data });
    }
  }

  /** Posts a card into the two people's direct chat, as the sender. */
  private async postCard(senderId: string, otherId: string, card: object) {
    const chat = await this.chat.createDirectChat(senderId, otherId);
    await this.chatGateway.joinUserSockets(senderId, chat.id);
    await this.chatGateway.joinUserSockets(otherId, chat.id);
    const message = await this.chat.sendMessage(senderId, chat.id, JSON.stringify(card));
    this.chatGateway.broadcastNewMessage(chat.id, message);
    return chat.id;
  }

  /** Books a trip, for yourself or for someone else, and tells everyone who needs to know. */
  async book(bookerId: string, data: any, requested = false) {
    // Saying yes to someone's request is not something to limit.
    const unprompted = !requested && typeof data?.passengerId === 'string' && data.passengerId !== bookerId;
    if (unprompted) this.limit(bookerId);
    const { ride, matchedDriverIds } = await this.ride.requestRide(bookerId, data);
    // Only the matched nearby drivers hear about this request.
    this.gateway.notifyDrivers(matchedDriverIds, 'rideRequested', RideService.forDriver(ride));

    if (ride.passengerId) {
      this.gateway.broadcastToUser(ride.passengerId, 'rideBooked', ride);
      // The trip is booked; a failure to announce it must not undo that.
      try {
        const name = await this.nameOf(bookerId);
        const chatId = await this.postCard(bookerId, ride.passengerId, { [TRIP_CARD]: true, rideId: ride.id });
        await this.tell(
          ride.passengerId,
          'ride.booked',
          `${name} booked you a ride`,
          `To ${ride.dropoffAddress}. Open Ride for your start code.`,
          { rideId: ride.id, chatId },
        );
      } catch (e) {
        console.warn('ride: could not tell the passenger', (e as Error).message);
      }
    }
    return ride;
  }

  /** Asks another person to book (and pay for) a ride for you. */
  async ask(askerId: string, data: any) {
    const askedId = data?.toUserId;
    if (typeof askedId !== 'string' || !askedId) throw new BadRequestException('Choose who to ask');
    if (askedId === askerId) throw new BadRequestException('Ask someone else, or just book it yourself');
    const asked = await this.prisma.user.findUnique({ where: { id: askedId }, select: { id: true } });
    if (!asked) throw new NotFoundException('That person could not be found');
    if (await this.blocks.isBlockedEitherDirection(askerId, askedId)) {
      throw new ForbiddenException("You can't ask this person");
    }
    const trip = this.ride.quote(data);
    const pickupAddress = String(data.pickupAddress ?? '').trim().slice(0, 200);
    const dropoffAddress = String(data.dropoffAddress ?? '').trim().slice(0, 200);
    if (!pickupAddress || !dropoffAddress) throw new BadRequestException('Choose both a pickup and a destination');
    this.limit(askerId);

    // A newer request replaces the one still waiting.
    await this.prisma.rideAsk.updateMany({
      where: { askerId, askedId, status: 'PENDING' },
      data: { status: 'CANCELLED', respondedAt: new Date() },
    });
    const ask = await this.prisma.rideAsk.create({
      data: {
        askerId,
        askedId,
        pickupLat: data.pickupLat,
        pickupLng: data.pickupLng,
        pickupAddress,
        dropoffLat: data.dropoffLat,
        dropoffLng: data.dropoffLng,
        dropoffAddress,
        rideClass: trip.rideClass,
      },
    });

    const name = await this.nameOf(askerId);
    const chatId = await this.postCard(askerId, askedId, { [ASK_CARD]: true, askId: ask.id });
    await this.tell(
      askedId,
      'ride.ask',
      `${name} asked you for a ride`,
      `To ${dropoffAddress}, about R${trip.fare.toFixed(2)}.`,
      { askId: ask.id, chatId, personId: askerId, personName: name },
    );
    return this.view(ask);
  }

  private async view(ask: any) {
    const [askerName, askedName, trip] = await Promise.all([
      this.nameOf(ask.askerId),
      this.nameOf(ask.askedId),
      ask.rideId
        ? this.prisma.ride.findUnique({ where: { id: ask.rideId }, select: { status: true, fare: true } })
        : null,
    ]);
    const quote = this.ride.quote(ask);
    const expired = ask.status === 'PENDING' && Date.now() - ask.createdAt.getTime() > ASK_TTL_MS;
    return {
      id: ask.id,
      status: expired ? 'EXPIRED' : ask.status,
      askerId: ask.askerId,
      askedId: ask.askedId,
      askerName,
      askedName,
      pickupAddress: ask.pickupAddress,
      dropoffAddress: ask.dropoffAddress,
      rideClass: quote.rideClass,
      rideClassName: quote.rideClassName,
      fare: trip?.fare ?? quote.fare,
      rideId: ask.rideId,
      rideStatus: trip?.status ?? null,
    };
  }

  private async askOf(userId: string, id: string) {
    const ask = await this.prisma.rideAsk.findUnique({ where: { id } });
    if (!ask || (ask.askerId !== userId && ask.askedId !== userId)) {
      throw new NotFoundException('Ride request not found');
    }
    return ask;
  }

  async getAsk(userId: string, id: string) {
    return this.view(await this.askOf(userId, id));
  }

  /** Booking it is the yes: the person asked pays, the person asking travels. */
  async respond(userId: string, id: string, accept: boolean) {
    const ask = await this.askOf(userId, id);
    if (ask.askedId !== userId) throw new ForbiddenException('Only the person asked can answer this');
    if (ask.status === 'PENDING' && Date.now() - ask.createdAt.getTime() > ASK_TTL_MS) {
      await this.prisma.rideAsk.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      throw new BadRequestException('This request is too old. Ask them to send it again.');
    }
    // Claim it first so two taps can't book two cars.
    const claim = await this.prisma.rideAsk.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: accept ? 'BOOKED' : 'DECLINED', respondedAt: new Date() },
    });
    if (!claim.count) throw new BadRequestException('This request has already been answered');

    if (accept) {
      try {
        const ride = await this.book(userId, {
          pickupLat: ask.pickupLat,
          pickupLng: ask.pickupLng,
          pickupAddress: ask.pickupAddress,
          dropoffLat: ask.dropoffLat,
          dropoffLng: ask.dropoffLng,
          dropoffAddress: ask.dropoffAddress,
          rideClass: ask.rideClass,
          passengerId: ask.askerId,
        }, true);
        await this.prisma.rideAsk.update({ where: { id }, data: { rideId: ride.id } });
      } catch (e) {
        await this.prisma.rideAsk.update({ where: { id }, data: { status: 'PENDING', respondedAt: null } });
        throw e;
      }
    } else {
      const name = await this.nameOf(userId);
      await this.tell(
        ask.askerId,
        'ride.declined',
        `${name} can't book your ride`,
        `Your request to ${ask.dropoffAddress} was declined.`,
        { askId: id },
      );
    }
    return this.view(await this.askOf(userId, id));
  }

  async cancelAsk(userId: string, id: string) {
    const ask = await this.askOf(userId, id);
    if (ask.askerId !== userId) throw new ForbiddenException('Only the person asking can cancel this');
    const done = await this.prisma.rideAsk.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'CANCELLED', respondedAt: new Date() },
    });
    if (!done.count) throw new BadRequestException('This request has already been answered');
    return this.view(await this.askOf(userId, id));
  }

  /** What a trip card shows, to the two people paying for or taking it. */
  async getTrip(userId: string, rideId: string) {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride || (ride.riderId !== userId && ride.passengerId !== userId)) {
      throw new NotFoundException('Ride not found');
    }
    const [bookerName, passengerName] = await Promise.all([
      this.nameOf(ride.riderId),
      this.nameOf(ride.passengerId ?? ride.riderId),
    ]);
    return {
      id: ride.id,
      status: ride.status,
      arrived: !!ride.arrivedAt,
      bookerId: ride.riderId,
      passengerId: ride.passengerId ?? ride.riderId,
      bookerName,
      passengerName,
      pickupAddress: ride.pickupAddress,
      dropoffAddress: ride.dropoffAddress,
      fare: ride.fare,
    };
  }
}
