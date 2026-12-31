import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { PrismaService } from '../prisma.service';
import { WalletsService } from '../wallets/wallets.service';
import { haversineKm } from '../common/geo';
import { BlocksService } from '../blocks/blocks.service';
import { reservedRand } from '../common/money-guards';

// Straight-line (haversine) fare model: the server has no routing API, so the
// price and ETA here are estimates, not road distance. The mobile app draws the
// real road route (OSRM) for the trip itself.
const RIDE_BASE_FARE = 15;
const RIDE_PER_KM = 8;
const AVG_SPEED_KMH = 30;
const RIDE_HOLD_TTL_MINUTES = 120; // a ride can easily outlast holdFunds's default 15min
const NEARBY_DRIVER_RADIUS_KM = 15;
const NEARBY_DRIVER_LIMIT = 20;
/** A request nobody takes is closed, so the rider is never stuck waiting. */
export const RIDE_REQUEST_TTL_MS = 3 * 60_000;
/** An "online" driver who hasn't been heard from for this long isn't really there. */
const DRIVER_STALE_MS = 10 * 60_000;
const PIN_TRIES = 5;
const PIN_LOCK_MS = 60_000;

export const RIDE_CLASSES = [
  { id: 'GO', name: 'Guranda Go', blurb: 'Everyday rides', seats: 4, multiplier: 1 },
  { id: 'COMFORT', name: 'Comfort', blurb: 'Newer cars, more legroom', seats: 4, multiplier: 1.3 },
  { id: 'XL', name: 'XL', blurb: 'Room for up to 6', seats: 6, multiplier: 1.6 },
] as const;
export type RideClassId = (typeof RIDE_CLASSES)[number]['id'];

export const RIDE_TIPS = [5, 10, 20, 50];
export const RIDE_COMPLIMENTS = ['Great conversation', 'Clean car', 'Smooth driving', 'Knew the way', 'Friendly'];

/** A Comfort or XL car can also take an everyday Go trip. */
const serves = (driverClass: string, rideClass: string) => rideClass === 'GO' || driverClass === rideClass;

// Only what the other person in the car needs to see. The full User row carries
// the password hash and contact details, and socket messages skip the HTTP
// response filter.
const PERSON = {
  select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true } } },
} as const;
const PEOPLE = { rider: PERSON, driver: PERSON, passenger: PERSON } as const;
const LIVE = ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'];
/** Trips this person is paying for or travelling on. */
const ownRides = (userId: string) => [{ riderId: userId }, { passengerId: userId }];

/** A driver deals with whoever gets into the car, not whoever paid for it. */
function asDriverSees<T extends { rider?: unknown; passenger?: unknown }>(ride: T) {
  const { passenger, ...rest } = ride;
  return passenger ? { ...rest, rider: passenger, bookedBy: rest.rider } : rest;
}
const DRIVER_CARD = {
  userId: true, vehicleMake: true, vehicleModel: true, vehiclePlate: true, vehicleColor: true,
  vehicleClass: true, rating: true, totalRides: true, currentLat: true, currentLng: true,
} as const;

const round2 = (n: number) => Math.round(n * 100) / 100;
const isCoord = (lat: unknown, lng: unknown) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat as number) <= 90 && Math.abs(lng as number) <= 180;
const minutesFor = (km: number) => Math.max(1, Math.ceil((km / AVG_SPEED_KMH) * 60));
const classOf = (id: unknown) => RIDE_CLASSES.find((c) => c.id === id) ?? RIDE_CLASSES[0];

@Injectable()
export class RideService {
  private pinFailures = new Map<string, { count: number; until: number }>();

  constructor(
    private prisma: PrismaService,
    private walletsService: WalletsService,
    private blocks: BlocksService,
  ) {}

  /** The trip as the driver may see it: the start code belongs to whoever is travelling. */
  static forDriver<T extends { pin?: string | null; rider?: unknown; passenger?: unknown }>(ride: T) {
    const { pin, ...rest } = ride;
    return { ...asDriverSees(rest), needsPin: !!pin };
  }

