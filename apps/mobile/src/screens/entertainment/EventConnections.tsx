// What you can do with an event besides buy a ticket: tell a chat, make a
// poster, ride there, be reminded, and reach whoever is hosting it.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { fetchApi } from '../../utils/api';
import { sendEventToChat } from '../../utils/sendToChat';
import ChatPickerSheet, { PickedChat } from '../../components/ChatPickerSheet';
import { toast } from '../../components/Toast';
import { searchPlaces } from '../hub/ride/mapbox';
import { openRide } from '../hub/ride/rideLinks';

type Busy = 'send' | 'ride' | 'remind' | 'message' | null;

export default function EventConnections({ event, navigation }: { event: any; navigation: any }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { user } = useAuth();
  const { socket } = useSocket();
  const [busy, setBusy] = useState<Busy>(null);
  const [picking, setPicking] = useState(false);
  const [reminded, setReminded] = useState(false);
  const [myRole, setMyRole] = useState<string | null>(null);

  useEffect(() => {
    fetchApi('/entertainment/events/mine', { headers: { 'Cache-Control': 'no-cache' } })
      .then((r) => r.json())
      .then((mine) => setMyRole(Array.isArray(mine) ? (mine.find((e) => e.id === event.id)?.myRole ?? null) : null))
      .catch(() => {});
  }, [event.id]);

  const manages = myRole === 'ORGANIZER' || myRole === 'CO_MANAGER';
  const host = event.organizer;

  const attempt = async (kind: Busy, failed: string, run: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    try {
      await run();
    } catch (e) {
      Alert.alert(failed, e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const send = (chat: PickedChat) =>
    attempt('send', "Couldn't send", async () => {
      if (!user?.userId) return;
      await sendEventToChat(socket, user.userId, chat.id, event.id);
      toast.success(`Sent to ${chat.name}`);
    });

  const poster = () =>
    navigation.navigate('PosterCreator', {
      eventId: event.id,
      eventTitle: event.title,
      eventCategory: event.category,
      eventVenue: event.venue,
      eventCity: event.city,
      eventStartsAt: event.startsAt,
    });

  const ride = () =>
    attempt('ride', "Couldn't open Ride", async () => {
      const [found] = await searchPlaces(`${event.venue}, ${event.city}`);
      if (!found) toast.show('Set your destination', `We couldn't place ${event.venue} on the map.`);
      openRide(navigation, {
        intent: 'self',
        dropoff: found ? { lat: found.lat, lng: found.lng, address: `${event.venue}, ${event.city}` } : undefined,
      });
    });

  const remind = () =>
    attempt('remind', "Couldn't set a reminder", async () => {
      const res = await fetchApi(`/entertainment/events/${event.id}/remind`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Please try again.');
      setReminded(true);
      const at = new Date(data.fireAt).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
      toast.success(data.already ? 'You already have this reminder' : 'Reminder set', `We'll nudge you ${at}.`);
    });

  const message = () =>
    attempt('message', "Couldn't open the chat", async () => {
      const res = await fetchApi('/chats/direct', { method: 'POST', body: JSON.stringify({ targetUserId: host.id }) });
      const chat = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(chat.message || 'Please try again.');
      navigation.navigate('Chat', {
        screen: 'ChatRoom',
        params: { roomId: chat.id, roomName: host.username, roomType: 'DIRECT', targetUserId: host.id },
      });
    });

  const action = (key: Busy | 'poster', icon: keyof typeof Ionicons.glyphMap, label: string, color: string, onPress: () => void) => (
    <Pressable
      key={label}
      onPress={onPress}
      disabled={!!busy}
      accessibilityRole="button"
      style={({ pressed }) => [s.tile, { backgroundColor: COLORS.surface, borderColor: COLORS.border, opacity: pressed ? 0.7 : 1 }]}
    >
      {busy === key ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={icon} size={22} color={color} />}
      <Text style={[s.tileText, { color: COLORS.text }]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={s.wrap}>
      <View style={s.row}>
        {action('send', 'send', 'Send', '#3B82F6', () => setPicking(true))}
        {action('poster', 'color-wand', 'Poster', '#F97316', poster)}
        {action('ride', 'car', 'Ride there', '#16A34A', ride)}
        {action('remind', reminded ? 'notifications' : 'notifications-outline', reminded ? 'Reminding' : 'Remind me', '#A855F7', remind)}
      </View>

      {(manages || (host && host.id !== user?.userId)) && (
        <View style={[s.host, { borderColor: COLORS.border }]}>
          <Ionicons name="person-circle-outline" size={30} color={COLORS.textMuted} />
          <Text numberOfLines={1} style={[s.hostText, { color: COLORS.text }]}>
            {myRole === 'ORGANIZER' ? "You're hosting this event" : manages ? 'You help run this event' : `Hosted by ${host.username}`}
          </Text>
          <Pressable
            onPress={manages ? () => navigation.navigate('ManageEvent', { eventId: event.id }) : message}
            disabled={!!busy}
            accessibilityRole="button"
            style={[s.hostBtn, { backgroundColor: COLORS.surfaceElevated }]}
          >
            <Text style={[s.hostBtnText, { color: COLORS.text }]}>{manages ? 'Manage' : 'Message'}</Text>
          </Pressable>
        </View>
      )}

      <ChatPickerSheet
        visible={picking}
        title="Send this event to"
        onClose={() => setPicking(false)}
        onPick={(chat) => { setPicking(false); send(chat); }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: 14, gap: 10 },
  row: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: 14, borderWidth: 1 },
  tileText: { fontSize: 11.5, fontWeight: '700' },
  host: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 10 },
  hostText: { flex: 1, fontSize: 13.5, fontWeight: '600' },
  hostBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  hostBtnText: { fontSize: 12.5, fontWeight: '800' },
});
