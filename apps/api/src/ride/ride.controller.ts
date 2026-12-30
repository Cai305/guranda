import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  UseGuards,
  Request,
  Param,
  Query,
} from '@nestjs/common';
import { RideService } from './ride.service';
import { RideSocialService } from './ride-social.service';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RideGateway } from './ride.gateway';

@Controller('ride')
@UseGuards(JwtAuthGuard)
export class RideController {
  constructor(
    private readonly rideService: RideService,
    private readonly rideGateway: RideGateway,
    private readonly social: RideSocialService,
  ) {}

  @Post('driver/profile')
  createDriverProfile(@Request() req: any, @Body() body: any) {
    return this.rideService.createDriverProfile(req.user.userId, body);
  }

  @Get('driver/profile')
  getDriverProfile(@Request() req: any) {
    return this.rideService.getDriverProfile(req.user.userId);
  }

  @Get('driver/summary')
  getDriverSummary(@Request() req: any) {
    return this.rideService.getDriverSummary(req.user.userId);
  }

  @Get('driver/requests')
  getOpenRequests(@Request() req: any) {
    return this.rideService.getOpenRequests(req.user.userId);
  }

  @Post('driver/status')
  async setDriverOnlineStatus(@Request() req: any, @Body() body: { isOnline: boolean }) {
    const profile = await this.rideService.setDriverOnlineStatus(req.user.userId, !!body.isOnline);
    this.rideGateway.broadcastLobbyUpdate({
      userId: req.user.userId,
      isOnline: profile.isOnline,
      lat: profile.currentLat,
      lng: profile.currentLng,
      vehicleModel: profile.vehicleModel,
      vehicleClass: profile.vehicleClass,
      rating: profile.rating,
    });
    return profile;
  }

  @Get('fare-estimate')
  getFareEstimate(
    @Request() req: any,
    @Query('pickupLat') pickupLat: string,
    @Query('pickupLng') pickupLng: string,
    @Query('dropoffLat') dropoffLat: string,
    @Query('dropoffLng') dropoffLng: string,
  ) {
    return this.rideService.getFareEstimate(
      parseFloat(pickupLat),
      parseFloat(pickupLng),
      parseFloat(dropoffLat),
      parseFloat(dropoffLng),
      req.user.userId,
    );
  }

  @Get('drivers/nearby')
  getNearbyOnlineDrivers(@Request() req: any, @Query('lat') lat: string, @Query('lng') lng: string) {
    return this.rideService.getNearbyOnlineDrivers(parseFloat(lat), parseFloat(lng), req.user.userId);
  }

  @Post('rider/request')
  requestRide(@Request() req: any, @Body() body: any) {
    return this.social.book(req.user.userId, body);
  }

  // ── Rides between two people ───────────────────────────────────────────

  @Post('asks')
  askForRide(@Request() req: any, @Body() body: any) {
    return this.social.ask(req.user.userId, body);
  }

  @Get('asks/:id')
  getAsk(@Request() req: any, @Param('id') id: string) {
    return this.social.getAsk(req.user.userId, id);
  }

  @Post('asks/:id/respond')
  respondToAsk(@Request() req: any, @Param('id') id: string, @Body() body: { accept: boolean }) {
    return this.social.respond(req.user.userId, id, body?.accept === true);
  }

  @Post('asks/:id/cancel')
  cancelAsk(@Request() req: any, @Param('id') id: string) {
    return this.social.cancelAsk(req.user.userId, id);
  }

  @Get('trips/:rideId')
  getTrip(@Request() req: any, @Param('rideId') rideId: string) {
    return this.social.getTrip(req.user.userId, rideId);
  }

  // Each person gets their own copy of a trip: the start code is the rider's alone.

  @Post('driver/accept/:rideId')
  async acceptRide(@Request() req: any, @Param('rideId') rideId: string) {
    const ride = await this.rideService.acceptRide(req.user.userId, rideId);
    this.rideGateway.tellRiders(ride, 'rideAccepted', ride);
    // Every other driver who saw the request needs to drop it. This carries
    // only the id, not the trip.
    this.rideGateway.server.emit('rideUnavailable', { rideId });
    return RideService.forDriver(ride);
  }