  async createDriverProfile(userId: string, data: any) {
    // Only vehicle details: rating, trip count and position are never taken from the client.
    const clean: Record<string, string> = {};
    for (const key of ['vehicleMake', 'vehicleModel', 'vehiclePlate', 'vehicleColor'] as const) {
      if (typeof data?.[key] === 'string') clean[key] = data[key].trim().slice(0, 40);
    }
    if (data?.vehicleClass !== undefined) clean.vehicleClass = classOf(data.vehicleClass).id;
    return this.prisma.driverProfile.upsert({
      where: { userId },
      update: clean,
      create: { ...clean, userId },
    });
  }

  async getDriverProfile(userId: string) {
    const profile = await this.prisma.driverProfile.findUnique({
      where: { userId },
    });
    // Return a default offline profile if none exists yet
    return profile ?? { userId, isOnline: false, rating: 5.0, totalRides: 0 };
  }

  async setDriverOnlineStatus(userId: string, isOnline: boolean) {
    // Upsert so drivers don't need to pre-create a profile
    return this.prisma.driverProfile.upsert({
      where: { userId },
      update: { isOnline },
      create: { userId, isOnline },
    });
  }

  private fareFor(distanceKm: number, rideClass: unknown) {
    const { multiplier } = classOf(rideClass);
    const base = round2(RIDE_BASE_FARE * multiplier);
    const fare = round2((RIDE_BASE_FARE + distanceKm * RIDE_PER_KM) * multiplier);
    return { fare, base, distance: round2(fare - base) };
  }

  private tripDistanceKm(data: any) {
    const { pickupLat, pickupLng, dropoffLat, dropoffLng } = data ?? {};
    if (!isCoord(pickupLat, pickupLng) || !isCoord(dropoffLat, dropoffLng)) {
      throw new BadRequestException('Choose both a pickup and a destination');
    }
    return round2(haversineKm(pickupLat, pickupLng, dropoffLat, dropoffLng));
  }

  /** Price and length of a trip without booking it. */
  quote(data: any) {
    const distanceKm = this.tripDistanceKm(data);
    const rideClass = classOf(data.rideClass);
    return { distanceKm, rideClass: rideClass.id, rideClassName: rideClass.name, fare: this.fareFor(distanceKm, rideClass.id).fare };
  }

  async getFareEstimate(pickupLat: number, pickupLng: number, dropoffLat: number, dropoffLng: number, riderId?: string) {
    const distanceKm = this.tripDistanceKm({ pickupLat, pickupLng, dropoffLat, dropoffLng });
    const drivers = await this.freeDriversNear(pickupLat, pickupLng, riderId);
    const options = RIDE_CLASSES.map((c) => {
      const eligible = drivers.filter((d) => serves(d.vehicleClass, c.id));
      return {
        id: c.id,
        name: c.name,
        blurb: c.blurb,
        seats: c.seats,
        ...this.fareFor(distanceKm, c.id),
        driversNearby: eligible.length,
        pickupEtaMinutes: eligible.length ? minutesFor(eligible[0].distanceKm) : null,
      };
    });
    // `fare` stays the everyday price for callers that only know one kind of ride.
    return { distanceKm, fare: options[0].fare, etaMinutes: minutesFor(distanceKm), options };
  }

  /** Online drivers with a recent position who aren't already on a trip, nearest first. */
  private async freeDriversNear(lat: number, lng: number, exceptUserId?: string, radiusKm = NEARBY_DRIVER_RADIUS_KM) {
    const [drivers, busy] = await Promise.all([
      this.prisma.driverProfile.findMany({
        where: {
          isOnline: true,
          currentLat: { not: null },
          currentLng: { not: null },
          updatedAt: { gte: new Date(Date.now() - DRIVER_STALE_MS) },
        },
      }),
      this.prisma.ride.findMany({
        where: { status: { in: ['ACCEPTED', 'IN_PROGRESS'] }, driverId: { not: null } },
        select: { driverId: true },
      }),
    ]);
    const onTrip = new Set(busy.map((r) => r.driverId));
    return drivers
      .filter((d) => d.userId !== exceptUserId && !onTrip.has(d.userId))
      .map((d) => ({ ...d, distanceKm: haversineKm(lat, lng, d.currentLat as number, d.currentLng as number) }))
      .filter((d) => d.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, NEARBY_DRIVER_LIMIT);
  }

