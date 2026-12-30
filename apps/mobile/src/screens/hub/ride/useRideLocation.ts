import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import { Coord } from './rideUi';

export type RideFix = Coord & { heading: number | null };

/** Follows this device while the screen is open. `denied` means it can't be located. */
export function useRideLocation() {
  const [fix, setFix] = useState<RideFix | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    let gone = false;
    let watch: Location.LocationSubscription | null = null;
    const take = (loc: Location.LocationObject) => {
      if (!gone) setFix({ lat: loc.coords.latitude, lng: loc.coords.longitude, heading: loc.coords.heading ?? null });
    };
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') { if (!gone) setDenied(true); return; }
        take(await Location.getCurrentPositionAsync({}));
        const sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, distanceInterval: 8, timeInterval: 3000 },
          take,
        );
        if (gone) sub.remove(); else watch = sub;
      } catch {
        if (!gone) setDenied(true);
      }
    })();
    return () => { gone = true; watch?.remove(); };
  }, []);

  return { fix, denied };
}