  @Post('driver/arrive/:rideId')
  async arriveRide(@Request() req: any, @Param('rideId') rideId: string) {
    const ride = await this.rideService.arriveRide(req.user.userId, rideId);
    this.rideGateway.tellRiders(ride, 'driverArrived', ride);
    return RideService.forDriver(ride);
  }

  @Post('driver/start/:rideId')
  async startRide(@Request() req: any, @Param('rideId') rideId: string, @Body() body: { pin?: string }) {
    const ride = await this.rideService.startRide(req.user.userId, rideId, body?.pin);
    this.rideGateway.tellRiders(ride, 'rideStarted', ride);
    return RideService.forDriver(ride);
  }

  @Post('driver/complete/:rideId')
  async completeRide(@Request() req: any, @Param('rideId') rideId: string) {
    const receipt = await this.rideService.completeRide(req.user.userId, rideId);
    this.rideGateway.tellRiders(receipt, 'rideCompleted', receipt);
    return receipt;
  }

  @Post('rider/cancel/:rideId')
  async cancelRideAsRider(@Request() req: any, @Param('rideId') rideId: string, @Body() body: { reason?: string }) {
    const ride = await this.rideService.cancelRide(req.user.userId, rideId, 'RIDER', body?.reason);
    if (ride.driverId) this.rideGateway.broadcastToUser(ride.driverId, 'rideCancelled', RideService.forDriver(ride));
    // The other person on a trip booked for someone else needs to know too.
    this.rideGateway.tellRiders(ride, 'rideCancelled', ride);
    this.rideGateway.server.emit('rideUnavailable', { rideId });
    return ride;
  }

  @Post('driver/cancel/:rideId')
  async cancelRideAsDriver(@Request() req: any, @Param('rideId') rideId: string, @Body() body: { reason?: string }) {
    const ride = await this.rideService.cancelRide(req.user.userId, rideId, 'DRIVER', body?.reason);
    this.rideGateway.tellRiders(ride, 'rideCancelled', ride);
    return RideService.forDriver(ride);
  }

  @Post('rider/rate/:rideId')
  rateDriver(
    @Request() req: any,
    @Param('rideId') rideId: string,
    @Body() body: { rating: number; compliments?: string[] },
  ) {
    return this.rideService.rateDriver(req.user.userId, rideId, body.rating, body.compliments);
  }

  @Post('rider/tip/:rideId')
  async tipDriver(@Request() req: any, @Param('rideId') rideId: string, @Body() body: { amount: number }) {
    const receipt = await this.rideService.tipDriver(req.user.userId, rideId, Number(body.amount));
    if (receipt.driverId) this.rideGateway.broadcastToUser(receipt.driverId, 'rideTipped', { id: rideId, tip: receipt.tip });
    return receipt;
  }

  @Get('history')
  getHistory(@Request() req: any, @Query('role') role?: string) {
    return this.rideService.getHistory(req.user.userId, role === 'driver' ? 'driver' : 'rider');
  }

  @Get('places')
  listPlaces(@Request() req: any) {
    return this.rideService.listPlaces(req.user.userId);
  }

  @Post('places')
  savePlace(@Request() req: any, @Body() body: any) {
    return this.rideService.savePlace(req.user.userId, body);
  }

  @Delete('places/:id')
  removePlace(@Request() req: any, @Param('id') id: string) {
    return this.rideService.removePlace(req.user.userId, id);
  }

  @Get('driver/active-ride')
  getActiveRidesForDriver(@Request() req: any) {
    return this.rideService.getActiveRidesForDriver(req.user.userId);
  }

  @Get('rider/active-ride')
  getActiveRideForRider(@Request() req: any) {
    return this.rideService.getActiveRideForRider(req.user.userId);
  }
}
