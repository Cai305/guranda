// Opening Ride from somewhere else with the trip partly filled in.
import type { Place, RideClassId } from './rideUi';

export interface RideParams {
  /** 'self' books my ride, 'for' books someone else's, 'ask' asks them to book mine. */
  intent?: 'self' | 'for' | 'ask';
  person?: { id: string; name: string };
  pickup?: Place;
  dropoff?: Place;
  rideClass?: RideClassId;
  /** Set by openRide so the same link is only applied once. */
  at?: number;
}

// Kept here rather than in the route: on web, route params are written into the
// page address, which can't hold a person or a place.
let pending: RideParams | null = null;

export function openRide(navigation: any, params: RideParams = {}) {
  const at = Date.now();
  pending = { ...params, at };
  navigation?.navigate('Life', { screen: 'Ride', initial: false, params: { at } });
}

/** The link a route points at, if this run of the app made it. */
export const rideLink = (at?: number) => (at && pending?.at === Number(at) ? pending : undefined);
