import React, { useCallback, useRef, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput, Modal, Switch, Share, Linking, Platform, Alert, ActivityIndicator, Image,
  KeyboardAvoidingView,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { ScreenShell, BigButton, Centered } from '../platform/kit';
import BusinessCardFace from '../../components/card/BusinessCardFace';
import { encodeProfileCard } from '../../components/cards/ProfileMiniCard';
import { captureView } from '../editor/captureView';
import { toast } from '../../components/Toast';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { fetchApi } from '../../utils/api';
import {
  BusinessCard, CARD_THEMES, CardDetails, CardLink, CardTheme, MyBusinessCard, getCard, getMyCard, saveMyCard,
} from '../../data/businessCardApi';

const MAX_LINKS = 5;

/** My own card (to edit and share), or someone else's when a username is passed. */
export default function BusinessCardScreen({ navigation, route }: any) {
  const { user } = useAuth();
  const username: string | undefined = route?.params?.username;
  const mine = !username || username.toLowerCase() === user?.username?.toLowerCase();
  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main'));
  return mine
    ? <MyCard navigation={navigation} onBack={back} />
    : <TheirCard navigation={navigation} onBack={back} username={username!} />;
}

function Loading({ error, onBack, onRetry }: { error: string; onBack: () => void; onRetry: () => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  return (
    <ScreenShell title="Business card" onBack={onBack}>
      <Centered>
        {error ? (
          <View style={{ alignItems: 'center', gap: 14 }}>
            <Ionicons name="card-outline" size={44} color={COLORS.textMuted} />
            <Text style={{ color: COLORS.textMuted, textAlign: 'center', fontSize: 14 }}>{error}</Text>
            <BigButton label="Try again" ghost onPress={onRetry} />
          </View>
        ) : <ActivityIndicator color={COLORS.primary} />}
      </Centered>
    </ScreenShell>
  );
}

function LinkRows({ links }: { links: CardLink[] }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  return (
    <>
      {links.map((link) => (
        <TouchableOpacity
          key={link.url}
          onPress={() => Linking.openURL(link.url).catch(() => toast.error("Couldn't open that link"))}
          accessibilityRole="link"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder }}
        >
          <Ionicons name="link-outline" size={18} color={COLORS.primary} />
          <Text style={{ flex: 1, color: COLORS.text, fontSize: 14, fontWeight: '700' }} numberOfLines={1}>{link.label}</Text>
          <Ionicons name="open-outline" size={16} color={COLORS.textMuted} />
        </TouchableOpacity>
      ))}
    </>
  );
}

function Action({ icon, label, onPress, busy }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; busy?: boolean }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={busy}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ flexBasis: '30%', flexGrow: 1, alignItems: 'center', gap: 7, paddingVertical: 14, borderRadius: 16, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder }}
    >
      {busy ? <ActivityIndicator size="small" color={COLORS.primary} /> : <Ionicons name={icon} size={21} color={COLORS.primary} />}
      <Text style={{ color: COLORS.text, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </TouchableOpacity>
  );
}

function TheirCard({ navigation, onBack, username }: { navigation: any; onBack: () => void; username: string }) {
  const [card, setCard] = useState<BusinessCard | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    getCard(username).then(setCard).catch((e) => setError(e?.message || 'This card is not available.'));
  }, [username]);
  useFocusEffect(load);

  if (!card) return <Loading error={error} onBack={onBack} onRetry={load} />;

  const open = (url: string) => Linking.openURL(url).catch(() => toast.error("Couldn't open that"));

  return (
    <ScreenShell title="Business card" onBack={onBack}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40, width: '100%', maxWidth: 440, alignSelf: 'center' }}>
        <BusinessCardFace card={card} />
        <BigButton label="Save contact" icon="person-add-outline" onPress={() => open(`${card.url}/contact.vcf`)} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {!!card.phone && <Action icon="call-outline" label="Call" onPress={() => open(`tel:${card.phone!.replace(/[^+0-9]/g, '')}`)} />}
          {!!card.email && <Action icon="mail-outline" label="Email" onPress={() => open(`mailto:${card.email}`)} />}
          {!!card.website && <Action icon="globe-outline" label="Website" onPress={() => open(card.website!)} />}
          <Action icon="person-circle-outline" label="Profile" onPress={() => navigation.navigate('UserProfile', { username: card.username, avatarUrl: card.avatarUrl, userId: (card as any).userId })} />
        </View>
        <LinkRows links={card.links} />
      </ScrollView>
    </ScreenShell>
  );
}

