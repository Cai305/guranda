// The rider's trip as the server sees it, kept current by live messages with a
// periodic re-check in case one is missed.
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchApi } from '../../../utils/api';
import { rideSocket } from '../../../services/RideSocketService';
import type { MapCar } from './RideMap';

export const fresh = { headers: { 'Cache-Control': 'no-cache' } };

export async function getJson(path: string) {
  const res = await fetchApi(path, fresh);
  if (!res.ok) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export async function postJson(path: string, body?: object): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetchApi(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: { message: 'No connection. Check your network and try again.' } };
  }
}

export function useRiderTrip(onNotice: (text: string) => void) {
  const [ride, setRide] = useState<any>(null);
  const [receipt, setReceipt] = useState<any>(null);
  const [driverAt, setDriverAt] = useState<{ lat: number; lng: number; heading?: number | null } | null>(null);
  const [nearby, setNearby] = useState<MapCar[]>([]);
  const [loaded, setLoaded] = useState(false);
  const rideRef = useRef<any>(null);
  rideRef.current = ride;
  const notice = useRef(onNotice);
  notice.current = onNotice;

  const adopt = useCallback((next: any) => {
    setRide(next);
    if (next?.id) rideSocket.joinRideRoom(next.id);
    const p = next?.driverProfile;
    if (p?.currentLat != null) setDriverAt((old) => old ?? { lat: p.currentLat, lng: p.currentLng });
    if (!next) setDriverAt(null);
  }, []);

  /** Re-reads the trip; if it ended while nothing told us, shows how. */
  const refresh = useCallback(async () => {
    const current = rideRef.current;
    let active: any;
    try { active = await getJson('/ride/rider/active-ride'); } catch { return; }
    setLoaded(true);
    if (active) { adopt(active); return; }
    if (!current) return;
    const history = (await getJson('/ride/history').catch(() => null)) ?? [];
    const ended = history.find((r: any) => r.id === current.id);
    if (ended?.status === 'COMPLETED') setReceipt(ended);
    else if (ended?.cancelledBy === 'SYSTEM') notice.current('No driver accepted in time. Try again.');
    else if (ended?.cancelledBy === 'DRIVER') notice.current('Your driver cancelled the trip.');
    adopt(null);
  }, [adopt]);

  useEffect(() => {
    let gone = false;
    let detach = () => {};
    (async () => {
      const socket = await rideSocket.connect();
      if (gone) return;
      if (socket) {
        const mine = (r: any) => !rideRef.current || r.id === rideRef.current.id;
        const handlers: Record<string, (payload: any) => void> = {
          connect: () => { if (rideRef.current) rideSocket.joinRideRoom(rideRef.current.id); refresh(); },
          // Someone else just booked this person a ride.
          rideBooked: (r) => { if (!rideRef.current) adopt(r); },
          rideAccepted: adopt,
          driverArrived: adopt,
          rideStarted: adopt,
          rideCompleted: (r) => { if (mine(r)) { setReceipt(r); adopt(null); } },
          rideCancelled: (r) => {
            if (!mine(r)) return;
            if (r.cancelledBy === 'SYSTEM') notice.current('No driver accepted in time. Try again.');
            else if (r.cancelledBy === 'DRIVER') notice.current('Your driver cancelled the trip.');
            adopt(null);
          },
          driverLocationUpdated: (at) => setDriverAt({ lat: at.lat, lng: at.lng, heading: at.heading }),
          onlineDriversUpdated: (d) => setNearby((list) => {
            if (d.isOnline === false) return list.filter((c) => c.id !== d.userId);
            if (d.lat == null) return list;
            const car = { id: d.userId, lat: d.lat, lng: d.lng, heading: d.heading };
            return list.some((c) => c.id === car.id) ? list.map((c) => (c.id === car.id ? car : c)) : [...list, car];
          }),
        };
        Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
        detach = () => Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
      }
      refresh();
    })();
    return () => { gone = true; detach(); };
  }, []);

  useEffect(() => {
    if (!ride) return;
    const timer = setInterval(refresh, 10_000);
    return () => clearInterval(timer);
  }, [ride?.id]);

  return { ride, setRide: adopt, receipt, setReceipt, driverAt, nearby, setNearby, loaded, refresh };
}
