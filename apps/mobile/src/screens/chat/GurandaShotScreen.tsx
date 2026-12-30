// Guranda screenshot: a clean picture of part of a chat, made to be shared.
// You choose the messages and whether names show, then it goes to a chat,
// your status, a post, your profile picture, your gallery or out of the app.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Image, Switch, ActivityIndicator, Alert, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import ViewShot from 'react-native-view-shot';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { fetchApi } from '../../utils/api';
import { protectedHeaders } from '../../utils/chatLock';
import { cardText, parseCard } from '../../utils/messagePreview';
import { VEMOJI_CATALOG, parseVemojiMessage } from '@mxit2/types';
import { captureView } from '../editor/captureView';
import { useHardwareBack } from '../../navigation/useHardwareBack';

interface ShotMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string | null;
  content: string;
  mediaUrl?: string | null;
  isAiGenerated?: boolean;
  createdAt: string;
}

const BACKGROUNDS: [string, string][] = [
  ['#4C1D95', '#DB2777'],
  ['#0F172A', '#1E293B'],
  ['#0369A1', '#10B981'],
  ['#F97316', '#F43F5E'],
];
const COUNTS = [5, 10, 20];
const MOST = 40;

const time = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const isPicture = (url: string) => !/\.(m4a|mp3|wav|aac|3gp|ogg|caf|mp4|mov|webm|m3u8)(\?|$)/i.test(url);

function body(m: ShotMessage, hideNames: boolean): string {
  const vemoji = parseVemojiMessage(m.content);
  if (vemoji) return VEMOJI_CATALOG.find((v) => v.type === vemoji)?.fallbackEmoji ?? '🔥';
  const card = parseCard(m.content);
  if (card) {
    if (hideNames && (card.__contactCard || card.__profileCard)) return card.__contactCard ? '👤 Contact' : '👤 Profile';
    return cardText(card);
  }
  if (m.mediaUrl && !isPicture(m.mediaUrl)) {
    const kind = /\.(mp4|mov|webm|m3u8)(\?|$)/i.test(m.mediaUrl) ? '🎬 Video' : '🎤 Voice message';
    return m.content ? `${kind}\n${m.content}` : kind;
  }
  return m.content;
}

