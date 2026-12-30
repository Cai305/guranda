import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, Vibration, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rideSocket } from '../../../services/RideSocketService';
import { haversineKm } from '../../../utils/routing';
import RideMap, { MapCar } from './RideMap';
import { getJson, postJson } from './useRiderTrip';
import { useRideLocation } from './useRideLocation';
import { useRoadRoute } from './useRoadRoute';
import {
  ActionButton, BigButton, CarArt, FALLBACK_CENTER, ListRow, Notice, PersonFace, RIDE_CLASS_NAMES, RideClassId,
  RidePalette, RideSheet, RoundIcon, clock, kmText, money, personName, useRidePalette,
} from './rideUi';
import { useHardwareBack } from '../../../navigation/useHardwareBack';

/** How long a request stays on screen before it's passed up. */
const REQUEST_SECONDS = 20;
/** Keeps a parked driver counted as available. */
const HEARTBEAT_MS = 15_000;
const CANCEL_REASONS = ["Rider didn't show up", 'Rider asked me to cancel', 'Car trouble', 'Pickup is too far'];
const CLASSES: RideClassId[] = ['GO', 'COMFORT', 'XL'];
const CLASS_HINT: Record<RideClassId, string> = {
  GO: 'Everyday trips',
  COMFORT: 'Comfort and Go trips',
  XL: '6 seats — XL and Go trips',
};

