// Mapbox on phones: the shared map page inside a WebView, so no extra native
// module or download token is needed. Web uses MapboxMap.web.tsx.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { MAPBOX_TOKEN } from './mapbox';
import { MAP_BASE_URL, mapState, mapboxPage } from './mapboxPage';
import type { RideMapProps } from './RideMap';

export default function MapboxMap({ onFail, ...props }: RideMapProps & { onFail: (reason: string) => void }) {
  const view = useRef<WebView>(null);
  const [ready, setReady] = useState(false);
  const html = useMemo(() => mapboxPage(MAPBOX_TOKEN, props.center, props.dark), []);
  const state = mapState(props);

  useEffect(() => {
    if (ready) view.current?.injectJavaScript(`window.__ride && window.__ride(${state}); true;`);
  }, [ready, state]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView
        ref={view}
        source={{ html, baseUrl: MAP_BASE_URL }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: props.dark ? '#10141B' : '#E8EAED' }}
        onMessage={(e) => {
          let message: any;
          try { message = JSON.parse(e.nativeEvent.data); } catch { return; }
          if (message.type === 'ready') setReady(true);
          else if (message.type === 'pin' && props.pinMode) props.onPinMove?.({ lat: message.lat, lng: message.lng });
          else if (message.type === 'error') onFail(message.reason);
        }}
        onError={() => onFail('The map page could not open')}
        // Credit links open in the browser rather than replacing the map.
        onShouldStartLoadWithRequest={(request) => {
          if (request.url.startsWith('about:') || request.url.startsWith(MAP_BASE_URL)) return true;
          Linking.openURL(request.url);
          return false;
        }}
      />
    </View>
  );
}