  async getNearbyOnlineDrivers(lat: number, lng: number, exceptUserId?: string) {
    if (!isCoord(lat, lng)) return [];
    const drivers = await this.freeDriversNear(lat, lng, exceptUserId);
    return drivers.map((d) => ({
      userId: d.userId,
      lat: d.currentLat as number,
      lng: d.currentLng as number,
      vehicleModel: d.vehicleModel,
      vehicleClass: d.vehicleClass,
      rating: d.rating,
    }));
  }

  /** `riderId` pays. With `data.passengerId` it is someone else who travels. */
  async requestRide(riderId: string, data: any) {
    await this.expireStale(riderId);
    const passengerId =
      typeof data?.passengerId === 'string' && data.passengerId !== riderId ? data.passengerId : null;
    if (await this.getActiveRideForRider(riderId)) {
      throw new BadRequestException('You already have an active ride');
    }
    if (passengerId) {
      const passenger = await this.prisma.user.findUnique({ where: { id: passengerId }, select: { id: true } });
      if (!passenger) throw new NotFoundException('That person could not be found');
      if (await this.blocks.isBlockedEitherDirection(riderId, passengerId)) {
        throw new BadRequestException("You can't book a ride for this person");
      }
      await this.expireStale(passengerId);
      if (await this.getActiveRideForRider(passengerId)) {
        throw new BadRequestException('They are already on a ride');
      }
    }

    // Fare is always computed server-side from the coordinates — a
    // client-supplied fare is never trusted.
    const distanceKm = this.tripDistanceKm(data);
    const rideClass = classOf(data.rideClass).id;
    const { fare } = this.fareFor(distanceKm, rideClass);

    const wallet = await this.prisma.wallet.findUnique({ where: { userId: riderId } });
    const available = wallet ? await this.walletsService.availableBalance(wallet.id) : 0;
    if (available < fare) {
      throw new BadRequestException(
        `Not enough R for this ride — the fare is R${fare.toFixed(2)} and you have R${available.toFixed(2)}`,
      );
    }

    const ride = await this.prisma.ride.create({
      data: {
        riderId,
        passengerId,
        pickupLat: data.pickupLat,
        pickupLng: data.pickupLng,
        pickupAddress: data.pickupAddress,
        dropoffLat: data.dropoffLat,
        dropoffLng: data.dropoffLng,
        dropoffAddress: data.dropoffAddress,
        status: 'REQUESTED',
        fare,
        distanceKm,
        rideClass,
        pin: String(randomInt(1000, 10000)),
      },
      include: PEOPLE,
    });

    const drivers = await this.freeDriversNear(data.pickupLat, data.pickupLng, riderId);
    return {
      ride,
      matchedDriverIds: drivers
        .filter((d) => d.userId !== passengerId && serves(d.vehicleClass, rideClass))
        .map((d) => d.userId),
    };
  }