export default function DriverView({ navigation }: { navigation?: any }) {
  const p = useRidePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, 20) + 56;

  const { fix, denied } = useRideLocation();
  const [profile, setProfile] = useState<any>(null);
  const [online, setOnline] = useState(false);
  const [ride, setRide] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [done, setDone] = useState<any>(null);
  const [riderAt, setRiderAt] = useState<{ lat: number; lng: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<'vehicle' | 'trips' | 'cancel' | null>(null);
  useHardwareBack(panel !== null, () => setPanel(null));
  const [form, setForm] = useState({ vehicleMake: '', vehicleModel: '', vehicleColor: '', vehiclePlate: '', vehicleClass: 'GO' as RideClassId });
  const [pin, setPin] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [recenter, setRecenter] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(220);
  const [now, setNow] = useState(Date.now());

  const rideRef = useRef<any>(null);
  rideRef.current = ride;
  const fixRef = useRef(fix);
  fixRef.current = fix;
  const passed = useRef(new Set<string>());

  const loadSummary = async () => {
    const [sum, past] = await Promise.all([
      getJson('/ride/driver/summary').catch(() => null),
      getJson('/ride/history?role=driver').catch(() => null),
    ]);
    if (sum) setSummary(sum);
    if (past) setHistory(past);
  };

  const adopt = (next: any) => {
    setRide(next);
    if (next?.id) rideSocket.joinRideRoom(next.id);
    else { setRiderAt(null); setPin(''); setConfirming(false); setPanel(null); }
  };

  /** Re-reads the current trip; if it ended without a live message, says how. */
  const refresh = async () => {
    const current = rideRef.current;
    let active: any;
    try { active = await getJson('/ride/driver/active-ride'); } catch { return; }
    if (active) { adopt(active); return; }
    if (!current || rideRef.current?.id !== current.id) return;
    adopt(null);
    setNotice('That trip is no longer active.');
    loadSummary();
  };

  const offer = (request: any) => {
    if (passed.current.has(request.id)) return;
    setRequests((list) => (list.some((r) => r.id === request.id) ? list : [...list, request]));
  };

  useEffect(() => {
    let gone = false;
    let detach = () => {};
    (async () => {
      const mine = await getJson('/ride/driver/profile').catch(() => null);
      if (gone) return;
      if (mine) {
        setProfile(mine);
        setOnline(!!mine.isOnline);
      }
      const socket = await rideSocket.connect();
      if (gone) return;
      if (socket) {
        const handlers: Record<string, (payload: any) => void> = {
          connect: () => { if (rideRef.current) rideSocket.joinRideRoom(rideRef.current.id); refresh(); },
          rideRequested: offer,
          rideUnavailable: ({ rideId }) => setRequests((list) => list.filter((r) => r.id !== rideId)),
          rideCancelled: (r) => {
            if (rideRef.current?.id !== r.id) return;
            adopt(null);
            setNotice('The rider cancelled the trip.');
          },
          rideTipped: (t) => { setNotice(`Your rider added a ${money(t.tip)} tip.`); loadSummary(); },
          riderLocationUpdated: (at) => setRiderAt({ lat: at.lat, lng: at.lng }),
        };
        Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
        detach = () => Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
      }
      refresh();
      loadSummary();
    })();
    return () => { gone = true; detach(); };
  }, []);

  // Share position while on duty: on every move, and as a heartbeat when parked.
  const working = online || !!ride;
  useEffect(() => {
    if (working && fix) rideSocket.updateDriverLocation(fix.lat, fix.lng, ride?.id);
  }, [working, fix?.lat, fix?.lng, ride?.id]);
  useEffect(() => {
    if (!working) return;
    const beat = setInterval(() => {
      const at = fixRef.current;
      if (at) rideSocket.updateDriverLocation(at.lat, at.lng, rideRef.current?.id);
    }, HEARTBEAT_MS);
    return () => clearInterval(beat);
  }, [working]);

  // Picks up requests sent before this driver came online, and any missed ones.
  useEffect(() => {
    if (!online || ride) return;
    const load = () => getJson('/ride/driver/requests')
      .then((list) => { if (Array.isArray(list)) list.forEach(offer); })
      .catch(() => {});
    const first = setTimeout(load, 1500);
    const timer = setInterval(load, 8_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [online, !ride]);

  useEffect(() => {
    if (!ride) return;
    const timer = setInterval(refresh, 10_000);
    return () => clearInterval(timer);
  }, [ride?.id]);

  useEffect(() => {
    if (!ride?.arrivedAt || ride.status !== 'ACCEPTED') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ride?.arrivedAt, ride?.status]);

  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(timer);
  }, [confirming]);

  const request = online && !ride ? requests[0] : null;
  useEffect(() => { if (request) Vibration.vibrate([0, 300, 150, 300]); }, [request?.id]);

  const pass = (id: string) => {
    passed.current.add(id);
    setRequests((list) => list.filter((r) => r.id !== id));
  };

  // ── Actions ───────────────────────────────────────────────────────────────
  const hasVehicle = !!profile?.vehiclePlate;

  const openVehicle = () => {
    setForm({
      vehicleMake: profile?.vehicleMake ?? '',
      vehicleModel: profile?.vehicleModel ?? '',
      vehicleColor: profile?.vehicleColor ?? '',
      vehiclePlate: profile?.vehiclePlate ?? '',
      vehicleClass: (profile?.vehicleClass as RideClassId) ?? 'GO',
    });
    setPanel('vehicle');
  };

  const setStatus = async (next: boolean) => {
    setBusy(true);
    const { ok, data } = await postJson('/ride/driver/status', { isOnline: next });
    setBusy(false);
    if (!ok) { setNotice(data?.message ?? 'Could not change your status.'); return; }
    setOnline(next);
    if (next) passed.current.clear();
    else setRequests([]);
  };

  const goOnline = () => {
    setNotice(null);
    if (!hasVehicle) return openVehicle();
    if (!fix) {
      setNotice(denied ? 'Turn on location to receive trips.' : 'Still finding where you are. Try again in a moment.');
      return;
    }
    rideSocket.updateDriverLocation(fix.lat, fix.lng);
    setStatus(true);
  };

  const saveVehicle = async () => {
    if (!form.vehicleMake.trim() || !form.vehicleModel.trim() || !form.vehiclePlate.trim()) {
      setNotice('Add your car make, model and number plate.');
      return;
    }
    setBusy(true);
    const { ok, data } = await postJson('/ride/driver/profile', form);
    setBusy(false);
    if (!ok) { setNotice(data?.message ?? 'Could not save your car.'); return; }
    setProfile(data);
    setPanel(null);
    setNotice(null);
  };

  const act = async (path: string, body?: object) => {
    setBusy(true);
    setNotice(null);
    const result = await postJson(path, body);
    setBusy(false);
    if (!result.ok) { setNotice(result.data?.message ?? 'That did not work. Try again.'); refresh(); }
    return result;
  };

  const accept = async (id: string) => {
    const { ok, data } = await act(`/ride/driver/accept/${id}`);
    if (ok) { setRequests([]); adopt(data); }
    else pass(id);
  };
  const arrive = async () => {
    const { ok, data } = await act(`/ride/driver/arrive/${ride.id}`);
    if (ok) adopt(data);
  };
  const start = async () => {
    const { ok, data } = await act(`/ride/driver/start/${ride.id}`, { pin });
    if (ok) { adopt(data); setPin(''); }
  };
  const complete = async () => {
    if (!confirming) { setConfirming(true); return; }
    const { ok, data } = await act(`/ride/driver/complete/${ride.id}`);
    if (ok) { adopt(null); setDone(data); loadSummary(); }
  };
  const cancel = async (reason: string) => {
    setPanel(null);
    const { ok } = await act(`/ride/driver/cancel/${ride.id}`, { reason });
    if (ok) adopt(null);
  };

  const rider = ride?.rider;
  const riderName = personName(rider, 'Rider');
  const messageRider = async () => {
    if (!navigation || !rider?.id) return;
    const { ok, data } = await postJson('/chats/direct', { targetUserId: rider.id });
    if (!ok) { setNotice('Could not open the chat.'); return; }
    navigation.navigate('ChatRoom', { roomId: data.id, roomName: riderName, roomType: 'DIRECT', targetUserId: rider.id });
  };

  // ── Map ───────────────────────────────────────────────────────────────────
  const here = fix ? { lat: fix.lat, lng: fix.lng } : null;
  const center = here ?? FALLBACK_CENTER;
  const inTrip = ride?.status === 'IN_PROGRESS';
  const shown = ride ?? request;
  const pickup = shown ? { lat: shown.pickupLat, lng: shown.pickupLng } : null;
  const dropoff = shown ? { lat: shown.dropoffLat, lng: shown.dropoffLng } : null;
  const target = ride ? (inTrip ? dropoff : pickup) : request ? dropoff : null;
  const route = useRoadRoute(
    ride ? (inTrip ? 'drive' : 'collect') : request ? `preview:${request.id}` : null,
    ride ? here ?? pickup : request ? pickup : null,
    target,
  );
  const cars: MapCar[] = fix ? [{ id: 'me', lat: fix.lat, lng: fix.lng, heading: fix.heading }] : [];
  const fit = ride ? [here, target].filter(Boolean) as { lat: number; lng: number }[]
    : request ? [here, pickup, dropoff].filter(Boolean) as { lat: number; lng: number }[]
    : [center];
  const focusKey = `${ride?.status ?? request?.id ?? 'idle'}:${!!here}:${route?.stamp ?? 0}:${recenter}`;

  // ── Sheets ────────────────────────────────────────────────────────────────
  const offlineSheet = (
    <RideSheet>
      <Notice text={notice} onClose={() => setNotice(null)} />
      <Text style={s.headline}>You're offline</Text>
      <Text style={s.sub}>Go online to receive trip requests.</Text>
      {hasVehicle ? (
        <ListRow
          icon="car"
          title={[profile.vehicleColor, profile.vehicleMake, profile.vehicleModel].filter(Boolean).join(' ')}
          sub={`${profile.vehiclePlate} · ${RIDE_CLASS_NAMES[(profile.vehicleClass as RideClassId) ?? 'GO']}`}
          onPress={openVehicle}
          right={<Ionicons name="pencil" size={15} color={p.muted} />}
        />
      ) : (
        <ListRow icon="car" title="Add your car" sub="Needed before your first trip" onPress={openVehicle} />
      )}
      <ListRow icon="receipt-outline" title="Your driving trips" sub={summary ? `${summary.totalRides} completed · ★ ${Number(summary.rating).toFixed(2)}` : undefined} onPress={() => setPanel('trips')} />
      <BigButton label="Go online" tone="go" icon="power" busy={busy} onPress={goOnline} style={{ marginTop: 14 }} />
    </RideSheet>
  );

  const onlineSheet = (
    <RideSheet>
      <Notice text={notice} onClose={() => setNotice(null)} />
      <View style={s.liveRow}>
        <View style={s.liveDot} />
        <Text style={s.headline}>You're online</Text>
      </View>
      <Text style={s.sub}>{fix ? 'Finding trips near you…' : 'Waiting for your location…'}</Text>
      <BigButton label="Go offline" tone="danger" busy={busy} onPress={() => setStatus(false)} style={{ marginTop: 16 }} />
    </RideSheet>
  );

  const pickupAway = request && (request.pickupDistanceKm ?? (here ? haversineKm(here, pickup!) : null));
  const requestSheet = request && (
    <RideSheet>
      <CountdownBar key={request.id} color={p.accent} track={p.card} onEnd={() => pass(request.id)} />
      <Notice text={notice} onClose={() => setNotice(null)} />
      <View style={s.requestTop}>
        <View style={{ flex: 1 }}>
          <Text style={s.fare}>{money(request.fare)}</Text>
          <Text style={s.sub}>
            {RIDE_CLASS_NAMES[(request.rideClass as RideClassId) ?? 'GO']} · {request.distanceKm != null ? `${kmText(request.distanceKm)} trip` : 'trip'}
          </Text>
        </View>
        <RoundIcon icon="close" label="Decline" onPress={() => pass(request.id)} />
      </View>
      <ListRow
        icon="person"
        title={personName(request.rider, 'Rider')}
        sub={[pickupAway != null ? `${kmText(pickupAway)} to pickup` : null, request.bookedBy ? `booked by ${personName(request.bookedBy, 'someone else')}` : null].filter(Boolean).join(' · ') || undefined}
      />
      <ListRow icon="location" title={request.pickupAddress} sub="Pickup" />
      <ListRow icon="flag" title={request.dropoffAddress} sub="Drop-off" />
      <BigButton label="Accept" tone="go" busy={busy} onPress={() => accept(request.id)} style={{ marginTop: 14 }} />
    </RideSheet>
  );

  const waited = ride?.arrivedAt ? Math.max(0, Math.floor((now - new Date(ride.arrivedAt).getTime()) / 1000)) : 0;
  const stage = inTrip ? 'trip' : ride?.arrivedAt ? 'arrived' : 'collect';
  const tripSheet = ride && (
    <RideSheet>
      <Notice text={notice} onClose={() => setNotice(null)} />
      <Text style={s.headline}>
        {stage === 'trip' ? `Drop off ${riderName}` : stage === 'arrived' ? `Waiting for ${riderName}` : `Pick up ${riderName}`}
      </Text>
      <Text style={s.sub} numberOfLines={2}>
        {inTrip ? ride.dropoffAddress : ride.pickupAddress}
        {stage === 'arrived' ? ` · ${Math.floor(waited / 60)}:${String(waited % 60).padStart(2, '0')}` : route ? ` · ${Math.max(1, Math.round(route.durationMin))} min` : ''}
      </Text>
      <View style={s.riderRow}>
        <PersonFace person={rider} size={44} />
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>{riderName}</Text>
          <Text style={s.sub}>{money(ride.fare)} · {RIDE_CLASS_NAMES[(ride.rideClass as RideClassId) ?? 'GO']}</Text>
          {!!ride.bookedBy && <Text style={s.sub} numberOfLines={1}>Booked by {personName(ride.bookedBy, 'someone else')}</Text>}
        </View>
        {stage !== 'arrived' && target && (
          <ActionButton icon="navigate" label="Navigate" tint={p.accent} onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${target.lat},${target.lng}`)} />
        )}
        <ActionButton icon="chatbubble-ellipses" label="Message" onPress={messageRider} />
      </View>

      {stage === 'collect' && <BigButton label="I've arrived" busy={busy} onPress={arrive} />}
      {stage === 'arrived' && (
        <>
          {ride.needsPin && (
            <TextInput
              style={s.pin}
              value={pin}
              onChangeText={(text) => setPin(text.replace(/\D/g, '').slice(0, 4))}
              keyboardType="number-pad"
              maxLength={4}
              placeholder="Rider's 4-digit code"
              placeholderTextColor={p.muted}
              accessibilityLabel="Rider's start code"
            />
          )}
          <BigButton label="Start trip" tone="go" busy={busy} disabled={ride.needsPin && pin.length < 4} onPress={start} />
        </>
      )}
      {stage === 'trip' && (
        <BigButton label={confirming ? 'Tap again to finish' : 'Complete trip'} tone={confirming ? 'go' : 'solid'} busy={busy} onPress={complete} />
      )}
      {!inTrip && (
        <Pressable onPress={() => setPanel('cancel')} style={s.link} accessibilityRole="button">
          <Text style={[s.sub, { color: p.bad, fontWeight: '700' }]}>Cancel trip</Text>
        </Pressable>
      )}
    </RideSheet>
  );

  const doneSheet = done && (
    <RideSheet>
      <Text style={s.sub}>Trip complete</Text>
      <Text style={s.fare}>{money(done.fare)}</Text>
      <Text style={s.sub}>
        {[done.distanceKm != null ? kmText(done.distanceKm) : null, done.durationMinutes ? `${done.durationMinutes} min` : null, done.completedAt ? clock(new Date(done.completedAt)) : null].filter(Boolean).join(' · ')}
        {' · paid to your wallet'}
      </Text>
      <BigButton label="Done" onPress={() => setDone(null)} style={{ marginTop: 16 }} />
    </RideSheet>
  );

  const full = (title: string, children: React.ReactNode) => (
    <View style={[s.full, { paddingTop: topInset + 8, paddingBottom: insets.bottom }]}>
      <View style={s.fullTop}>
        <Pressable hitSlop={10} onPress={() => setPanel(null)} accessibilityLabel="Back"><Ionicons name="arrow-back" size={24} color={p.ink} /></Pressable>
        <Text style={s.title}>{title}</Text>
      </View>
      {children}
    </View>
  );

  const field = (key: 'vehicleMake' | 'vehicleModel' | 'vehicleColor' | 'vehiclePlate', placeholder: string) => (
    <TextInput
      style={s.input}
      placeholder={placeholder}
      placeholderTextColor={p.muted}
      value={form[key]}
      maxLength={40}
      autoCapitalize={key === 'vehiclePlate' ? 'characters' : 'words'}
      onChangeText={(text) => setForm((f) => ({ ...f, [key]: text }))}
    />
  );

  return (
    <View style={s.root}>
      <RideMap
        dark={p.dark}
        center={center}
        self={riderAt}
        pickup={shown && !inTrip ? pickup : null}
        dropoff={shown && (inTrip || !ride) ? dropoff : null}
        pickupLabel={ride && !inTrip ? 'Pickup' : undefined}
        dropoffLabel={inTrip ? 'Drop-off' : undefined}
        cars={cars}
        route={route?.points}
        approximate={route ? !route.real : false}
        fit={fit}
        focusKey={focusKey}
        topInset={topInset + (summary ? 46 : 0)}
        bottomInset={sheetHeight}
      />

      {summary && !done && (
        <Pressable style={[s.earnings, { top: topInset + 6 }]} onPress={() => setPanel('trips')} accessibilityLabel="Today's earnings">
          <Text style={s.earningsText}>{money(summary.todayEarnings)}</Text>
          <Text style={s.earningsSub}>{summary.todayTrips} {summary.todayTrips === 1 ? 'trip' : 'trips'} today</Text>
        </Pressable>
      )}

      <View style={[s.recenter, { bottom: sheetHeight + 28 }]}>
        <RoundIcon icon="locate" label="Recentre the map" onPress={() => setRecenter((n) => n + 1)} />
      </View>

      <View style={s.bottom} pointerEvents="box-none" onLayout={(e) => setSheetHeight(Math.round(e.nativeEvent.layout.height))}>
        {doneSheet || tripSheet || requestSheet || (online ? onlineSheet : offlineSheet)}
      </View>

      {panel === 'trips' && full('Your driving trips', (
        <ScrollView>
          {!history.length && <Text style={[s.sub, { textAlign: 'center', marginTop: 30 }]}>Completed trips will appear here.</Text>}
          {history.map((r) => (
            <ListRow
              key={r.id}
              icon={r.status === 'COMPLETED' ? 'car' : 'close-circle-outline'}
              title={r.dropoffAddress ?? 'Trip'}
              sub={`${new Date(r.createdAt).toLocaleDateString()} · ${personName(r.rider, 'Rider')}`}
              right={<Text style={s.title}>{r.status === 'COMPLETED' ? money(r.fare + r.tip) : 'Cancelled'}</Text>}
            />
          ))}
        </ScrollView>
      ))}

      {panel === 'vehicle' && full('Your car', (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 20 }}>
          <Text style={s.sub}>Riders see these details so they can find you.</Text>
          <Notice text={notice} onClose={() => setNotice(null)} />
          {field('vehicleMake', 'Make (e.g. Toyota)')}
          {field('vehicleModel', 'Model (e.g. Corolla)')}
          {field('vehicleColor', 'Colour (e.g. White)')}
          {field('vehiclePlate', 'Number plate (e.g. ABC 123 GP)')}
          {CLASSES.map((id) => (
            <Pressable key={id} onPress={() => setForm((f) => ({ ...f, vehicleClass: id }))} style={[s.classRow, form.vehicleClass === id && { borderColor: p.ink }]} accessibilityRole="button" accessibilityLabel={RIDE_CLASS_NAMES[id]}>
              <CarArt kind={id} width={54} />
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{RIDE_CLASS_NAMES[id]}</Text>
                <Text style={s.sub}>{CLASS_HINT[id]}</Text>
              </View>
              {form.vehicleClass === id && <Ionicons name="checkmark-circle" size={20} color={p.ink} />}
            </Pressable>
          ))}
          <BigButton label="Save car" busy={busy} onPress={saveVehicle} />
        </ScrollView>
      ))}

      {panel === 'cancel' && (
        <View style={s.scrim}>
          <Pressable style={{ flex: 1 }} onPress={() => setPanel(null)} accessibilityLabel="Close" />
          <RideSheet>
            <Text style={s.headline}>Cancel this trip?</Text>
            {CANCEL_REASONS.map((reason) => <ListRow key={reason} icon="ellipse-outline" title={reason} onPress={() => cancel(reason)} />)}
            <BigButton label="Keep the trip" style={{ marginTop: 14 }} onPress={() => setPanel(null)} />
          </RideSheet>
        </View>
      )}
    </View>
  );
}

/** Runs down while a request is on screen, then passes it up. */
function CountdownBar({ color, track, onEnd }: { color: string; track: string; onEnd: () => void }) {
  const progress = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const run = Animated.timing(progress, { toValue: 0, duration: REQUEST_SECONDS * 1000, easing: Easing.linear, useNativeDriver: false });
    run.start(({ finished }) => { if (finished) onEnd(); });
    return () => run.stop();
  }, []);
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: track, overflow: 'hidden', marginBottom: 12 }}>
      <Animated.View style={{ height: 6, backgroundColor: color, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
    </View>
  );
}

const makeStyles = (p: RidePalette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: p.paper },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  full: { ...StyleSheet.absoluteFill, backgroundColor: p.paper, paddingHorizontal: 18 },
  fullTop: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 12 },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  headline: { color: p.ink, fontSize: 22, fontWeight: '800', marginBottom: 2 },
  title: { color: p.ink, fontSize: 16, fontWeight: '700' },
  sub: { color: p.muted, fontSize: 13 },
  fare: { color: p.ink, fontSize: 34, fontWeight: '900', fontVariant: ['tabular-nums'] },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  liveDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: p.good },
  requestTop: { flexDirection: 'row', alignItems: 'flex-start' },
  riderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  pin: { backgroundColor: p.card, color: p.ink, borderRadius: 12, height: 52, textAlign: 'center', fontSize: 20, fontWeight: '800', letterSpacing: 2, marginBottom: 10 },
  link: { alignSelf: 'center', paddingTop: 14 },
  input: { backgroundColor: p.card, color: p.ink, borderRadius: 10, paddingHorizontal: 14, height: 48, fontSize: 15 },
  classRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderColor: p.line, borderRadius: 14, padding: 10 },
  earnings: { position: 'absolute', alignSelf: 'center', backgroundColor: '#111', borderRadius: 24, paddingHorizontal: 18, paddingVertical: 6, alignItems: 'center', boxShadow: '0px 3px 10px rgba(0,0,0,0.3)' },
  earningsText: { color: '#FFF', fontSize: 17, fontWeight: '900', fontVariant: ['tabular-nums'] },
  earningsSub: { color: 'rgba(255,255,255,0.7)', fontSize: 10.5 },
  recenter: { position: 'absolute', right: 14 },
});
