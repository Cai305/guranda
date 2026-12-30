// Mapbox for Ride: address search, addresses for a map point, and driving routes.
// Set EXPO_PUBLIC_MAPBOX_TOKEN to a public (pk.) token. Without one, or if a
// request fails, the app's free OpenStreetMap services are used instead.
import { fetchRoute, RoutePoint, RouteResult } from '../../../utils/routing';
import { reverseGeocode, searchAddress, GeocodeSuggestion } from '../../../utils/geocoding';

const configured = (process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '').trim();
/** Only ever a public token: a secret (sk.) one must never be built into the app. */
export const MAPBOX_TOKEN = configured.startsWith('pk.') ? configured : '';

const API = 'https://api.mapbox.com';

async function get(path: string, params: Record<string, string>): Promise<any | null> {
  if (!MAPBOX_TOKEN) return null;
  try {
    const query = new URLSearchParams({ ...params, access_token: MAPBOX_TOKEN });
    const res = await fetch(`${API}${path}?${query}`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

const label = (properties: any) =>
  [properties?.name, properties?.place_formatted ?? properties?.full_address]
    .filter(Boolean)
    .join(', ')
    .split(',')
    .map((part) => part.trim())
    .slice(0, 3)
    .join(', ');

export async function searchPlaces(query: string, near?: RoutePoint | null): Promise<GeocodeSuggestion[]> {
  if (query.trim().length < 3) return [];
  const data = await get('/search/searchbox/v1/forward', {
    q: query.trim().slice(0, 256),
    limit: '8',
    language: 'en',
    proximity: near ? `${near.lng},${near.lat}` : 'ip',
  });
  if (!data?.features) return searchAddress(query, near);
  return data.features
    .filter((f: any) => Array.isArray(f.geometry?.coordinates))
    .map((f: any) => ({
      displayName: f.properties?.full_address ?? label(f.properties),
      shortName: label(f.properties),
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
    }));
}

export async function reversePlace(lat: number, lng: number): Promise<string> {
  const data = await get('/search/searchbox/v1/reverse', {
    latitude: String(lat), longitude: String(lng), language: 'en', limit: '1',
  });
  const found = data?.features?.[0] ? label(data.features[0].properties) : '';
  return found || reverseGeocode(lat, lng);
}

export async function drivingRoute(from: RoutePoint, to: RoutePoint): Promise<RouteResult | null> {
  const data = await get(`/directions/v5/mapbox/driving-traffic/${from.lng},${from.lat};${to.lng},${to.lat}`, {
    geometries: 'geojson', overview: 'full',
  });
  const route = data?.routes?.[0];
  const line: [number, number][] | undefined = route?.geometry?.coordinates;
  if (!line || line.length < 2) return fetchRoute(from, to);
  return {
    points: line.map(([lng, lat]) => ({ lat, lng })),
    distanceKm: route.distance / 1000,
    durationMin: route.duration / 60,
  };
}