  /** Requests still waiting near this driver — for one who comes online after they were sent. */
  async getOpenRequests(driverId: string) {
    const profile = await this.prisma.driverProfile.findUnique({ where: { userId: driverId } });
    if (!profile?.isOnline || profile.currentLat == null || profile.currentLng == null) return [];
    const rides = await this.prisma.ride.findMany({
      where: {
        status: 'REQUESTED',
        riderId: { not: driverId },
        OR: [{ passengerId: null }, { passengerId: { not: driverId } }],
        createdAt: { gte: new Date(Date.now() - RIDE_REQUEST_TTL_MS) },
      },
      include: { rider: PERSON, passenger: PERSON },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    return rides
      .filter((r) => serves(profile.vehicleClass, r.rideClass))
      .map((r) => ({
        ...RideService.forDriver(r),
        pickupDistanceKm: round2(haversineKm(profile.currentLat!, profile.currentLng!, r.pickupLat, r.pickupLng)),
      }))
      .filter((r) => r.pickupDistanceKm <= NEARBY_DRIVER_RADIUS_KM);
  }

  /** Closes requests nobody accepted in time and returns them so people can be told. */
  async expireStale(riderId?: string) {
    const stale = await this.prisma.ride.findMany({
      where: {
        status: 'REQUESTED',
        createdAt: { lt: new Date(Date.now() - RIDE_REQUEST_TTL_MS) },
        ...(riderId ? { OR: ownRides(riderId) } : {}),
      },
      select: { id: true, riderId: true, passengerId: true },
    });
    const closed: { id: string; riderId: string; passengerId: string | null }[] = [];
    for (const ride of stale) {
      const { count } = await this.prisma.ride.updateMany({
        where: { id: ride.id, status: 'REQUESTED' },
        data: { status: 'CANCELLED', cancelledBy: 'SYSTEM', cancelReason: 'No driver accepted in time' },
      });
      if (count) closed.push(ride);
    }
    return closed;
  }

  private async driverCard(userId: string) {
    return this.prisma.driverProfile.findUnique({ where: { userId }, select: DRIVER_CARD });
  }

  private async withPeople(rideId: string) {
    const ride = await this.prisma.ride.findUniqueOrThrow({ where: { id: rideId }, include: PEOPLE });
    const driverProfile = ride.driverId ? await this.driverCard(ride.driverId) : null;
    return { ...ride, driverProfile };
  }

  async acceptRide(driverId: string, rideId: string) {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride) throw new NotFoundException('Ride not found');
    if (ride.status !== 'REQUESTED') throw new BadRequestException('Ride is no longer available');
    if (!ride.fare) throw new BadRequestException('Ride has no fare set');
    if (ride.riderId === driverId || ride.passengerId === driverId) {
      throw new BadRequestException("You can't drive your own ride");
    }

    const profile = await this.prisma.driverProfile.findUnique({ where: { userId: driverId } });
    if (!profile?.vehiclePlate) throw new BadRequestException('Add your vehicle details before accepting rides');
    if (!serves(profile.vehicleClass, ride.rideClass)) {
      throw new BadRequestException(`This trip needs a ${classOf(ride.rideClass).name} car`);
    }
    if (await this.getActiveRidesForDriver(driverId)) throw new BadRequestException('Finish your current trip first');

    const riderWallet = await this.prisma.wallet.findUnique({ where: { userId: ride.riderId } });
    if (!riderWallet) throw new BadRequestException("Rider's wallet not found");

    // Claim it first, so two drivers tapping at once can't both get the trip.
    const claim = await this.prisma.ride.updateMany({
      where: { id: rideId, status: 'REQUESTED' },
      data: { driverId, status: 'ACCEPTED', acceptedAt: new Date() },
    });
    if (!claim.count) throw new BadRequestException('Ride is no longer available');

    try {
      // Reserves the fare so it can't be spent elsewhere before completion.
      const hold = await this.walletsService.holdFunds(riderWallet.id, ride.fare, `ride:${rideId}`, RIDE_HOLD_TTL_MINUTES);
      await this.prisma.ride.update({ where: { id: rideId }, data: { fareHoldId: hold.id } });
    } catch (e) {
      await this.prisma.ride.updateMany({
        where: { id: rideId, status: 'ACCEPTED', driverId },
        data: { driverId: null, status: 'REQUESTED', acceptedAt: null },
      });
      throw e;
    }

    return this.withPeople(rideId);
  }

  private async driversRide(driverId: string, rideId: string, status: string) {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride) throw new NotFoundException('Ride not found');
    if (ride.driverId !== driverId) throw new BadRequestException('Unauthorized');
    if (ride.status !== status) throw new BadRequestException(`Ride is ${ride.status}, not ${status}`);
    return ride;
  }

  async arriveRide(driverId: string, rideId: string) {
    const ride = await this.driversRide(driverId, rideId, 'ACCEPTED');
    if (!ride.arrivedAt) await this.prisma.ride.update({ where: { id: rideId }, data: { arrivedAt: new Date() } });
    return this.withPeople(rideId);
  }