function MyCard({ navigation, onBack }: { navigation: any; onBack: () => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { user } = useAuth();
  const { socket } = useSocket();
  const [card, setCard] = useState<MyBusinessCard | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [chats, setChats] = useState<any[] | null>(null);
  const [chatsOpen, setChatsOpen] = useState(false);
  const [busy, setBusy] = useState<'picture' | 'public' | null>(null);
  const shot = useRef<any>(null);
  const content = useRef<View>(null);

  const load = useCallback(() => {
    setError('');
    getMyCard().then(setCard).catch((e) => setError(e?.message || "Couldn't load your card."));
  }, []);
  useFocusEffect(load);

  if (!card) return <Loading error={error} onBack={onBack} onRetry={load} />;

  const setPublic = async (isPublic: boolean) => {
    setBusy('public');
    try {
      const saved = await saveMyCard({ ...card, isPublic });
      setCard(saved);
      return saved;
    } catch (e: any) {
      Alert.alert('Could not change that', e?.message || '');
      return null;
    } finally {
      setBusy(null);
    }
  };

  // A link or QR code only works while the card is public, so ask first.
  const whenPublic = (then: () => void) => {
    if (card.isPublic) return then();
    Alert.alert(
      'Make your card public?',
      'Anyone you give the link to can see your name, photo, bio and the details on your card.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Make public', onPress: () => { setPublic(true).then((saved) => { if (saved) then(); }); } },
      ],
    );
  };

  const copyLink = async () => {
    await Clipboard.setStringAsync(card.url);
    toast.success('Card link copied');
  };

  const shareLink = async () => {
    const message = `${card.displayName}'s card: ${card.url}`;
    try {
      await Share.share(Platform.OS === 'ios' ? { url: card.url, message: `${card.displayName}'s card` } : { message, title: message, url: card.url });
    } catch (e: any) {
      // Desktop browsers often have no share sheet.
      if (e?.name !== 'AbortError') await copyLink();
    }
  };

  const sharePicture = async () => {
    setBusy('picture');
    try {
      const uri = await captureView(shot, content);
      if (!uri) throw new Error('empty');
      const fileName = `${card.username}-card.png`;
      if (Platform.OS === 'web') {
        const blob = await (await fetch(uri)).blob();
        const file = new File([blob], fileName, { type: 'image/png' });
        const nav = navigator as any;
        if (nav.canShare?.({ files: [file] })) {
          try {
            await nav.share({ files: [file], title: fileName });
            return;
          } catch (e: any) {
            if (e?.name === 'AbortError') return;
          }
        }
        const link = document.createElement('a');
        link.href = uri;
        link.download = fileName;
        link.click();
        toast.success('Card picture downloaded');
      } else {
        await Sharing.shareAsync(uri.startsWith('/') ? `file://${uri}` : uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Share your card' });
      }
    } catch {
      Alert.alert("Couldn't make the picture", 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const openChats = async () => {
    setChatsOpen(true);
    setChats(null);
    try {
      const res = await fetchApi('/chats');
      const data = res.ok ? await res.json() : [];
      setChats(Array.isArray(data) ? data.filter((c: any) => c.type === 'DIRECT' || c.type === 'GROUP') : []);
    } catch {
      setChats([]);
    }
  };

  const sendTo = (chat: any) => {
    setChatsOpen(false);
    if (!socket?.connected || !user?.userId) return Alert.alert('Not connected', 'Try again in a moment.');
    socket.emit('send_message', {
      chatId: chat.id,
      senderId: user.userId,
      content: encodeProfileCard({ userId: user.userId, username: card.username, displayName: card.displayName, avatarUrl: card.avatarUrl, card: true }),
    });
    toast.success(`Card sent to ${chat.name || 'chat'}`);
  };

  return (
    <ScreenShell
      title="My card"
      onBack={onBack}
      right={(
        <TouchableOpacity onPress={() => setEditing(true)} accessibilityLabel="Edit card" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.primary, borderRadius: 999, paddingHorizontal: 14, height: 38 }}>
          <Ionicons name="create-outline" size={17} color="#fff" />
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Edit</Text>
        </TouchableOpacity>
      )}
    >
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40, width: '100%', maxWidth: 440, alignSelf: 'center' }}>
        <ViewShot ref={shot} options={{ format: 'png', quality: 1, result: 'tmpfile' }}>
          <View ref={content} collapsable={false}>
            <BusinessCardFace card={card} />
          </View>
        </ViewShot>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder }}>
          <Ionicons name={card.isPublic ? 'earth' : 'lock-closed'} size={20} color={card.isPublic ? '#34D399' : COLORS.textMuted} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: '800' }}>{card.isPublic ? 'Public' : 'Private'}</Text>
            <Text style={{ color: COLORS.textMuted, fontSize: 12, marginTop: 2 }}>
              {card.isPublic
                ? `Anyone with the link can see it · opened ${card.views} time${card.views === 1 ? '' : 's'}`
                : 'Only you can see it. The link and QR code are off.'}
            </Text>
          </View>
          <Switch value={card.isPublic} disabled={busy === 'public'} onValueChange={(v) => { setPublic(v); }} accessibilityLabel="Make my card public" />
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Action icon="share-social-outline" label="Share link" onPress={() => whenPublic(shareLink)} />
          <Action icon="image-outline" label="Share picture" busy={busy === 'picture'} onPress={() => whenPublic(sharePicture)} />
          <Action icon="qr-code-outline" label="QR code" onPress={() => whenPublic(() => setQrOpen(true))} />
          <Action icon="copy-outline" label="Copy link" onPress={() => whenPublic(copyLink)} />
          <Action icon="chatbubble-outline" label="Send in chat" onPress={() => whenPublic(openChats)} />
          <Action icon="eye-outline" label="Preview" onPress={() => whenPublic(() => { Linking.openURL(card.url).catch(() => toast.error("Couldn't open it")); })} />
        </View>

        <LinkRows links={card.links} />
      </ScrollView>

      {editing && <Editor card={card} onClose={() => setEditing(false)} onSaved={(saved) => { setCard(saved); setEditing(false); toast.success('Card saved'); }} />}

      <Modal visible={qrOpen} transparent animationType="fade" onRequestClose={() => setQrOpen(false)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setQrOpen(false)} accessibilityLabel="Close QR code" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 24, padding: 24, alignItems: 'center', gap: 14, maxWidth: 340, width: '100%' }}>
            <Text style={{ color: '#111', fontSize: 19, fontWeight: '900', textAlign: 'center' }}>{card.displayName}</Text>
            <QRCode value={card.url} size={230} color="#000000" backgroundColor="#FFFFFF" />
            <Text style={{ color: '#555', fontSize: 13, textAlign: 'center' }}>Point a phone camera here to open my card.</Text>
          </View>
          <Text style={{ color: '#fff', opacity: 0.7, marginTop: 18, fontSize: 13 }}>Tap anywhere to close</Text>
        </TouchableOpacity>
      </Modal>

      <Modal visible={chatsOpen} transparent animationType="slide" onRequestClose={() => setChatsOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setChatsOpen(false)} accessibilityLabel="Close" />
          <View style={{ maxHeight: '65%', backgroundColor: COLORS.surfaceElevated, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 30 }}>
            <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: '800', padding: 18 }}>Send to…</Text>
            {!chats ? <ActivityIndicator color={COLORS.primary} style={{ margin: 24 }} /> : !chats.length ? (
              <View style={{ paddingHorizontal: 18, gap: 12 }}>
                <Text style={{ color: COLORS.textMuted }}>You have no chats yet.</Text>
                <BigButton label="Find people" onPress={() => { setChatsOpen(false); navigation.navigate('Main', { screen: 'Chat', params: { screen: 'AddContact' } }); }} />
              </View>
            ) : (
              <ScrollView>
                {chats.map((chat) => (
                  <TouchableOpacity key={chat.id} onPress={() => sendTo(chat)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 10 }}>
                    <Image source={{ uri: chat.avatarUrl || `https://api.dicebear.com/7.x/avataaars/png?seed=${chat.name || chat.id}` }} style={{ width: 40, height: 40, borderRadius: 20 }} />
                    <Text style={{ flex: 1, color: COLORS.text, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{chat.name || 'Chat'}</Text>
                    <Ionicons name="send" size={17} color={COLORS.primary} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
}

type Draft = Record<'headline' | 'company' | 'phone' | 'email' | 'website' | 'location', string> & { links: CardLink[]; theme: CardTheme };

const FIELDS: { key: keyof Omit<Draft, 'links' | 'theme'>; label: string; hint: string; max: number; keyboard?: 'phone-pad' | 'email-address' | 'url' }[] = [
  { key: 'headline', label: 'Title', hint: 'e.g. Photographer', max: 60 },
  { key: 'company', label: 'Company', hint: 'Where you work, or your business', max: 60 },
  { key: 'phone', label: 'Phone', hint: '+27 82 000 0000', max: 30, keyboard: 'phone-pad' },
  { key: 'email', label: 'Email', hint: 'you@example.com', max: 120, keyboard: 'email-address' },
  { key: 'website', label: 'Website', hint: 'example.com', max: 200, keyboard: 'url' },
  { key: 'location', label: 'Location', hint: 'e.g. Johannesburg', max: 60 },
];

function Editor({ card, onClose, onSaved }: { card: MyBusinessCard; onClose: () => void; onSaved: (card: MyBusinessCard) => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<Draft>(() => ({
    headline: card.headline ?? '',
    company: card.company ?? '',
    phone: card.phone ?? '',
    email: card.email ?? '',
    website: card.website ?? '',
    location: card.location ?? '',
    links: card.links,
    theme: card.theme,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (patch: Partial<Draft>) => { setDraft((d) => ({ ...d, ...patch })); setError(''); };
  const setLink = (i: number, patch: Partial<CardLink>) => set({ links: draft.links.map((l, n) => (n === i ? { ...l, ...patch } : l)) });

  const save = async () => {
    setSaving(true);
    try {
      const details: CardDetails = draft;
      onSaved(await saveMyCard({ ...details, isPublic: card.isPublic }));
    } catch (e: any) {
      setError(e?.message || "Couldn't save your card.");
      setSaving(false);
    }
  };

  const input = { color: COLORS.text, fontSize: 15, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11 } as const;
  const label = { color: COLORS.textMuted, fontSize: 12, fontWeight: '700', marginBottom: 6 } as const;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: COLORS.background, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
          <TouchableOpacity onPress={onClose} accessibilityLabel="Close without saving" hitSlop={8}>
            <Ionicons name="close" size={24} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={{ flex: 1, color: COLORS.text, fontSize: 18, fontWeight: '800' }}>Edit card</Text>
          <TouchableOpacity onPress={save} disabled={saving} style={{ backgroundColor: COLORS.primary, borderRadius: 999, paddingHorizontal: 18, height: 38, alignItems: 'center', justifyContent: 'center', minWidth: 76 }}>
            {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>Save</Text>}
          </TouchableOpacity>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 + insets.bottom, width: '100%', maxWidth: 440, alignSelf: 'center' }}>
          {!!error && <Text style={{ color: '#f87171', fontSize: 14 }}>{error}</Text>}
          <Text style={{ color: COLORS.textMuted, fontSize: 13, lineHeight: 19 }}>
            Your name, photo and bio come from your profile. Anything you type here is shown to whoever has your card link, so leave blank what you don't want to share.
          </Text>

          <View>
            <Text style={label}>Colour</Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {(Object.keys(CARD_THEMES) as CardTheme[]).map((key) => (
                <TouchableOpacity
                  key={key}
                  onPress={() => set({ theme: key })}
                  accessibilityLabel={CARD_THEMES[key].name}
                  accessibilityState={{ selected: draft.theme === key }}
                  style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: CARD_THEMES[key].to, borderWidth: draft.theme === key ? 3 : 1, borderColor: draft.theme === key ? COLORS.text : COLORS.border }}
                />
              ))}
            </View>
          </View>

          {FIELDS.map((f) => (
            <View key={f.key}>
              <Text style={label}>{f.label}</Text>
              <TextInput
                value={draft[f.key]}
                onChangeText={(v) => set({ [f.key]: v })}
                placeholder={f.hint}
                placeholderTextColor={COLORS.textMuted}
                maxLength={f.max}
                keyboardType={f.keyboard ?? 'default'}
                autoCapitalize={f.keyboard ? 'none' : 'sentences'}
                accessibilityLabel={f.label}
                style={input}
              />
            </View>
          ))}

          <Text style={[label, { marginBottom: -6 }]}>Links</Text>
          {draft.links.map((link, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TextInput value={link.label} onChangeText={(v) => setLink(i, { label: v })} placeholder="Name" placeholderTextColor={COLORS.textMuted} maxLength={30} style={[input, { width: 100 }]} />
              <TextInput value={link.url} onChangeText={(v) => setLink(i, { url: v })} placeholder="instagram.com/you" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" keyboardType="url" maxLength={200} style={[input, { flex: 1, minWidth: 0 }]} />
              <TouchableOpacity onPress={() => set({ links: draft.links.filter((_, n) => n !== i) })} accessibilityLabel="Remove link" hitSlop={8}>
                <Ionicons name="trash-outline" size={19} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
          ))}
          {draft.links.length < MAX_LINKS && <BigButton label="Add a link" ghost icon="add" onPress={() => set({ links: [...draft.links, { label: '', url: '' }] })} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
