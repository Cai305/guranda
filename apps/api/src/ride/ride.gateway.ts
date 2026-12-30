import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../auth/jwt-secret';
import { RideService } from './ride.service';

const LOBBY_ROOM = 'ride_lobby';
const EXPIRY_SWEEP_MS = 15_000;

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/ride',
})
export class RideGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy {
  @WebSocketServer()
  server: Server;

  private sweep?: ReturnType<typeof setInterval>;

  constructor(private rideService: RideService) {}

  onModuleInit() {
    this.sweep = setInterval(() => void this.closeStaleRequests(), EXPIRY_SWEEP_MS);
  }

  onModuleDestroy() {
    if (this.sweep) clearInterval(this.sweep);
  }

  private async closeStaleRequests() {
    try {
      for (const ride of await this.rideService.expireStale()) {
        this.broadcastToUser(ride.riderId, 'rideCancelled', {
          id: ride.id,
          cancelledBy: 'SYSTEM',
          cancelReason: 'No driver accepted in time',
        });
        this.server.emit('rideUnavailable', { rideId: ride.id });
      }
    } catch (e) {
      console.warn('RideGateway: could not close stale requests', (e as Error).message);
    }
  }

  /**
   * On connect the client sends its JWT as `auth.token` (older app builds use
   * `query.userId`). Only a valid token puts the socket in a user's room —
   * anything else is disconnected, so nobody can listen in by naming someone
   * else's id.
   */
  handleConnection(client: Socket) {
    const token = (client.handshake.auth?.token ?? client.handshake.query.userId) as string;
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.userId || decoded.sub;
      if (!userId) throw new Error('no user in token');
      client.data.userId = userId;
      client.join(userId);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(_client: Socket) {}

  // ── Broadcast helpers — called from RideController after a DB write ──────

  broadcastToUser(userId: string, event: string, payload: any) {
    this.server.to(userId).emit(event, payload);
  }

  /** Targeted — only the matched nearby drivers hear about a new request, not every connected socket. */
  notifyDrivers(driverIds: string[], event: string, payload: any) {
    driverIds.forEach((id) => this.server.to(id).emit(event, payload));
  }

  /** Idle riders sitting in the lobby room get live nearby-driver updates. */
  broadcastLobbyUpdate(payload: any) {
    this.server.to(LOBBY_ROOM).emit('onlineDriversUpdated', payload);
  }

  @SubscribeMessage('joinLobby')
  handleJoinLobby(client: Socket) {
    client.join(LOBBY_ROOM);
  }

  @SubscribeMessage('leaveLobby')
  handleLeaveLobby(client: Socket) {
    client.leave(LOBBY_ROOM);
  }

  /** The caller's part in a trip, remembered per socket so location pings don't hit the database each time. */
  private async roleOn(client: Socket, rideId: string) {
    const userId = client.data.userId as string | undefined;
    if (!userId || typeof rideId !== 'string') return null;
    const roles: Map<string, 'rider' | 'driver'> = (client.data.roles ??= new Map());
    const known = roles.get(rideId);
    if (known) return known;
    const role = await this.rideService.roleOnRide(userId, rideId);
    if (role) roles.set(rideId, role);
    return role;
  }

  @SubscribeMessage('updateLocation')
  async handleLocationUpdate(client: Socket, payload: { lat: number; lng: number; rideId?: string }) {
    if (payload?.rideId && (await this.roleOn(client, payload.rideId)) === 'driver') {
      this.server.to(`ride_${payload.rideId}`).emit('driverLocationUpdated', payload);
    }
  }

  /**
   * Continuous driver-location relay: persists to DriverProfile (so matching
   * stays fresh) and either sends it to the rider of the current trip or, when
   * idle, to the lobby so riders' maps update live.
   */
  @SubscribeMessage('updateDriverLocation')
  async handleDriverLocationUpdate(
    client: Socket,
    payload: { lat: number; lng: number; heading?: number | null; rideId?: string },
  ) {
    const userId = client.data.userId as string | undefined;
    if (!userId || !Number.isFinite(payload?.lat) || !Number.isFinite(payload?.lng)) return;

    const profile = await this.rideService.updateDriverLocation(userId, payload.lat, payload.lng);
    const position = { lat: payload.lat, lng: payload.lng, heading: payload.heading ?? null };

    if (payload.rideId) {
      if ((await this.roleOn(client, payload.rideId)) === 'driver') {
        this.server.to(`ride_${payload.rideId}`).emit('driverLocationUpdated', position);
      }
    } else if (profile.isOnline) {
      this.broadcastLobbyUpdate({ userId, ...position, vehicleClass: profile.vehicleClass });
    }
  }

  /** Symmetric to driver location relay, for the driver to see the rider's live position mid-ride. */
  @SubscribeMessage('updateRiderLocation')
  async handleRiderLocationUpdate(client: Socket, payload: { lat: number; lng: number; rideId: string }) {
    if (payload?.rideId && (await this.roleOn(client, payload.rideId)) === 'rider') {
      this.server
        .to(`ride_${payload.rideId}`)
        .emit('riderLocationUpdated', { lat: payload.lat, lng: payload.lng });
    }
  }

  @SubscribeMessage('joinRideRoom')
  async handleJoinRideRoom(client: Socket, rideId: string) {
    if (await this.roleOn(client, rideId)) client.join(`ride_${rideId}`);
  }

  @SubscribeMessage('joinOrderRoom')
  handleJoinOrderRoom(client: Socket, orderId: string) {
    client.join(`eat_order_${orderId}`);
  }

  @SubscribeMessage('updateOrderLocation')
  handleOrderLocationUpdate(
    _client: Socket,
    payload: { lat: number; lng: number; orderId: string },
  ) {
    if (payload.orderId) {
      this.server
        .to(`eat_order_${payload.orderId}`)
        .emit('orderLocationUpdated', payload);
    }
  }
}
