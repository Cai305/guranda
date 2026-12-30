// Native map for the Ride screens: Mapbox when a token is set, otherwise the
// device's own map. Web uses RideMap.web.tsx.
import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { RIDE_MAP_STYLE, NATIVE_MAPS_AVAILABLE } from '../../../theme/mapStyle';
import type { Coord } from './rideUi';
import { MAPBOX_TOKEN } from './mapbox';
import MapboxMap from './MapboxMap';

export interface MapCar extends Coord { id: string; heading?: number | null }

export interface RideMapProps {
  dark: boolean;
  center: Coord;
  self?: Coord | null;
  pickup?: Coord | null;
  dropoff?: Coord | null;
  pickupLabel?: string;
  dropoffLabel?: string;
  cars?: MapCar[];
  route?: Coord[];
  /** The route is a straight-line stand-in, so it's drawn dashed. */
  approximate?: boolean;
  searching?: boolean;
  /** Points to keep in view; reframed when `focusKey` changes. */
  fit?: Coord[];
  focusKey: string;
  topInset: number;
  bottomInset: number;
  /** The person is dragging the map under a fixed pin. */
  pinMode?: boolean;
  onPinMove?: (c: Coord) => void;
}

// A missing Maps API key makes mounting MapView a fatal crash, so the module
// isn't even loaded without one (see theme/mapStyle.ts).
const Maps: any = Platform.OS !== 'web' && NATIVE_MAPS_AVAILABLE ? require('react-native-maps') : null;

const toLatLng = (c: Coord) => ({ latitude: c.lat, longitude: c.lng });

export default function RideMap(props: RideMapProps) {
  const [failed, setFailed] = useState(false);
  if (MAPBOX_TOKEN && !failed) {
    return <MapboxMap {...props} onFail={(reason) => { console.warn('Ride map:', reason); setFailed(true); }} />;
  }
  return <DeviceMap {...props} />;
}

function DeviceMap({
  dark, center, pickup, dropoff, pickupLabel, dropoffLabel, cars = [], route, approximate,
  searching, fit = [], focusKey, topInset, bottomInset, pinMode, onPinMove,
}: RideMapProps) {
  const map = useRef<any>(null);

  const frame = () => {
    const points = fit.length ? fit : [center];
    if (!map.current) return;
    if (points.length === 1) {
      map.current.animateToRegion({ ...toLatLng(points[0]), latitudeDelta: pinMode ? 0.004 : 0.015, longitudeDelta: pinMode ? 0.004 : 0.015 }, 300);
      return;
    }
    map.current.fitToCoordinates(points.map(toLatLng), {
      edgePadding: { top: topInset + 40, right: 60, bottom: bottomInset + 40, left: 60 },
      animated: true,
    });
  };
  useEffect(frame, [focusKey, bottomInset]);

  if (!Maps) return <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? '#10141B' : '#E8EAED' }]} />;
  const { default: MapView, Marker, Polyline, Circle } = Maps;

  const end = (at: Coord, round: boolean, text?: string) => (
    <Marker coordinate={toLatLng(at)} anchor={{ x: 0.5, y: 1 }}>
      <View style={styles.endWrap}>
        {!!text && <Text style={styles.label}>{text}</Text>}
        <View style={[styles.end, round && { borderRadius: 9 }]} />
      </View>
    </Marker>
  );

  return (
    <MapView
      ref={map}
      style={StyleSheet.absoluteFill}
      initialRegion={{ ...toLatLng(center), latitudeDelta: 0.03, longitudeDelta: 0.03 }}
      customMapStyle={dark ? RIDE_MAP_STYLE : []}
      showsUserLocation={!pinMode}
      showsMyLocationButton={false}
      toolbarEnabled={false}
      onMapReady={frame}
      onRegionChangeComplete={(r: any) => { if (pinMode) onPinMove?.({ lat: r.latitude, lng: r.longitude }); }}
    >
      {!pinMode && searching && pickup && (
        <Circle center={toLatLng(pickup)} radius={350} strokeColor="rgba(39,110,241,0.6)" fillColor="rgba(39,110,241,0.15)" />
      )}
      {!pinMode && pickup && end(pickup, true, pickupLabel)}
      {!pinMode && dropoff && end(dropoff, false, dropoffLabel)}
      {cars.map((car) => (
        <Marker key={car.id} coordinate={toLatLng(car)} anchor={{ x: 0.5, y: 0.5 }} flat rotation={car.heading ?? 0}>
          <Svg width={30} height={30} viewBox="0 0 34 34">
            <Rect x={10} y={3} width={14} height={28} rx={6} fill="#fff" stroke="#111" strokeWidth={1.6} />
            <Path d="M12 11 Q17 8 22 11 L21 15 Q17 13.6 13 15 Z" fill="#111" />
            <Path d="M13 22 Q17 23.4 21 22 L22 26 Q17 28.4 12 26 Z" fill="#111" />
          </Svg>
        </Marker>
      ))}
      {route && route.length > 1 && (
        <Polyline
          coordinates={route.map(toLatLng)}
          strokeColor={dark ? '#fff' : '#111'}
          strokeWidth={approximate ? 3 : 5}
          lineDashPattern={approximate ? [6, 8] : undefined}
        />
      )}
    </MapView>
  );
}

const styles = StyleSheet.create({
  endWrap: { alignItems: 'center', gap: 4 },
  end: { width: 18, height: 18, borderWidth: 5, borderColor: '#111', backgroundColor: '#fff' },
  label: { backgroundColor: '#111', color: '#fff', fontWeight: '700', fontSize: 12, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: 'hidden' },
});
