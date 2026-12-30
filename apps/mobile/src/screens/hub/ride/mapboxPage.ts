// The Mapbox GL map itself, as a small self-contained page. Web shows it in an
// iframe and phones in a WebView, so there is one map for both. The screen sends
// it the whole picture (`mapState`) and it draws the difference.
import type { RideMapProps } from './RideMap';

const GL = 'https://api.mapbox.com/mapbox-gl-js/v3.37.0/mapbox-gl';
/** Lets a token restricted to the app's own address work inside the phone WebView too. */
export const MAP_BASE_URL = 'https://app.watercoolerhub.co.za';

export function mapState(props: RideMapProps): string {
  const { onPinMove: _onPinMove, ...state } = props;
  return JSON.stringify({ ...state, cars: state.cars ?? [], fit: state.fit ?? [] });
}

export function mapboxPage(token: string, center: { lat: number; lng: number }, dark: boolean): string {
  const start = JSON.stringify({ token, center, dark }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link href="${GL}.css" rel="stylesheet">
<script src="${GL}.js"></script>
<style>
  html,body,#map { margin:0; padding:0; width:100%; height:100%; overflow:hidden; }
  body { background:${dark ? '#10141B' : '#E8EAED'}; font-family:system-ui,sans-serif; }
  /* The Mapbox logo and credits must stay visible above the bottom sheet. */
  .mapboxgl-ctrl-bottom-left,.mapboxgl-ctrl-bottom-right { bottom:var(--inset,0px); }
  .self { width:20px; height:20px; border-radius:50%; background:#276EF1; border:3px solid #fff; box-sizing:border-box; box-shadow:0 1px 6px rgba(0,0,0,.5); }
  .end { width:18px; height:18px; background:#fff; border:5px solid #111; box-sizing:border-box; box-shadow:0 1px 6px rgba(0,0,0,.4); }
  .end.round { border-radius:50%; }
  .label { position:absolute; left:50%; bottom:20px; transform:translateX(-50%); background:#111; color:#fff; border-radius:6px; padding:4px 8px; font:700 12px/1.2 system-ui,sans-serif; white-space:nowrap; box-shadow:0 2px 8px rgba(0,0,0,.35); }
  .pulse { width:80px; height:80px; pointer-events:none; }
  .pulse i { display:block; width:100%; height:100%; border-radius:50%; background:#276EF1; animation:pulse 1.8s ease-out infinite; }
  @keyframes pulse { 0% { transform:scale(.2); opacity:.5 } 100% { transform:scale(1.6); opacity:0 } }
  .car { width:34px; height:34px; filter:drop-shadow(0 2px 3px rgba(0,0,0,.45)); }
  @media (prefers-reduced-motion: reduce) { .pulse i { animation:none; opacity:.2 } }
</style>
</head><body>
<div id="map"></div>
<script>
(function () {
  var start = ${start};
  function send(message) {
    var text = JSON.stringify(message);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
    else window.parent.postMessage(text, '*');
  }
  if (!window.mapboxgl) { send({ type: 'error', reason: 'Mapbox did not load' }); return; }

  function styleFor(dark) { return 'mapbox://styles/mapbox/' + (dark ? 'navigation-night-v1' : 'navigation-day-v1'); }
  var map;
  try {
    map = new mapboxgl.Map({
      container: 'map', accessToken: start.token, style: styleFor(start.dark),
      center: [start.center.lng, start.center.lat], zoom: 13.5, dragRotate: false, pitchWithRotate: false
    });
  } catch (e) { send({ type: 'error', reason: String(e && e.message) }); return; }
  map.touchZoomRotate.disableRotation();

  var state = null, dark = start.dark, styled = false, drawn = '', framed = '', marks = {}, cars = {};

  map.on('style.load', function () { styled = true; drawn = ''; drawRoute(); });
  map.on('error', function (e) {
    var status = e && e.error && e.error.status;
    if (status === 401 || status === 403) send({ type: 'error', reason: 'Mapbox refused the token (' + status + ')' });
  });
  map.on('moveend', function (e) {
    // Only the person's own dragging moves the pickup pin.
    if (!state || !state.pinMode || !e.originalEvent) return;
    var c = map.getCenter();
    send({ type: 'pin', lat: c.lat, lng: c.lng });
  });

  function drawRoute() {
    if (!state || !styled) return;
    var points = state.route || [];
    var key = JSON.stringify([points, !!state.approximate, dark]);
    if (key === drawn) return;
    drawn = key;
    var data = { type: 'Feature', geometry: { type: 'LineString', coordinates: points.length > 1 ? points.map(function (p) { return [p.lng, p.lat]; }) : [] } };
    if (!map.getSource('ride-route')) {
      map.addSource('ride-route', { type: 'geojson', data: data });
      map.addLayer({ id: 'ride-route', type: 'line', source: 'ride-route', layout: { 'line-join': 'round', 'line-cap': 'round' } });
    } else {
      map.getSource('ride-route').setData(data);
    }
    map.setPaintProperty('ride-route', 'line-color', dark ? '#ffffff' : '#111111');
    map.setPaintProperty('ride-route', 'line-width', state.approximate ? 3 : 5);
    map.setPaintProperty('ride-route', 'line-opacity', state.approximate ? 0.6 : 0.95);
    map.setPaintProperty('ride-route', 'line-dasharray', state.approximate ? [2, 2] : [1, 0]);
  }

  // A marker that exists only while there is something to show at that spot.
  function mark(name, at, className, text) {
    var key = at ? JSON.stringify([at.lat, at.lng, text || '']) : '';
    var old = marks[name];
    if (old && old.key === key) return;
    if (old) old.marker.remove();
    delete marks[name];
    if (!at) return;
    var el = document.createElement('div');
    el.className = className;
    if (className === 'pulse') el.appendChild(document.createElement('i'));
    if (text) {
      var label = document.createElement('div');
      label.className = 'label';
      label.textContent = text;
      el.appendChild(label);
    }
    marks[name] = { key: key, marker: new mapboxgl.Marker({ element: el }).setLngLat([at.lng, at.lat]).addTo(map) };
  }

  var CAR = '<svg width="34" height="34" viewBox="0 0 34 34">'
    + '<rect x="10" y="3" width="14" height="28" rx="6" fill="#fff" stroke="#111" stroke-width="1.6"/>'
    + '<path d="M12 11 Q17 8 22 11 L21 15 Q17 13.6 13 15 Z" fill="#111"/>'
    + '<path d="M13 22 Q17 23.4 21 22 L22 26 Q17 28.4 12 26 Z" fill="#111"/></svg>';

  // Cars glide from where they were to where they are now.
  function glide(car, to) {
    cancelAnimationFrame(car.frame);
    var from = { lat: car.lat, lng: car.lng }, began = performance.now();
    function step(now) {
      var t = Math.min(1, (now - began) / 900);
      car.lat = from.lat + (to.lat - from.lat) * t;
      car.lng = from.lng + (to.lng - from.lng) * t;
      car.marker.setLngLat([car.lng, car.lat]);
      if (t < 1) car.frame = requestAnimationFrame(step);
    }
    car.frame = requestAnimationFrame(step);
  }

  function drawCars(list) {
    var seen = {};
    list.forEach(function (next) {
      seen[next.id] = true;
      var car = cars[next.id];
      if (!car) {
        var el = document.createElement('div');
        el.className = 'car';
        el.innerHTML = CAR;
        var marker = new mapboxgl.Marker({ element: el, rotationAlignment: 'map', rotation: next.heading || 0 })
          .setLngLat([next.lng, next.lat]).addTo(map);
        cars[next.id] = { marker: marker, lat: next.lat, lng: next.lng, target: next, heading: next.heading || 0 };
        return;
      }
      if (car.target.lat === next.lat && car.target.lng === next.lng) return;
      var dy = next.lat - car.target.lat;
      var dx = (next.lng - car.target.lng) * Math.cos(next.lat * Math.PI / 180);
      var moved = Math.sqrt(dx * dx + dy * dy) > 0.00002;
      car.heading = typeof next.heading === 'number' ? next.heading : moved ? Math.atan2(dx, dy) * 180 / Math.PI : car.heading;
      car.marker.setRotation(car.heading);
      car.target = next;
      glide(car, next);
    });
    Object.keys(cars).forEach(function (id) {
      if (seen[id]) return;
      cancelAnimationFrame(cars[id].frame);
      cars[id].marker.remove();
      delete cars[id];
    });
  }

  // Keep what matters for this step clear of the header and the sheet.
  function frame() {
    var key = state.focusKey + '|' + state.bottomInset;
    if (key === framed) return;
    var duration = framed ? 600 : 0;
    framed = key;
    var points = state.fit.length ? state.fit : [state.center];
    if (points.length === 1) {
      map.easeTo({
        center: [points[0].lng, points[0].lat], zoom: state.pinMode ? 16.5 : 14.5, duration: duration,
        offset: state.pinMode ? [0, 0] : [0, (state.topInset - state.bottomInset) / 2]
      });
      return;
    }
    var bounds = new mapboxgl.LngLatBounds();
    points.forEach(function (p) { bounds.extend([p.lng, p.lat]); });
    var top = state.topInset + 30, bottom = state.bottomInset + 30;
    var room = Math.max(80, map.getContainer().clientHeight - 120);
    if (top + bottom > room) { var k = room / (top + bottom); top *= k; bottom *= k; }
    map.fitBounds(bounds, { padding: { top: top, bottom: bottom, left: 50, right: 50 }, maxZoom: 15.5, duration: duration });
  }

  window.__ride = function (next) {
    state = next;
    document.documentElement.style.setProperty('--inset', state.bottomInset + 'px');
    if (state.dark !== dark) { dark = state.dark; styled = false; map.setStyle(styleFor(dark)); }
    var pin = state.pinMode;
    mark('self', pin ? null : state.self, 'self');
    mark('pickup', pin ? null : state.pickup, 'end round', state.pickupLabel);
    mark('dropoff', pin ? null : state.dropoff, 'end', state.dropoffLabel);
    mark('pulse', !pin && state.searching ? state.pickup : null, 'pulse');
    drawCars(state.cars);
    drawRoute();
    frame();
  };
  window.addEventListener('message', function (e) {
    if (e.source === window.parent && e.data && typeof e.data.rideState === 'string') window.__ride(JSON.parse(e.data.rideState));
  });
  send({ type: 'ready' });
})();
</script>
</body></html>`;
}
