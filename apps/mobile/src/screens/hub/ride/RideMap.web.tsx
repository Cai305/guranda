// Web map for the Ride screens: Mapbox when a token is set, otherwise the free
// OpenStreetMap map (Leaflet from CDN). Native uses RideMap.tsx.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import type { RideMapProps } from './RideMap';
import { MAPBOX_TOKEN } from './mapbox';
import MapboxMap from './MapboxMap';

const VERSION = '1.9.4';

const CSS = `
  .ride-dark-tiles { filter: invert(1) hue-rotate(180deg) brightness(.9) contrast(.9); }
  .ride-car { transition: transform 900ms linear; }
  .ride-zooming .ride-car { transition: none; }
  .ride-label { background:#111; color:#fff; border-radius:6px; padding:4px 8px; font:700 12px/1.2 system-ui,sans-serif; white-space:nowrap; box-shadow:0 2px 8px rgba(0,0,0,.35); position:absolute; left:50%; bottom:22px; transform:translateX(-50%); }
  .ride-pulse { position:absolute; left:-31px; top:-31px; width:80px; height:80px; border-radius:50%; background:#276EF1; animation:ride-pulse 1.8s ease-out infinite; }
  @keyframes ride-pulse { 0% { transform:scale(.2); opacity:.5 } 100% { transform:scale(1.6); opacity:0 } }
  @media (prefers-reduced-motion: reduce) { .ride-pulse { animation:none; opacity:.2 } .ride-car { transition:none } }
`;

function loadLeaflet(): Promise<any> {
  const w = window as any;
  if (w.L) return Promise.resolve(w.L);
  if (!document.getElementById('leaflet-css')) {
    const link = document.createElement('link');
    link.id = 'leaflet-css';
    link.rel = 'stylesheet';
    link.href = `https://unpkg.com/leaflet@${VERSION}/dist/leaflet.css`;
    document.head.appendChild(link);
  }
  let script = document.getElementById('leaflet-js') as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'leaflet-js';
    script.src = `https://unpkg.com/leaflet@${VERSION}/dist/leaflet.js`;
    document.head.appendChild(script);
  }
  return new Promise((resolve) => script!.addEventListener('load', () => resolve((window as any).L), { once: true }));
}

const carSvg = (heading: number) => `
  <svg width="34" height="34" viewBox="0 0 34 34" style="transform:rotate(${heading}deg);filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))">
    <rect x="10" y="3" width="14" height="28" rx="6" fill="#fff" stroke="#111" stroke-width="1.6"/>
    <path d="M12 11 Q17 8 22 11 L21 15 Q17 13.6 13 15 Z" fill="#111"/>
    <path d="M13 22 Q17 23.4 21 22 L22 26 Q17 28.4 12 26 Z" fill="#111"/>
  </svg>`;

const label = (text?: string) => (text ? `<div class="ride-label">${text.replace(/[&<>]/g, '')}</div>` : '');

export default function RideMap(props: RideMapProps) {
  const [failed, setFailed] = useState(false);
  if (MAPBOX_TOKEN && !failed) {
    return <MapboxMap {...props} onFail={(reason) => { console.warn('Ride map:', reason); setFailed(true); }} />;
  }
  return <OpenStreetMap {...props} />;
}