export default function GurandaShotScreen({ navigation, route }: any) {
  const { chatId, chatName = 'Chat', messageId, locked } = route.params ?? {};
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width - 32, 380);

  const [messages, setMessages] = useState<ShotMessage[] | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  useHardwareBack(picking, () => setPicking(false));
  const [hideNames, setHideNames] = useState(false);
  const [background, setBackground] = useState(0);
  const [making, setMaking] = useState(false);
  const shot = useRef<any>(null);
  const content = useRef<View>(null);

  useEffect(() => {
    fetchApi(`/chats/${chatId}/screenshot`, {
      headers: { 'Cache-Control': 'no-cache', ...(locked ? protectedHeaders() : {}) },
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok || !Array.isArray(data)) throw new Error(data?.message || 'Could not open this chat.');
        setMessages(data);
        // Opened from one message: start with it. Otherwise the latest few.
        const from = messageId && data.some((m: ShotMessage) => m.id === messageId);
        setPicked(new Set(from ? [messageId] : data.slice(-8).map((m: ShotMessage) => m.id)));
      })
      .catch((e) => setError(e.message));
  }, [chatId]);

  const shown = useMemo(() => (messages ?? []).filter((m) => picked.has(m.id)), [messages, picked]);

  // "Person 1", "Person 2"… in the order they appear, when names are hidden.
  const aliases = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of shown) {
      if (m.senderId !== user?.userId && !map.has(m.senderId)) map.set(m.senderId, `Person ${map.size + 1}`);
    }
    return map;
  }, [shown, user?.userId]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < MOST) next.add(id);
      else Alert.alert('That is plenty', `A screenshot holds up to ${MOST} messages.`);
      return next;
    });

  const make = async () => {
    if (!shown.length || making) return;
    setMaking(true);
    try {
      const imageUri = await captureView(shot, content);
      if (!imageUri) throw new Error('Please try again.');
      navigation.navigate('PosterResult', { imageUri, kind: 'screenshot' });
    } catch (e: any) {
      Alert.alert("Couldn't take the screenshot", e?.message || 'Please try again.');
    } finally {
      setMaking(false);
    }
  };

  const chip = (label: string, onPress: () => void, on = false) => (
    <TouchableOpacity
      key={label}
      onPress={onPress}
      accessibilityRole="button"
      style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: on ? COLORS.primary : COLORS.border, backgroundColor: on ? COLORS.primary : COLORS.surface }}
    >
      <Text style={{ color: on ? '#FFF' : COLORS.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </TouchableOpacity>
  );

  const bubble = (m: ShotMessage, index: number) => {
    const mine = !m.isAiGenerated && m.senderId === user?.userId;
    const name = m.isAiGenerated ? 'Guranda AI' : mine ? 'Me' : hideNames ? aliases.get(m.senderId)! : m.senderName;
    const firstOfRun = index === 0 || shown[index - 1].senderId !== m.senderId || !!shown[index - 1].isAiGenerated !== !!m.isAiGenerated;
    const text = body(m, hideNames);
    const picture = m.mediaUrl && isPicture(m.mediaUrl) && !parseCard(m.content) ? m.mediaUrl : null;
    return (
      <View key={m.id} style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', gap: 6, marginTop: firstOfRun ? 10 : 3 }}>
        {!mine && (
          <View style={{ width: 24 }}>
            {firstOfRun &&
              (!hideNames && m.senderAvatarUrl && !m.isAiGenerated ? (
                <Image source={{ uri: m.senderAvatarUrl }} style={{ width: 24, height: 24, borderRadius: 12 }} />
              ) : (
                <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={m.isAiGenerated ? 'sparkles' : 'person'} size={13} color="#475569" />
                </View>
              ))}
          </View>
        )}
        <View style={{ maxWidth: '78%', backgroundColor: mine ? '#7C3AED' : '#F1F5F9', borderRadius: 14, paddingHorizontal: 11, paddingVertical: 7 }}>
          {!mine && firstOfRun && <Text style={{ color: '#7C3AED', fontSize: 11, fontWeight: '700', marginBottom: 2 }}>{name}</Text>}
          {!!picture && <Image source={{ uri: picture }} style={{ width: 180, height: 180, borderRadius: 8, marginBottom: text ? 5 : 0 }} resizeMode="cover" />}
          {!!text && <Text style={{ color: mine ? '#FFF' : '#0F172A', fontSize: 14, lineHeight: 19 }}>{text}</Text>}
          <Text style={{ color: mine ? 'rgba(255,255,255,0.75)' : '#64748B', fontSize: 9, alignSelf: 'flex-end', marginTop: 2 }}>{time(m.createdAt)}</Text>
        </View>
      </View>
    );
  };

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, gap: 8 }}>
      <TouchableOpacity onPress={() => (picking ? setPicking(false) : navigation.goBack())} accessibilityLabel="Back" style={{ padding: 4 }}>
        <Ionicons name="chevron-back" size={26} color={COLORS.text} />
      </TouchableOpacity>
      <Text style={{ flex: 1, color: COLORS.text, fontSize: 17, fontWeight: '700' }} numberOfLines={1}>
        {picking ? `${picked.size} selected` : 'Guranda screenshot'}
      </Text>
      {picking ? (
        chip('Done', () => setPicking(false), true)
      ) : (
        <TouchableOpacity onPress={make} disabled={!shown.length || making} accessibilityRole="button" accessibilityLabel="Take screenshot" style={{ opacity: shown.length ? 1 : 0.4, backgroundColor: COLORS.primary, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, minWidth: 64, alignItems: 'center' }}>
          {making ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={{ color: '#FFF', fontWeight: '700' }}>Take</Text>}
        </TouchableOpacity>
      )}
    </View>
  );

  if (error || !messages) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }}>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          {error ? <Text style={{ color: COLORS.textMuted, textAlign: 'center' }}>{error}</Text> : <ActivityIndicator color={COLORS.primary} />}
        </View>
      </SafeAreaView>
    );
  }

  if (picking) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }}>
        {header}
        <ScrollView contentContainerStyle={{ padding: 12, gap: 6 }}>
          {messages.map((m) => (
            <TouchableOpacity key={m.id} onPress={() => toggle(m.id)} accessibilityRole="checkbox" accessibilityState={{ checked: picked.has(m.id) }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: COLORS.surface }}>
              <Ionicons name={picked.has(m.id) ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={picked.has(m.id) ? COLORS.primary : COLORS.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: COLORS.textMuted, fontSize: 11 }}>{m.senderId === user?.userId && !m.isAiGenerated ? 'Me' : m.isAiGenerated ? 'Guranda AI' : m.senderName} · {time(m.createdAt)}</Text>
                <Text style={{ color: COLORS.text, fontSize: 13 }} numberOfLines={2}>{body(m, false) || '📷 Photo'}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }} edges={['top', 'bottom']}>
      {header}
      <ScrollView contentContainerStyle={{ padding: 16, alignItems: 'center', gap: 14 }}>
        <ViewShot ref={shot} options={{ format: 'png', quality: 1, result: 'tmpfile' }}>
          <View ref={content} collapsable={false} style={{ width: cardWidth }}>
            <LinearGradient colors={BACKGROUNDS[background]} style={{ padding: 14 }}>
              <View style={{ backgroundColor: '#FFFFFF', borderRadius: 18, padding: 12 }}>
                <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 15, textAlign: 'center' }} numberOfLines={1}>
                  {hideNames ? 'Chat' : chatName}
                </Text>
                {shown.length ? shown.map(bubble) : (
                  <Text style={{ color: '#64748B', textAlign: 'center', paddingVertical: 30 }}>Pick the messages to include.</Text>
                )}
              </View>
              <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 12, textAlign: 'center', marginTop: 10 }}>
                Guranda screenshot{shown.length ? ` · ${new Date(shown[shown.length - 1].createdAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
              </Text>
            </LinearGradient>
          </View>
        </ViewShot>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
          {COUNTS.map((n) => chip(`Last ${n}`, () => setPicked(new Set(messages.slice(-n).map((m) => m.id)))))}
          {chip('Pick messages', () => setPicking(true))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ color: COLORS.text, fontSize: 14 }}>Hide names and photos</Text>
          <Switch value={hideNames} onValueChange={setHideNames} trackColor={{ true: COLORS.primary, false: COLORS.border }} />
        </View>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {BACKGROUNDS.map((colors, i) => (
            <TouchableOpacity key={colors[0]} onPress={() => setBackground(i)} accessibilityLabel={`Background ${i + 1}`} style={{ padding: 3, borderRadius: 20, borderWidth: 2, borderColor: i === background ? COLORS.primary : 'transparent' }}>
              <LinearGradient colors={colors} style={{ width: 28, height: 28, borderRadius: 14 }} />
            </TouchableOpacity>
          ))}
        </View>
        <Text style={{ color: COLORS.textMuted, fontSize: 11, textAlign: 'center' }}>
          Disappearing messages are never included.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
