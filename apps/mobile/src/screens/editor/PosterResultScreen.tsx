// A finished picture (a poster or a Guranda screenshot), and everywhere it can
// go: a chat, the event it's for, your status or a post, your profile picture,
// your gallery, or out of the app.
import React, { useEffect, useState } from 'react';
import { Platform, View, Text, TouchableOpacity, StyleSheet, Image, Alert, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import type * as MediaLibraryType from 'expo-media-library/legacy';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { fetchApi, uploadImage } from '../../utils/api';
import { sendEventToChat, sendToChat } from '../../utils/sendToChat';
import ChatPickerSheet, { PickedChat } from '../../components/ChatPickerSheet';
import { toast } from '../../components/Toast';
import ProfilePictureSheet from '../../components/ProfilePictureSheet';
import { returnWithResult } from '../../navigation/returnWithResult';

// expo-media-library has no web implementation, and its newer API no longer
// has a plain "save this file" call.
const MediaLibrary: typeof MediaLibraryType | null =
  Platform.OS !== 'web' ? require('expo-media-library/legacy') : null;

const download = (uri: string, name: string) => {
  const a = document.createElement('a');
  a.href = uri;
  a.download = name;
  a.click();
};

type Busy = 'chat' | 'event' | 'save' | null;

export default function PosterResultScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { user } = useAuth();
  const { socket } = useSocket();
  const { imageUri, sendToChatId, sendToName, eventId, kind } = route.params ?? {};
  const screenshot = kind === 'screenshot';
  const noun = screenshot ? 'screenshot' : 'poster';
  const fileName = screenshot ? 'guranda-screenshot.png' : 'poster.png';
  const [asProfile, setAsProfile] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [picking, setPicking] = useState(false);
  const [sentTo, setSentTo] = useState<string[]>([]);
  const [canSetEventPoster, setCanSetEventPoster] = useState(false);
  const [eventPosterSet, setEventPosterSet] = useState(false);
  // One upload, however many places it goes.
  const uploaded = React.useRef<Promise<string> | null>(null);
  const hosted = () => (uploaded.current ??= uploadImage(imageUri).catch((e) => { uploaded.current = null; throw e; }));

  useEffect(() => {
    if (!eventId) return;
    fetchApi('/entertainment/events/mine', { headers: { 'Cache-Control': 'no-cache' } })
      .then((r) => r.json())
      .then((mine) => setCanSetEventPoster(Array.isArray(mine) && mine.some((e) => e.id === eventId && e.myRole !== 'SCANNER')))
      .catch(() => {});
  }, [eventId]);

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
    attempt('chat', "Couldn't send", async () => {
      if (!user?.userId) return;
      await sendToChat(socket, user.userId, chat.id, { mediaUrl: await hosted() });
      // With the event attached, whoever sees the poster can book from the chat.
      if (eventId) await sendEventToChat(socket, user.userId, chat.id, eventId);
      setSentTo((s) => [...s, chat.id]);
      toast.success(`Sent to ${chat.name}`);
      if (chat.id === sendToChatId) returnWithResult(navigation, 'ChatRoom', {});
    });

  const useForEvent = () =>
    attempt('event', "Couldn't update the event", async () => {
      const res = await fetchApi(`/entertainment/events/${eventId}`, {
        method: 'PUT',
        body: JSON.stringify({ posterUrl: await hosted() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Please try again.');
      setEventPosterSet(true);
      toast.success('Event poster updated');
    });

  const save = () =>
    attempt('save', "Couldn't save", async () => {
      if (Platform.OS === 'web') return download(imageUri, fileName);
      if (!MediaLibrary) return;
      const { status } = await MediaLibrary.requestPermissionsAsync(true);
      if (status !== 'granted') throw new Error(`Allow photo library access to save your ${noun}.`);
      await MediaLibrary.saveToLibraryAsync(imageUri);
      toast.success('Saved to your photos');
    });

  const share = async () => {
    try {
      if (Platform.OS !== 'web') {
        await Sharing.shareAsync(imageUri, { mimeType: 'image/png', dialogTitle: `Share your ${noun}` });
        return;
      }
      const file = new File([await (await fetch(imageUri)).blob()], fileName, { type: 'image/png' });
      const browser = navigator as any;
      if (browser.canShare?.({ files: [file] })) await browser.share({ files: [file] });
      else download(imageUri, fileName);
    } catch (e) {
      // Closing the share sheet is not a failure.
      if (e instanceof Error && e.name !== 'AbortError') Alert.alert("Couldn't share", e.message);
    }
  };

  const sentBack = !!sendToChatId && sentTo.includes(sendToChatId);

  const button = (label: string, icon: keyof typeof Ionicons.glyphMap, onPress: () => void, primary = false, working = false, done = false) => (
    <TouchableOpacity
      key={label}
      onPress={onPress}
      disabled={!!busy || done}
      accessibilityRole="button"
      style={[styles.actionBtn, { backgroundColor: primary ? COLORS.primary : COLORS.surfaceElevated, opacity: done ? 0.55 : 1 }]}
    >
      {working ? (
        <ActivityIndicator size="small" color={primary ? '#fff' : COLORS.text} />
      ) : (
        <Ionicons name={done ? 'checkmark' : icon} size={18} color={primary ? '#fff' : COLORS.text} />
      )}
      <Text numberOfLines={1} style={[styles.actionText, { color: primary ? '#fff' : COLORS.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn} accessibilityLabel={screenshot ? 'Back' : 'Keep editing'}>
          <Ionicons name="chevron-back" size={26} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: COLORS.text }]}>{screenshot ? 'Guranda screenshot' : 'Your Poster'}</Text>
        <TouchableOpacity onPress={() => navigation.popToTop()} style={styles.iconBtn} accessibilityLabel="Close">
          <Ionicons name="close" size={26} color={COLORS.text} />
        </TouchableOpacity>
      </View>

      <View style={styles.previewWrap}>
        {imageUri ? <Image source={{ uri: imageUri }} style={styles.preview} resizeMode="contain" /> : null}
      </View>

      <View style={styles.actions}>
        {sendToChatId
          ? button(`Send to ${sendToName || 'chat'}`, 'send', () => send({ id: sendToChatId, name: sendToName || 'the chat' }), true, busy === 'chat', sentBack)
          : button('Send in a chat', 'send', () => setPicking(true), true, busy === 'chat')}
        {canSetEventPoster &&
          button(eventPosterSet ? 'On your event' : "Use as the event's poster", 'ticket-outline', useForEvent, false, busy === 'event', eventPosterSet)}
        <View style={styles.row}>
          {button(screenshot ? 'Status' : 'Story', 'add-circle-outline', () => navigation.navigate('CreateStory', { prefilledImageUri: imageUri }))}
          {button('Post', 'image-outline', () => navigation.navigate('CreatePost', { prefilledImageUri: imageUri }))}
        </View>
        {button('Profile picture', 'person-circle-outline', () => setAsProfile(true))}
        <View style={styles.row}>
          {button('Save', 'download-outline', save, false, busy === 'save')}
          {button('Share', 'share-outline', share)}
        </View>
      </View>

      <ChatPickerSheet
        visible={picking}
        title={eventId ? 'Send poster and event to' : `Send ${noun} to`}
        onClose={() => setPicking(false)}
        onPick={(chat) => { setPicking(false); send(chat); }}
      />
      <ProfilePictureSheet imageUri={asProfile ? imageUri : null} onClose={() => setAsProfile(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  iconBtn: { padding: 8 },
  title: { fontSize: 17, fontWeight: '700' },
  previewWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  preview: { width: '100%', height: '100%', borderRadius: 16 },
  actions: { padding: 20, gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  actionBtn: { flexGrow: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 13, paddingHorizontal: 12, borderRadius: 14 },
  actionText: { fontWeight: '700', fontSize: 14 },
});
