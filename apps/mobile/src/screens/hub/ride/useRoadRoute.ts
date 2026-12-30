import { useEffect, useRef, useState } from 'react';
import { haversineKm, RoutePoint } from '../../../utils/routing';
import { drivingRoute } from './mapbox';

export interface RoadRoute {
  points: RoutePoint[];
  distanceKm: number;
  durationMin: number;
  /** False when this is a straight-line stand-in because routing failed. */
  real: boolean;
  /** Changes with every new route, so a map knows when to reframe. */
  stamp: number;
}

/**
 * The driving route between two points. `leg` names what is being routed; a new
 * leg is fetched at once, while movement within one is throttled (150 m or 20 s)
 * to keep routing requests (billed by Mapbox, shared when free) low.
 */
export function useRoadRoute(leg: string | null, from: RoutePoint | null, to: RoutePoint | null): RoadRoute | null {
  const [route, setRoute] = useState<(RoadRoute & { leg: string }) | null>(null);
  const last = useRef<{ leg: string; from: RoutePoint; to: RoutePoint; at: number } | null>(null);
  const stamp = useRef(0);

  useEffect(() => {
    if (!leg || !from || !to) { last.current = null; setRoute(null); return; }
    const prev = last.current;
    const same = prev && prev.leg === leg && haversineKm(prev.to, to) < 0.02;
    if (same && haversineKm(prev.from, from) < 0.15 && Date.now() - prev.at < 20_000) return;
    last.current = { leg, from, to, at: Date.now() };
    const id = ++stamp.current;
    drivingRoute(from, to).then((result) => {
      if (id !== stamp.current) return;
      if (result) setRoute({ ...result, real: true, stamp: id, leg });
      else {
        const km = haversineKm(from, to);
        setRoute({ points: [from, to], distanceKm: km, durationMin: (km / 30) * 60, real: false, stamp: id, leg });
      }
    });
  }, [leg, from?.lat, from?.lng, to?.lat, to?.lng]);

  // Never show one leg's route while the next is still loading.
  return route && route.leg === leg ? route : null;
}