function OpenStreetMap({
  dark, center, self, pickup, dropoff, pickupLabel, dropoffLabel, cars = [], route, approximate,
  searching, fit = [], focusKey, topInset, bottomInset, pinMode, onPinMove,
}: RideMapProps) {
  const holder = useRef<any>(null);
  const map = useRef<any>(null);
  const layers = useRef<{ tiles?: any; self?: any; pickup?: any; dropoff?: any; route?: any; pulse?: any; cars: Map<string, any> }>({ cars: new Map() });
  const [ready, setReady] = useState(false);
  const pinRef = useRef(onPinMove);
  pinRef.current = onPinMove;
  const pinModeRef = useRef(pinMode);
  pinModeRef.current = pinMode;

  useEffect(() => {
    let gone = false;
    if (!document.getElementById('ride-map-css')) {
      const style = document.createElement('style');
      style.id = 'ride-map-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    loadLeaflet().then((L) => {
      if (gone || !holder.current || map.current) return;
      const m = L.map(holder.current, { center: [center.lat, center.lng], zoom: 14, zoomControl: false, attributionControl: false });
      L.control.attribution({ prefix: false, position: 'topright' }).addAttribution('© OpenStreetMap contributors').addTo(m);
      m.on('zoomstart', () => holder.current?.classList.add('ride-zooming'));
      m.on('zoomend', () => holder.current?.classList.remove('ride-zooming'));
      m.on('moveend', () => {
        if (!pinModeRef.current) return;
        const c = m.getCenter();
        pinRef.current?.({ lat: c.lat, lng: c.lng });
      });
      map.current = m;
      setReady(true);
    });
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
      layers.current = { cars: new Map() };
      setReady(false);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const L = (window as any).L;
    layers.current.tiles?.remove();
    layers.current.tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: dark ? 'ride-dark-tiles' : '',
    }).addTo(map.current);
  }, [ready, dark]);

  const icon = (html: string, size: number, className = '') =>
    (window as any).L.divIcon({ html, iconSize: [size, size], iconAnchor: [size / 2, size / 2], className });

  const place = (key: 'self' | 'pickup' | 'dropoff' | 'pulse', at: { lat: number; lng: number } | null | undefined, html: string, size: number, z = 0) => {
    layers.current[key]?.remove();
    layers.current[key] = at
      ? (window as any).L.marker([at.lat, at.lng], { icon: icon(html, size), zIndexOffset: z, interactive: false }).addTo(map.current)
      : undefined;
  };

  useEffect(() => {
    if (!ready) return;
    place('self', pinMode ? null : self, '<div style="width:14px;height:14px;border-radius:50%;background:#276EF1;border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.5)"></div>', 20);
  }, [ready, self?.lat, self?.lng, pinMode]);

  useEffect(() => {
    if (!ready) return;
    place('pickup', pinMode ? null : pickup, `<div style="position:relative;width:18px;height:18px;border-radius:50%;background:#fff;border:5px solid #111;box-sizing:border-box">${label(pickupLabel)}</div>`, 18, 400);
    place('dropoff', pinMode ? null : dropoff, `<div style="position:relative;width:18px;height:18px;background:#fff;border:5px solid #111;box-sizing:border-box">${label(dropoffLabel)}</div>`, 18, 400);
  }, [ready, pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng, pickupLabel, dropoffLabel, pinMode]);

  useEffect(() => {
    if (!ready) return;
    place('pulse', searching ? pickup : null, '<div class="ride-pulse"></div>', 18, -100);
  }, [ready, searching, pickup?.lat, pickup?.lng]);

  // Cars keep their markers between updates so they glide instead of jumping.
  useEffect(() => {
    if (!ready) return;
    const L = (window as any).L;
    const known = layers.current.cars;
    const seen = new Set<string>();
    cars.forEach((car) => {
      seen.add(car.id);
      const old = known.get(car.id);
      let heading = car.heading ?? old?.heading ?? 0;
      if (car.heading == null && old) {
        const dy = car.lat - old.lat;
        const dx = (car.lng - old.lng) * Math.cos((car.lat * Math.PI) / 180);
        if (Math.hypot(dx, dy) > 0.00002) heading = (Math.atan2(dx, dy) * 180) / Math.PI;
      }
      if (!old) {
        const marker = L.marker([car.lat, car.lng], { icon: icon(carSvg(heading), 34, 'ride-car'), zIndexOffset: 600, interactive: false }).addTo(map.current);
        known.set(car.id, { marker, lat: car.lat, lng: car.lng, heading });
        return;
      }
      old.marker.setLatLng([car.lat, car.lng]);
      const svg = old.marker.getElement()?.querySelector('svg');
      if (svg) svg.style.transform = `rotate(${heading}deg)`;
      Object.assign(old, { lat: car.lat, lng: car.lng, heading });
    });
    known.forEach((value, id) => {
      if (!seen.has(id)) { value.marker.remove(); known.delete(id); }
    });
  }, [ready, cars]);

  useEffect(() => {
    if (!ready) return;
    layers.current.route?.remove();
    layers.current.route = route && route.length > 1
      ? (window as any).L.polyline(route.map((p) => [p.lat, p.lng]), {
          color: dark ? '#fff' : '#111', weight: approximate ? 3 : 5, opacity: approximate ? 0.6 : 0.95,
          dashArray: approximate ? '6 8' : undefined,
        }).addTo(map.current)
      : undefined;
  }, [ready, route, approximate, dark]);

  // Frame what matters for this step, clear of the header and the sheet.
  useEffect(() => {
    if (!ready || !map.current) return;
    const m = map.current;
    const points = fit.length ? fit : [center];
    if (points.length === 1) {
      const zoom = pinMode ? 17 : 15;
      // Shift the view so the point sits in the part the sheet doesn't cover.
      const shift = pinMode ? 0 : (bottomInset - topInset) / 2;
      const target = m.unproject(m.project([points[0].lat, points[0].lng], zoom).add([0, shift]), zoom);
      m.setView(target, zoom, { animate: false });
      return;
    }
    m.fitBounds(points.map((p) => [p.lat, p.lng]), {
      paddingTopLeft: [44, topInset + 24], paddingBottomRight: [44, bottomInset + 24], maxZoom: 16, animate: false,
    });
  }, [ready, focusKey, bottomInset]);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? '#10141B' : '#E8EAED' }]}>
      {/* @ts-ignore — a plain DOM node is what Leaflet draws into. `isolate` keeps its z-indexes under the sheets. */}
      <div ref={holder} style={{ position: 'absolute', inset: 0, zIndex: 0, isolation: 'isolate' }} />
      {!ready && <ActivityIndicator style={StyleSheet.absoluteFill} color={dark ? '#fff' : '#111'} />}
    </View>
  );
}
