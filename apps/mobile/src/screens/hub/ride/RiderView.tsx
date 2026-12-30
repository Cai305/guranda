import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Linking, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View, useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rideSocket } from '../../../services/RideSocketService';
import type { GeocodeSuggestion } from '../../../utils/geocoding';
import { searchPlaces, reversePlace } from './mapbox';
import { haversineKm } from '../../../utils/routing';
import RideMap, { MapCar } from './RideMap';
import RideReceipt from './RideReceipt';
import { getJson, postJson, useRiderTrip } from './useRiderTrip';
import { useRideLocation } from './useRideLocation';
import { useRoadRoute } from './useRoadRoute';
import { useAuth } from '../../../context/AuthContext';
import type { RideParams } from './rideLinks';
import {
  ActionButton, BigButton, CarArt, Coord, EMERGENCY_NUMBER, FALLBACK_CENTER, ListRow, Notice, PersonFace, Place,
  RIDE_CLASS_NAMES, RideClassId, RidePalette, RideSheet, RoundIcon, inMinutes, kmText, money, personName, useRidePalette,
} from './rideUi';
import { useHardwareBack } from '../../../navigation/useHardwareBack';

type Step = 'home' | 'search' | 'pin' | 'options';
type Field = 'pickup' | 'dropoff';
type PinFor = 'confirm' | 'pickup' | 'dropoff' | 'home' | 'work';
const CANCEL_REASONS = ['Waiting too long', 'Wrong pickup spot', 'Changed my plans', 'Booked by mistake'];
const REQUEST_TTL_MS = 3 * 60_000;

/** The other person in this booking, if it isn't just the rider's own trip. */
type Other = { kind: 'for' | 'ask'; id: string; name: string };
const otherFrom = (link?: RideParams): Other | null =>
  link?.person && (link.intent === 'for' || link.intent === 'ask') ? { kind: link.intent, ...link.person } : null;
// A link is applied once, even if this view is taken down and put back.
let appliedLink = 0;