  async startRide(driverId: string, rideId: string, pin?: string) {
    const ride = await this.driversRide(driverId, rideId, 'ACCEPTED');
    if (ride.pin) {
      const failed = this.pinFailures.get(rideId);
      if (failed && failed.count >= PIN_TRIES && Date.now() < failed.until) {
        throw new BadRequestException('Too many wrong codes. Wait a minute and try again.');
      }
      if (String(pin ?? '').trim() !== ride.pin) {
        const count = failed && Date.now() < failed.until ? failed.count + 1 : 1;
        this.pinFailures.set(rideId, { count, until: Date.now() + PIN_LOCK_MS });
        throw new BadRequestException("That code doesn't match. Ask your rider to read it again.");
      }
      this.pinFailures.delete(rideId);
    }
    await this.prisma.ride.update({
      where: { id: rideId },
      data: { status: 'IN_PROGRESS', startedAt: new Date(), arrivedAt: ride.arrivedAt ?? new Date() },
    });
    return this.withPeople(rideId);
  }

  async completeRide(driverId: string, rideId: string) {
    const ride = await this.driversRide(driverId, rideId, 'IN_PROGRESS');
    if (!ride.fareHoldId || !ride.fare) throw new BadRequestException('Ride has no payment hold to settle');

    const riderWallet = await this.prisma.wallet.findUnique({ where: { userId: ride.riderId } });
    const driverWallet = await this.prisma.wallet.findUnique({ where: { userId: driverId } });
    if (!riderWallet || !driverWallet) throw new BadRequestException('Wallet not found');

    // Settles both sides and marks the hold CAPTURED in one transaction.
    // captureHold alone only debits the holder, it can't credit the driver.
    await this.prisma.$transaction(async (tx) => {
      // The status guard means a second "complete" can't charge the rider twice.
      const done = await tx.ride.updateMany({
        where: { id: rideId, status: 'IN_PROGRESS' },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      if (!done.count) throw new BadRequestException('Ride is already completed');
      await tx.wallet.update({ where: { id: riderWallet.id }, data: { balanceMasheleni: { decrement: ride.fare! } } });
      await tx.wallet.update({ where: { id: driverWallet.id }, data: { balanceMasheleni: { increment: ride.fare! } } });
      await tx.transaction.create({ data: { walletId: riderWallet.id, amount: -ride.fare!, type: 'PAYMENT', status: 'SUCCESS' } });
      await tx.transaction.create({ data: { walletId: driverWallet.id, amount: ride.fare!, type: 'RECEIVE', status: 'SUCCESS' } });
      await tx.walletHold.update({ where: { id: ride.fareHoldId! }, data: { status: 'CAPTURED', resolvedAt: new Date() } });
      await tx.driverProfile.upsert({
        where: { userId: driverId },
        update: { totalRides: { increment: 1 } },
        create: { userId: driverId, totalRides: 1 },
      });
    });

    return this.receipt(await this.withPeople(rideId));
  }

  async cancelRide(userId: string, rideId: string, cancelledBy: 'RIDER' | 'DRIVER', reason?: string) {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride) throw new NotFoundException('Ride not found');
    if (cancelledBy === 'RIDER' && ride.riderId !== userId && ride.passengerId !== userId) {
      throw new BadRequestException('Unauthorized');
    }
    if (cancelledBy === 'DRIVER' && ride.driverId !== userId) throw new BadRequestException('Unauthorized');

    const { count } = await this.prisma.ride.updateMany({
      where: { id: rideId, status: { in: ['REQUESTED', 'ACCEPTED'] } },
      data: {
        status: 'CANCELLED',
        cancelledBy,
        cancelReason: typeof reason === 'string' ? reason.trim().slice(0, 120) : null,
      },
    });
    if (!count) throw new BadRequestException(`Ride is ${ride.status} — can no longer be cancelled`);

    const fresh = await this.prisma.ride.findUniqueOrThrow({ where: { id: rideId } });
    if (fresh.fareHoldId) await this.walletsService.releaseHold(fresh.fareHoldId);
    return this.withPeople(rideId);
  }

  async rateDriver(riderId: string, rideId: string, rating: number, compliments?: string[]) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5)
      throw new BadRequestException('Rating must be an integer from 1 to 5');

    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride) throw new NotFoundException('Ride not found');
    if (ride.riderId !== riderId && ride.passengerId !== riderId) throw new BadRequestException('Unauthorized');
    if (ride.status !== 'COMPLETED') throw new BadRequestException('Ride is not completed yet');
    if (ride.riderRating != null) throw new BadRequestException('This ride has already been rated');
    if (!ride.driverId) throw new BadRequestException('Ride has no driver to rate');

    const profile = await this.prisma.driverProfile.findUnique({ where: { userId: ride.driverId } });
    if (!profile) throw new NotFoundException('Driver profile not found');

    // totalRides already counts this trip, so this is the Nth rating point
    // (an approximation: not every trip gets rated).
    const n = profile.totalRides;
    const newRating = n > 1 ? (profile.rating * (n - 1) + rating) / n : rating;
    const kept = Array.isArray(compliments) ? RIDE_COMPLIMENTS.filter((c) => compliments.includes(c)) : [];

    await this.prisma.$transaction([
      this.prisma.driverProfile.update({ where: { userId: ride.driverId }, data: { rating: round2(newRating) } }),
      this.prisma.ride.update({ where: { id: rideId }, data: { riderRating: rating, compliments: kept } }),
    ]);
    return this.receipt(await this.withPeople(rideId));
  }

  /** An optional extra from the rider's balance to the driver's, once per trip. */
  async tipDriver(riderId: string, rideId: string, amount: number) {
    if (!RIDE_TIPS.includes(amount)) throw new BadRequestException('Choose one of the tip amounts');
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride) throw new NotFoundException('Ride not found');
    if (ride.riderId !== riderId) throw new BadRequestException('Unauthorized');
    if (ride.status !== 'COMPLETED' || !ride.driverId) throw new BadRequestException('You can tip after the trip');

    const riderWallet = await this.prisma.wallet.findUnique({ where: { userId: riderId } });
    const driverWallet = await this.prisma.wallet.findUnique({ where: { userId: ride.driverId } });
    if (!riderWallet || !driverWallet) throw new BadRequestException('Wallet not found');
    const available = await this.walletsService.availableBalance(riderWallet.id);
    if (available < amount) throw new BadRequestException(`Not enough R for that tip — you have R${available.toFixed(2)}`);

    await this.prisma.$transaction(async (tx) => {
      const marked = await tx.ride.updateMany({ where: { id: rideId, tip: 0 }, data: { tip: amount } });
      if (!marked.count) throw new BadRequestException('You already tipped for this trip');
      await tx.wallet.update({ where: { id: riderWallet.id, balanceMasheleni: { gte: Number(amount) + (await reservedRand(tx, { id: riderWallet.id })) } }, data: { balanceMasheleni: { decrement: amount } } });
      await tx.wallet.update({ where: { id: driverWallet.id }, data: { balanceMasheleni: { increment: amount } } });
      await tx.transaction.create({ data: { walletId: riderWallet.id, amount: -amount, type: 'PAYMENT', status: 'SUCCESS' } });
      await tx.transaction.create({ data: { walletId: driverWallet.id, amount, type: 'RECEIVE', status: 'SUCCESS' } });
    });
    return this.receipt(await this.withPeople(rideId));
  }

  private receipt<T extends { distanceKm: number | null; rideClass: string; startedAt: Date | null; completedAt: Date | null; pin?: string | null }>(ride: T) {
    const { pin: _pin, ...rest } = ride;
    const parts = this.fareFor(ride.distanceKm ?? 0, ride.rideClass);
    return {
      ...rest,
      rideClassName: classOf(ride.rideClass).name,
      breakdown: { base: parts.base, distance: parts.distance },
      durationMinutes:
        ride.startedAt && ride.completedAt
          ? Math.max(1, Math.round((ride.completedAt.getTime() - ride.startedAt.getTime()) / 60_000))
          : null,
    };
  }

  /** Past trips, newest first, from one side of the car. */
  async getHistory(userId: string, role: 'rider' | 'driver') {
    const rides = await this.prisma.ride.findMany({
      where: {
        ...(role === 'driver' ? { driverId: userId } : { OR: ownRides(userId) }),
        status: { in: ['COMPLETED', 'CANCELLED'] },
      },
      include: PEOPLE,
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return rides.map((r) => (role === 'driver' ? asDriverSees(this.receipt(r)) : this.receipt(r)));
  }

  async getDriverSummary(driverId: string) {
    // "Today" runs on South African time (UTC+2, no daylight saving).
    const offset = 2 * 3_600_000;
    const midnight = new Date(Math.floor((Date.now() + offset) / 86_400_000) * 86_400_000 - offset);
    const [today, profile] = await Promise.all([
      this.prisma.ride.findMany({
        where: { driverId, status: 'COMPLETED', completedAt: { gte: midnight } },
        select: { fare: true, tip: true },
      }),
      this.prisma.driverProfile.findUnique({ where: { userId: driverId } }),
    ]);
    return {
      todayTrips: today.length,
      todayEarnings: round2(today.reduce((sum, r) => sum + (r.fare ?? 0) + r.tip, 0)),
      rating: profile?.rating ?? 5,
      totalRides: profile?.totalRides ?? 0,
    };
  }

  listPlaces(userId: string) {
    return this.prisma.savedPlace.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
  }

  async savePlace(userId: string, data: any) {
    const label = String(data?.label ?? '').trim().slice(0, 30);
    const address = String(data?.address ?? '').trim().slice(0, 200);
    if (!label || !address || !isCoord(data?.lat, data?.lng)) throw new BadRequestException('Choose a place to save');
    return this.prisma.savedPlace.upsert({
      where: { userId_label: { userId, label } },
      update: { address, lat: data.lat, lng: data.lng },
      create: { userId, label, address, lat: data.lat, lng: data.lng },
    });
  }

  async removePlace(userId: string, id: string) {
    await this.prisma.savedPlace.deleteMany({ where: { id, userId } });
    return { removed: true };
  }

  /** Persists a driver's live position — called continuously while online, independent of any active ride. */
  async updateDriverLocation(userId: string, lat: number, lng: number) {
    return this.prisma.driverProfile.upsert({
      where: { userId },
      update: { currentLat: lat, currentLng: lng },
      create: { userId, currentLat: lat, currentLng: lng },
    });
  }

  async getActiveRidesForDriver(driverId: string) {
    const ride = await this.prisma.ride.findFirst({
      where: { driverId, status: { in: ['ACCEPTED', 'IN_PROGRESS'] } },
      include: PEOPLE,
    });
    return ride ? RideService.forDriver(ride) : null;
  }

  async getActiveRideForRider(riderId: string) {
    const ride = await this.prisma.ride.findFirst({
      where: {
        OR: ownRides(riderId),
        status: { in: LIVE },
      },
      include: PEOPLE,
      orderBy: { createdAt: 'desc' },
    });
    // Same shape as acceptRide's response, so a reload mid-ride still has the
    // vehicle and rating to show.
    if (!ride?.driverId) return ride;
    return { ...ride, driverProfile: await this.driverCard(ride.driverId) };
  }

  /**
   * This person's part in a trip, used to guard live updates. 'rider' is the one
   * travelling; 'booker' paid for someone else and may watch but not report a
   * position.
   */
  async roleOnRide(userId: string, rideId: string): Promise<'rider' | 'driver' | 'booker' | null> {
    if (typeof rideId !== 'string') return null;
    const ride = await this.prisma.ride.findUnique({
      where: { id: rideId },
      select: { riderId: true, driverId: true, passengerId: true },
    });
    if (!ride) return null;
    if (ride.driverId === userId) return 'driver';
    if ((ride.passengerId ?? ride.riderId) === userId) return 'rider';
    if (ride.riderId === userId) return 'booker';
    return null;
  }
}
