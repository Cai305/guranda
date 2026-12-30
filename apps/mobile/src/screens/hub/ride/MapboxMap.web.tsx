// Mapbox on web: the shared map page inside an iframe.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MAPBOX_TOKEN } from './mapbox';
import { mapState, mapboxPage } from './mapboxPage';
import type { RideMapProps } from './RideMap';

export default function MapboxMap({ onFail, ...props }: RideMapProps & { onFail: (reason: string) => void }) {
  const frame = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const html = useMemo(() => mapboxPage(MAPBOX_TOKEN, props.center, props.dark), []);
  const state = mapState(props);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return;
      let message: any;
      try { message = JSON.parse(e.data); } catch { return; }
      if (message.type === 'ready') setReady(true);
      else if (message.type === 'pin' && latest.current.pinMode) latest.current.onPinMove?.({ lat: message.lat, lng: message.lng });
      else if (message.type === 'error') onFail(message.reason);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ rideState: state }, '*');
  }, [ready, state]);

  return (
    <View style={StyleSheet.absoluteFill}>
      {/* @ts-ignore — a plain DOM element on web */}
      <iframe ref={frame} title="Map" srcDoc={html} style={{ border: 0, width: '100%', height: '100%', display: 'block' }} />
    </View>
  );
}