export default function RiderView({ navigation, link }: { navigation?: any; link?: RideParams }) {
  const me = useAuth().user?.userId;
  const p = useRidePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const topInset = Math.max(insets.top, 20) + 56;

  const { fix, denied } = useRideLocation();
  const here: Coord | null = fix ? { lat: fix.lat, lng: fix.lng } : null;
  const [notice, setNotice] = useState<string | null>(null);
  const { ride, setRide, receipt, setReceipt, driverAt, nearby, setNearby, refresh } = useRiderTrip(setNotice);

  const [step, setStep] = useState<Step>('home');
  const [pickup, setPickup] = useState<Place | null>(null);
  const [dropoff, setDropoff] = useState<Place | null>(null);
  const [field, setField] = useState<Field>('dropoff');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState<'home' | 'work' | null>(null);
  const [pinFor, setPinFor] = useState<PinFor>('confirm');
  const [pinStart, setPinStart] = useState<Coord>(FALLBACK_CENTER);
  const [pinAt, setPinAt] = useState<Place | null>(null);
  const [choice, setChoice] = useState<RideClassId>('GO');
  const [estimate, setEstimate] = useState<any>(null);
  const [places, setPlaces] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<'trips' | 'cancel' | 'safety' | null>(null);
  const [sheetHeight, setSheetHeight] = useState(220);
  const [now, setNow] = useState(Date.now());
  const [recenter, setRecenter] = useState(0);
  const [other, setOther] = useState<Other | null>(() => (link?.at !== appliedLink ? otherFrom(link) : null));
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const view = receipt ? 'receipt'
    : ride ? (ride.status === 'REQUESTED' ? 'matching' : ride.status === 'IN_PROGRESS' ? 'trip' : 'arriving')
    : step;
  useHardwareBack(panel !== null || view === 'pin' || view === 'options' || view === 'search', () => {
    if (panel !== null) setPanel(null);
    else if (view === 'pin') setStep(pinFor === 'confirm' ? 'options' : 'search');
    else if (view === 'options') setStep('home');
    else setStep(dropoff && pickup && !saving ? 'options' : 'home');
  });

  const from: Coord | null = ride ? { lat: ride.pickupLat, lng: ride.pickupLng } : pickup;
  const to: Coord | null = ride ? { lat: ride.dropoffLat, lng: ride.dropoffLng } : dropoff;

  const tripRoute = useRoadRoute(view === 'options' || view === 'matching' ? 'plan' : null, from, to);
  const liveRoute = useRoadRoute(
    view === 'arriving' ? 'approach' : view === 'trip' ? 'ride' : null,
    driverAt ?? (view === 'trip' ? from : null),
    view === 'arriving' ? from : to,
  );

  const loadExtras = async () => {
    const [saved, past, wallet] = await Promise.all([
      getJson('/ride/places').catch(() => null),
      getJson('/ride/history').catch(() => null),
      getJson('/wallets/me').catch(() => null),
    ]);
    if (saved) setPlaces(saved);
    if (past) setHistory(past);
    if (wallet) setBalance(Number(wallet.balanceMasheleni));
  };
  useEffect(() => { loadExtras(); }, [receipt?.id, ride?.status]);

  // The device's position is the pickup unless the rider picks something else.
  const usePositionAsPickup = async (at: Coord) => {
    setPickup({ ...at, address: 'Current location' });
    const address = await reversePlace(at.lat, at.lng);
    setPickup((old) => (old && old.lat === at.lat && old.lng === at.lng ? { ...old, address } : old));
  };
  useEffect(() => { if (here && !pickup && !ride && other?.kind !== 'for') usePositionAsPickup(here); }, [!!here, !ride, other?.kind]);

  // Arriving from a chat: fill in what it gave and ask for the rest.
  useEffect(() => {
    if (!link?.at || link.at === appliedLink) return;
    appliedLink = link.at;
    if (!link.intent) return;
    const next = otherFrom(link);
    const needsPickup = next?.kind === 'for' && !link.pickup;
    setOther(next);
    setPanel(null);
    setSaving(null);
    setEstimate(null);
    setQuery('');
    setSuggestions([]);
    setNotice(null);
    if (link.rideClass) setChoice(link.rideClass);
    setDropoff(link.dropoff ?? null);
    if (link.pickup) setPickup(link.pickup);
    else if (needsPickup) setPickup(null);
    else if (here) usePositionAsPickup(here);
    setField(needsPickup ? 'pickup' : 'dropoff');
    if (link.dropoff && !needsPickup) setStep('options');
    else setStep(next || link.dropoff ? 'search' : 'home');
  }, [link?.at]);

  // There is one live trip at a time, so a booking for someone can't start on top of it.
  useEffect(() => {
    if (!ride || !other) return;
    if (ride.passengerId !== other.id) setNotice('Finish this trip before arranging another one.');
    setOther(null);
  }, [ride?.id, other?.id]);

  // The driver can see where the rider is waiting.
  useEffect(() => {
    if (ride && ride.status !== 'REQUESTED' && fix && (ride.passengerId ?? ride.riderId) === me) {
      rideSocket.updateRiderLocation(fix.lat, fix.lng, ride.id);
    }
  }, [ride?.id, ride?.status, fix?.lat, fix?.lng]);

  // Nearby cars while there is no trip yet.
  useEffect(() => {
    if (ride) return;
    const at = pickup ?? here ?? FALLBACK_CENTER;
    const load = () => getJson(`/ride/drivers/nearby?lat=${at.lat}&lng=${at.lng}`)
      .then((list) => {
        if (Array.isArray(list)) setNearby(list.map((d: any) => ({ id: d.userId, lat: d.lat, lng: d.lng })));
      })
      .catch(() => {});
    rideSocket.joinLobby();
    load();
    const timer = setInterval(load, 15_000);
    return () => { clearInterval(timer); rideSocket.leaveLobby(); };
  }, [!ride, pickup?.lat, pickup?.lng, !!here]);

  useEffect(() => {
    if (view !== 'options' && view !== 'pin') return;
    if (!pickup || !dropoff) return;
    let gone = false;
    const load = () => getJson(`/ride/fare-estimate?pickupLat=${pickup.lat}&pickupLng=${pickup.lng}&dropoffLat=${dropoff.lat}&dropoffLng=${dropoff.lng}`)
      .then((est) => { if (!gone && est?.options) setEstimate(est); })
      .catch(() => {});
    load();
    const timer = setInterval(load, 10_000);
    return () => { gone = true; clearInterval(timer); };
  }, [view, pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

  useEffect(() => {
    if (view !== 'matching') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [view]);

  useEffect(() => {
    if (!receipt) return;
    setStep('home');
    setDropoff(null);
    setPanel(null);
  }, [receipt?.id]);

  // ── Choosing places ───────────────────────────────────────────────────────
  const openSearch = (which: Field = 'dropoff') => {
    setSaving(null);
    setField(which);
    setQuery('');
    setSuggestions([]);
    setStep('search');
  };

  const addPlace = (label: 'home' | 'work') => {
    setSaving(label);
    setQuery('');
    setSuggestions([]);
    setStep('search');
  };

  const type = (text: string) => {
    setQuery(text);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (text.trim().length < 3) { setSuggestions([]); setSearching(false); return; }
    setSearching(true);
    searchTimer.current = setTimeout(async () => {
      setSuggestions(await searchPlaces(text, here));
      setSearching(false);
    }, 450);
  };

  const choose = async (place: Place) => {
    setQuery('');
    setSuggestions([]);
    if (saving) {
      const { ok, data } = await postJson('/ride/places', { label: saving, ...place });
      if (!ok) setNotice(data?.message ?? 'Could not save that place.');
      setSaving(null);
      await loadExtras();
      setStep('home');
      return;
    }
    if (field === 'pickup') {
      setPickup(place);
      if (dropoff) setStep('options'); else setField('dropoff');
    } else {
      setDropoff(place);
      setEstimate(null);
      if (pickup) setStep('options'); else setField('pickup');
    }
  };

  const goTo = (place: Place) => {
    setDropoff(place);
    setEstimate(null);
    if (pickup) setStep('options');
    else openSearch('pickup');
  };

  const openPin = (purpose: PinFor, start: Coord) => {
    setPinFor(purpose);
    setPinStart(start);
    setPinAt(null);
    setStep('pin');
    movePin(start);
  };

  const movePin = (at: Coord) => {
    if (pinTimer.current) clearTimeout(pinTimer.current);
    setPinAt(null);
    pinTimer.current = setTimeout(async () => {
      setPinAt({ ...at, address: await reversePlace(at.lat, at.lng) });
    }, 500);
  };

  // ── Trip actions ──────────────────────────────────────────────────────────
  const openChat = async (id: string, name: string) => {
    setPanel(null);
    if (!navigation) return;
    const { ok, data } = await postJson('/chats/direct', { targetUserId: id });
    if (!ok) { setNotice('Could not open the chat.'); return; }
    navigation.navigate('ChatRoom', { roomId: data.id, roomName: name, roomType: 'DIRECT', targetUserId: id });
  };

  const request = async (start: Place) => {
    if (!dropoff) return;
    setBusy(true);
    setNotice(null);
    const trip = {
      pickupLat: start.lat, pickupLng: start.lng, pickupAddress: start.address,
      dropoffLat: dropoff.lat, dropoffLng: dropoff.lng, dropoffAddress: dropoff.address,
      rideClass: choice,
    };
    if (other?.kind === 'ask') {
      const sent = await postJson('/ride/asks', { ...trip, toUserId: other.id });
      setBusy(false);
      if (!sent.ok) { setStep('options'); setNotice(sent.data?.message ?? 'Could not send the request.'); return; }
      setOther(null);
      setDropoff(null);
      setStep('home');
      setNotice(`Sent to ${other.name}. You'll see the trip here if they book it.`);
      openChat(other.id, other.name);
      return;
    }
    const { ok, data } = await postJson('/ride/rider/request', { ...trip, passengerId: other?.id });
    setBusy(false);
    setPickup(start);
    setStep('options');
    if (ok) setRide(data);
    else { setNotice(data?.message ?? 'Could not request the ride.'); refresh(); }
  };

  const confirmPin = async () => {
    if (!pinAt) return;
    if (pinFor === 'confirm') return request(pinAt);
    if (pinFor === 'home' || pinFor === 'work') {
      await postJson('/ride/places', { label: pinFor, ...pinAt });
      await loadExtras();
      setStep('home');
      return;
    }
    if (pinFor === 'pickup') { setPickup(pinAt); setStep(dropoff ? 'options' : 'search'); setField('dropoff'); }
    else { setDropoff(pinAt); setEstimate(null); setStep(pickup ? 'options' : 'search'); setField('pickup'); }
  };

  const cancel = async (reason: string) => {
    if (!ride) return;
    setPanel(null);
    setBusy(true);
    const { ok, data } = await postJson(`/ride/rider/cancel/${ride.id}`, { reason });
    setBusy(false);
    if (ok) setRide(null);
    else { setNotice(data?.message ?? 'Could not cancel.'); refresh(); }
  };

  const driver = ride?.driver;
  const car = ride?.driverProfile;
  const driverName = personName(driver, 'Your driver');
  const eta = liveRoute ? Math.max(1, Math.round(liveRoute.durationMin)) : null;

  const messageDriver = () => { if (driver?.id) openChat(driver.id, driverName); };

  // A trip can be paid for by one person and taken by another.
  const forFriend = ride?.passengerId && ride.riderId === me ? personName(ride.passenger, 'your friend') : null;
  const paidFor = ride?.passengerId === me ? personName(ride.rider, 'Someone') : null;
  const between = forFriend ? `You're paying for ${forFriend}'s ride` : paidFor ? `${paidFor} booked this and is paying` : null;

  const shareTrip = async () => {
    setPanel(null);
    if (!ride) return;
    const text = `${forFriend ? `${forFriend} is` : "I'm"} on a Guranda ride with ${driverName} in a ${[car?.vehicleColor, car?.vehicleMake, car?.vehicleModel].filter(Boolean).join(' ')}, plate ${car?.vehiclePlate ?? 'unknown'}, going to ${ride.dropoffAddress}.`;
    try {
      await Share.share({ message: text });
    } catch {
      await Clipboard.setStringAsync(text);
      setNotice('Trip details copied. Paste them to someone you trust.');
    }
  };

  // ── Map ───────────────────────────────────────────────────────────────────
  const center = here ?? pickup ?? FALLBACK_CENTER;
  const driverCar: MapCar[] = driverAt ? [{ id: 'mine', lat: driverAt.lat, lng: driverAt.lng, heading: driverAt.heading }] : [];
  const liveKey = `${view}:${!!driverAt}:${liveRoute?.stamp ?? 0}`;
  const map = {
    home: { fit: [center], key: `home:${!!here}`, cars: nearby },
    search: { fit: [center], key: 'search', cars: nearby },
    pin: { fit: [pinStart], key: `pin:${pinFor}`, cars: [] },
    options: { fit: tripRoute?.points ?? [from, to].filter(Boolean) as Coord[], key: `options:${tripRoute?.stamp ?? 0}:${dropoff?.lat}`, cars: nearby },
    matching: { fit: [from ?? center], key: 'matching', cars: nearby },
    arriving: { fit: [...driverCar, from!].filter(Boolean) as Coord[], key: liveKey, cars: driverCar },
    trip: { fit: [...driverCar, to!].filter(Boolean) as Coord[], key: liveKey, cars: driverCar },
    receipt: { fit: [center], key: 'receipt', cars: [] },
  }[view];
  const route = view === 'options' ? tripRoute : view === 'arriving' || view === 'trip' ? liveRoute : null;

  // ── Sheets ────────────────────────────────────────────────────────────────
  const saved = (label: string) => places.find((x) => x.label === label);
  const recents = history
    .filter((r) => r.dropoffAddress)
    .filter((r, i, all) => all.findIndex((o) => o.dropoffAddress === r.dropoffAddress) === i)
    .slice(0, 3)
    .map((r) => ({ lat: r.dropoffLat, lng: r.dropoffLng, address: r.dropoffAddress }));

  const placeShortcuts = (pick: (place: Place) => void) => (
    <>
      {(['home', 'work'] as const).map((label) => {
        const place = saved(label);
        const title = label === 'home' ? 'Home' : 'Work';
        return (
          <ListRow
            key={label}
            icon={label === 'home' ? 'home' : 'briefcase'}
            title={place ? title : `Add ${title.toLowerCase()}`}
            sub={place?.address}
            onPress={() => (place ? pick({ lat: place.lat, lng: place.lng, address: place.address }) : addPlace(label))}
            right={place ? (
              <Pressable hitSlop={10} accessibilityLabel={`Change ${title.toLowerCase()}`} onPress={() => addPlace(label)}>
                <Ionicons name="pencil" size={15} color={p.muted} />
              </Pressable>
            ) : undefined}
          />
        );
      })}
    </>
  );

  const otherTitle = other ? (other.kind === 'for' ? `Ride for ${other.name}` : `Asking ${other.name} for a ride`) : null;
  const otherChip = otherTitle ? (
    <View style={s.otherChip}>
      <Ionicons name={other?.kind === 'for' ? 'gift' : 'hand-left'} size={15} color={p.paper} />
      <Text style={s.otherText} numberOfLines={1}>{otherTitle}</Text>
      <Pressable hitSlop={10} accessibilityLabel="Book for myself instead" onPress={() => { setOther(null); setNotice(null); }}>
        <Ionicons name="close" size={17} color={p.paper} />
      </Pressable>
    </View>
  ) : null;

  const homeSheet = (
    <RideSheet>
      {otherChip}
      <Notice text={notice} onClose={() => setNotice(null)} />
      <Pressable style={s.where} onPress={() => openSearch()} accessibilityRole="button" accessibilityLabel="Where to?">
        <Ionicons name="search" size={20} color={p.ink} />
        <Text style={s.whereText}>Where to?</Text>
        <View style={s.nowChip}>
          <Ionicons name="time" size={13} color={p.ink} />
          <Text style={s.nowText}>Now</Text>
        </View>
      </Pressable>
      {placeShortcuts(goTo)}
      {recents.slice(0, 2).map((place) => (
        <ListRow key={place.address} icon="time-outline" title={place.address} onPress={() => goTo(place)} />
      ))}
      {history.length > 0 && <ListRow icon="receipt-outline" title="Your trips" onPress={() => setPanel('trips')} />}
      {denied && <Text style={s.hint}>Location is off, so set your pickup yourself.</Text>}
    </RideSheet>
  );

  const options: any[] = estimate?.options ?? [];
  const picked = options.find((o) => o.id === choice);
  // When asking, it's their wallet that has to cover it.
  const short = other?.kind !== 'ask' && picked && balance !== null && balance < picked.fare;

  const optionsSheet = (
    <RideSheet>
      {otherChip}
      <View style={s.sheetTop}>
        <Pressable hitSlop={10} onPress={() => setStep('home')} accessibilityLabel="Back"><Ionicons name="arrow-back" size={22} color={p.ink} /></Pressable>
        <Pressable style={{ flex: 1 }} onPress={() => openSearch()} accessibilityLabel="Change destination">
          <Text style={s.title} numberOfLines={1}>{dropoff?.address}</Text>
          <Text style={s.sub} numberOfLines={1}>
            {pickup ? `From ${pickup.address}` : 'Choose a pickup'}
            {tripRoute ? ` · ${kmText(tripRoute.distanceKm)} · ${Math.round(tripRoute.durationMin)} min` : ''}
          </Text>
        </Pressable>
      </View>
      <Notice text={notice} onClose={() => setNotice(null)} />
      {!pickup && <ListRow icon="location" title="Set the pickup" onPress={() => openSearch('pickup')} />}
      {!!pickup && !options.length && <ActivityIndicator color={p.ink} style={{ marginVertical: 30 }} />}
      <ScrollView style={{ maxHeight: height * 0.34 }}>
        {options.map((o) => (
          <Pressable
            key={o.id}
            onPress={() => setChoice(o.id)}
            accessibilityRole="button"
            accessibilityLabel={`${o.name} ${money(o.fare)}`}
            style={[s.option, o.id === choice && { borderColor: p.ink }]}
          >
            <CarArt kind={o.id} width={62} />
            <View style={{ flex: 1 }}>
              <Text style={s.optionName}>{o.name}  <Ionicons name="person" size={12} color={p.muted} /> <Text style={s.sub}>{o.seats}</Text></Text>
              <Text style={s.sub} numberOfLines={1}>
                {o.pickupEtaMinutes === null
                  ? 'No cars nearby right now'
                  : `${o.pickupEtaMinutes} min away · arrive ${inMinutes(o.pickupEtaMinutes + (tripRoute?.durationMin ?? estimate.etaMinutes))}`}
              </Text>
              <Text style={s.blurb}>{o.blurb}</Text>
            </View>
            <Text style={s.price}>{money(o.fare)}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={s.pay}>
        <Ionicons name="wallet" size={17} color={p.ink} />
        <Text style={s.payText}>{other?.kind === 'ask' ? `${other.name} pays` : `Wallet${balance !== null ? ` · ${money(balance)}` : ''}`}</Text>
        {short && <Text style={[s.sub, { color: p.bad }]}>Not enough for this ride</Text>}
      </View>
      <BigButton
        label={`Choose ${RIDE_CLASS_NAMES[choice]}`}
        disabled={!picked || !pickup || short}
        onPress={() => pickup && openPin('confirm', pickup)}
      />
    </RideSheet>
  );

  const pinTitle = { confirm: 'Confirm your pickup spot', pickup: 'Set your pickup', dropoff: 'Set your destination', home: 'Set your home', work: 'Set your work' }[pinFor];
  const confirmLabel = other?.kind === 'ask'
    ? `Send to ${other.name}${picked ? ` · about ${money(picked.fare)}` : ''}`
    : `${other ? `Book for ${other.name}` : 'Confirm pickup'}${picked ? ` · ${money(picked.fare)}` : ''}`;
  const pinSheet = (
    <RideSheet>
      {pinFor === 'confirm' && otherChip}
      <View style={s.sheetTop}>
        <Pressable hitSlop={10} onPress={() => setStep(pinFor === 'confirm' ? 'options' : 'search')} accessibilityLabel="Back"><Ionicons name="arrow-back" size={22} color={p.ink} /></Pressable>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{pinTitle}</Text>
          <Text style={s.sub}>Move the map to adjust</Text>
        </View>
      </View>
      <Notice text={notice} onClose={() => setNotice(null)} />
      <View style={s.addressBox}>
        <Text style={s.addressText} numberOfLines={2}>{pinAt?.address ?? 'Finding the address…'}</Text>
      </View>
      <BigButton
        label={pinFor === 'confirm' ? confirmLabel : 'Confirm location'}
        disabled={!pinAt}
        busy={busy}
        onPress={confirmPin}
      />
    </RideSheet>
  );

  const left = ride ? Math.max(0, new Date(ride.createdAt).getTime() + REQUEST_TTL_MS - now) : 0;
  const matchingSheet = (
    <RideSheet>
      <Notice text={notice} onClose={() => setNotice(null)} />
      <Text style={s.headline}>Finding your {RIDE_CLASS_NAMES[(ride?.rideClass as RideClassId) ?? 'GO']}…</Text>
      <Text style={s.sub}>{between ?? 'Asking drivers near your pickup'}</Text>
      <View style={s.track}><View style={[s.fill, { width: `${100 - (left / REQUEST_TTL_MS) * 100}%` }]} /></View>
      <ListRow icon="location" title={ride?.pickupAddress ?? ''} sub="Pickup" />
      <ListRow icon="flag" title={ride?.dropoffAddress ?? ''} sub={money(ride?.fare)} />
      <BigButton label="Cancel request" tone="danger" busy={busy} style={{ marginTop: 14 }} onPress={() => cancel('Cancelled while searching')} />
    </RideSheet>
  );

  const driverBlock = (
    <View style={s.driverRow}>
      <PersonFace person={driver} />
      <View style={{ flex: 1 }}>
        <Text style={s.title} numberOfLines={1}>{driverName}</Text>
        <View style={s.ratingRow}>
          <Ionicons name="star" size={13} color={p.gold} />
          <Text style={s.sub}>{Number(car?.rating ?? 5).toFixed(2)} · {car?.totalRides ?? 0} {car?.totalRides === 1 ? 'trip' : 'trips'}</Text>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={s.plate}>{car?.vehiclePlate ?? '—'}</Text>
        <Text style={s.sub} numberOfLines={1}>{[car?.vehicleColor, car?.vehicleMake, car?.vehicleModel].filter(Boolean).join(' ') || 'Car'}</Text>
      </View>
    </View>
  );

  const actions = (
    <View style={s.actions}>
      <ActionButton icon="chatbubble-ellipses" label="Message" onPress={messageDriver} />
      <ActionButton icon="share-social" label="Share trip" onPress={shareTrip} />
      <ActionButton icon="shield-checkmark" label="Safety" tint={p.accent} onPress={() => setPanel('safety')} />
      {view === 'arriving' && <ActionButton icon="close" label="Cancel" tint={p.bad} onPress={() => setPanel('cancel')} />}
    </View>
  );

  const arrivingSheet = (
    <RideSheet>
      <Notice text={notice} onClose={() => setNotice(null)} />
      <Text style={s.headline}>{ride?.arrivedAt ? (forFriend ? `${forFriend}'s driver is here` : 'Your driver is here') : eta ? `Pickup in ${eta} min` : 'Your driver is on the way'}</Text>
      <Text style={s.sub}>{ride?.arrivedAt && !forFriend ? 'Check the plate before you get in' : ride?.pickupAddress}</Text>
      {!!between && <Text style={s.sub}>{between}</Text>}
      {!!ride?.pin && (
        <View style={s.pinRow} accessibilityLabel={`Start code ${ride.pin}`}>
          <Text style={[s.sub, { flex: 1 }]}>{forFriend ? `${forFriend} gives the driver this code` : 'Give your driver this code to start'}</Text>
          {ride.pin.split('').map((digit: string, i: number) => <Text key={i} style={s.digit}>{digit}</Text>)}
        </View>
      )}
      {driverBlock}
      {actions}
    </RideSheet>
  );

  const total = ride?.distanceKm || 1;
  const remaining = liveRoute?.distanceKm ?? total;
  const tripSheet = (
    <RideSheet>
      <Notice text={notice} onClose={() => setNotice(null)} />
      <Text style={s.headline}>{eta ? `Arriving at ${inMinutes(eta)}` : 'On your way'}</Text>
      <Text style={s.sub} numberOfLines={1}>{ride?.dropoffAddress} · {money(ride?.fare)}</Text>
      {!!between && <Text style={s.sub}>{between}</Text>}
      <View style={s.track}><View style={[s.fill, { width: `${Math.min(96, Math.max(4, (1 - remaining / Math.max(total, remaining)) * 100))}%` }]} /></View>
      {driverBlock}
      {actions}
    </RideSheet>
  );

  const searchPanel = (
    <View style={[s.full, { paddingTop: topInset + 8, paddingBottom: insets.bottom }]}>
      <View style={s.sheetTop}>
        <Pressable hitSlop={10} onPress={() => setStep(dropoff && pickup && !saving ? 'options' : 'home')} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={p.ink} />
        </Pressable>
        <Text style={s.title}>{saving ? `Set your ${saving} address` : 'Plan your ride'}</Text>
      </View>
      {!saving && otherChip}
      {saving ? (
        <TextInput autoFocus style={s.input} placeholder="Search for an address" placeholderTextColor={p.muted} value={query} onChangeText={type} />
      ) : (
        <View style={s.fields}>
          <View style={s.rail}>
            <View style={s.railDot} />
            <View style={s.railLine} />
            <View style={s.railSquare} />
          </View>
          <View style={{ flex: 1, gap: 8 }}>
            {(['pickup', 'dropoff'] as const).map((which) => {
              const place = which === 'pickup' ? pickup : dropoff;
              return (
                <TextInput
                  key={`${which}:${field === which}`}
                  autoFocus={field === which}
                  style={[s.input, field === which && { borderColor: p.ink }]}
                  placeholder={which === 'pickup' ? (other?.kind === 'for' ? `Where is ${other.name}?` : 'Pickup location') : 'Where to?'}
                  placeholderTextColor={p.muted}
                  value={field === which ? query : place?.address ?? ''}
                  onFocus={() => { if (field !== which) { setField(which); setQuery(''); setSuggestions([]); } }}
                  onChangeText={type}
                />
              );
            })}
          </View>
        </View>
      )}
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
        {searching && <ActivityIndicator color={p.ink} style={{ marginVertical: 12 }} />}
        {suggestions.map((x) => (
          <ListRow
            key={`${x.lat},${x.lng}`}
            icon="location-outline"
            title={x.shortName}
            sub={here ? `${kmText(haversineKm(here, x))} away` : undefined}
            onPress={() => choose({ lat: x.lat, lng: x.lng, address: x.shortName })}
          />
        ))}
        {!searching && query.trim().length >= 3 && !suggestions.length && <Text style={s.hint}>No matching places found.</Text>}
        {field === 'pickup' && !saving && here && (
          <ListRow icon="navigate" title="Use my current location" onPress={() => { usePositionAsPickup(here); if (dropoff) setStep('options'); else setField('dropoff'); }} />
        )}
        <ListRow icon="pin" title="Set location on map" onPress={() => openPin(saving ?? field, (field === 'pickup' ? pickup : dropoff) ?? center)} />
        {!saving && suggestions.length === 0 && (
          <>
            {placeShortcuts(choose)}
            {recents.map((place) => <ListRow key={place.address} icon="time-outline" title={place.address} onPress={() => choose(place)} />)}
          </>
        )}
      </ScrollView>
    </View>
  );

  const sheets = { home: homeSheet, search: null, options: optionsSheet, pin: pinSheet, matching: matchingSheet, arriving: arrivingSheet, trip: tripSheet, receipt: null };

  return (
    <View style={s.root}>
      <RideMap
        dark={p.dark}
        center={center}
        self={here}
        pickup={view === 'options' || view === 'matching' || view === 'arriving' ? from : null}
        dropoff={view === 'options' || view === 'trip' ? to : null}
        pickupLabel={view === 'arriving' ? (ride?.arrivedAt ? 'Meet here' : eta ? `${eta} min` : undefined) : view === 'options' && picked?.pickupEtaMinutes ? `${picked.pickupEtaMinutes} min` : undefined}
        dropoffLabel={view === 'trip' && eta ? `Arrive ${inMinutes(eta)}` : undefined}
        cars={map.cars}
        route={route?.points}
        approximate={route ? !route.real : false}
        searching={view === 'matching'}
        fit={map.fit}
        focusKey={`${map.key}:${recenter}`}
        topInset={topInset}
        bottomInset={sheetHeight}
        pinMode={view === 'pin'}
        onPinMove={movePin}
      />

      {view === 'pin' && (
        <View style={s.centerPin} pointerEvents="none">
          <View style={s.pinHead}><View style={s.pinDot} /></View>
          <View style={s.pinStem} />
        </View>
      )}

      {(view === 'home' || view === 'arriving' || view === 'trip') && (
        <View style={[s.recenter, { bottom: sheetHeight + 28 }]}>
          <RoundIcon icon="locate" label="Recentre the map" onPress={() => setRecenter((n) => n + 1)} />
        </View>
      )}

      {view === 'search' ? searchPanel : (
        <View style={s.bottom} pointerEvents="box-none" onLayout={(e) => setSheetHeight(Math.round(e.nativeEvent.layout.height))}>
          {sheets[view]}
        </View>
      )}

      {view === 'receipt' && (
        <RideReceipt
          receipt={receipt}
          topInset={topInset}
          bottomInset={insets.bottom}
          onClose={() => setReceipt(null)}
          onBookAgain={(place) => { setReceipt(null); goTo(place); }}
        />
      )}

      {panel === 'trips' && (
        <View style={[s.full, { paddingTop: topInset + 8, paddingBottom: insets.bottom }]}>
          <View style={s.sheetTop}>
            <Pressable hitSlop={10} onPress={() => setPanel(null)} accessibilityLabel="Back"><Ionicons name="arrow-back" size={24} color={p.ink} /></Pressable>
            <Text style={s.title}>Your trips</Text>
          </View>
          <ScrollView>
            {history.map((r) => (
              <ListRow
                key={r.id}
                icon={r.status === 'COMPLETED' ? 'car' : 'close-circle-outline'}
                title={r.dropoffAddress ?? 'Trip'}
                sub={`${new Date(r.createdAt).toLocaleDateString()} · ${r.status === 'COMPLETED' ? money(r.fare + r.tip) : 'Cancelled'}`}
                onPress={() => {
                  setPanel(null);
                  if (r.status === 'COMPLETED') setReceipt(r);
                  else goTo({ lat: r.dropoffLat, lng: r.dropoffLng, address: r.dropoffAddress });
                }}
                right={<Ionicons name="chevron-forward" size={16} color={p.muted} />}
              />
            ))}
          </ScrollView>
        </View>
      )}

      {(panel === 'cancel' || panel === 'safety') && (
        <View style={s.scrim}>
          <Pressable style={{ flex: 1 }} onPress={() => setPanel(null)} accessibilityLabel="Close" />
          <RideSheet>
            {panel === 'cancel' ? (
              <>
                <Text style={s.headline}>Cancel this trip?</Text>
                {CANCEL_REASONS.map((reason) => <ListRow key={reason} icon="ellipse-outline" title={reason} onPress={() => cancel(reason)} />)}
                <BigButton label="Keep my trip" style={{ marginTop: 14 }} onPress={() => setPanel(null)} />
              </>
            ) : (
              <>
                <Text style={s.headline}>Safety</Text>
                <ListRow icon="share-social" title="Share trip details" sub="Send the car and destination to someone you trust" onPress={shareTrip} />
                <ListRow icon="call" title={`Call ${EMERGENCY_NUMBER}`} sub="Emergency services" onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBER}`)} />
                <ListRow icon="chatbubble-ellipses" title="Message your driver" onPress={messageDriver} />
                <BigButton label="Close" tone="soft" style={{ marginTop: 14 }} onPress={() => setPanel(null)} />
              </>
            )}
          </RideSheet>
        </View>
      )}
    </View>
  );
}

const makeStyles = (p: RidePalette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: p.paper },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  full: { ...StyleSheet.absoluteFill, backgroundColor: p.paper, paddingHorizontal: 18 },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  where: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: p.card, borderRadius: 14, paddingHorizontal: 16, height: 58, marginBottom: 4 },
  whereText: { flex: 1, color: p.ink, fontSize: 19, fontWeight: '700' },
  nowChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: p.paper, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  nowText: { color: p.ink, fontSize: 12.5, fontWeight: '700' },
  hint: { color: p.muted, fontSize: 12.5, marginTop: 10, textAlign: 'center' },
  sheetTop: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 12 },
  title: { color: p.ink, fontSize: 17, fontWeight: '700' },
  sub: { color: p.muted, fontSize: 13 },
  blurb: { color: p.muted, fontSize: 11.5 },
  headline: { color: p.ink, fontSize: 22, fontWeight: '800', marginBottom: 2 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderColor: 'transparent', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8 },
  optionName: { color: p.ink, fontSize: 16, fontWeight: '700' },
  price: { color: p.ink, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pay: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: p.line, paddingVertical: 10, marginTop: 6 },
  payText: { color: p.ink, fontSize: 14, fontWeight: '600', flex: 1 },
  addressBox: { backgroundColor: p.card, borderRadius: 12, padding: 14, marginBottom: 12 },
  addressText: { color: p.ink, fontSize: 15, fontWeight: '600' },
  track: { height: 5, borderRadius: 3, backgroundColor: p.card, overflow: 'hidden', marginVertical: 14 },
  fill: { height: 5, borderRadius: 3, backgroundColor: p.accent },
  driverRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  plate: { color: p.ink, fontSize: 20, fontWeight: '900', letterSpacing: 0.5 },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: p.card, borderRadius: 12, padding: 12, marginTop: 10 },
  digit: { width: 30, height: 36, lineHeight: 36, textAlign: 'center', borderRadius: 8, overflow: 'hidden', backgroundColor: p.ink, color: p.paper, fontSize: 19, fontWeight: '900' },
  actions: { flexDirection: 'row', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: p.line, paddingTop: 12 },
  fields: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  rail: { width: 14, alignItems: 'center', justifyContent: 'center', gap: 4 },
  railDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: p.ink },
  railLine: { width: 2, height: 36, backgroundColor: p.line },
  railSquare: { width: 9, height: 9, backgroundColor: p.ink },
  input: { backgroundColor: p.card, color: p.ink, borderRadius: 10, borderWidth: 2, borderColor: 'transparent', paddingHorizontal: 14, height: 48, fontSize: 15, marginBottom: 0 },
  recenter: { position: 'absolute', right: 14 },
  otherChip: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: p.ink, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7, marginBottom: 10 },
  otherText: { color: p.paper, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  centerPin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -16, marginTop: -48, alignItems: 'center', width: 32 },
  pinHead: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#111', borderWidth: 2, borderColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  pinDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFF' },
  pinStem: { width: 3, height: 16, backgroundColor: '#111' },
});
