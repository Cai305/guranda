import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, FlatList, ActivityIndicator, ScrollView, Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { navigate } from '../../navigation/navigationRef';
import { fetchApi } from '../../utils/api';
import { Companion, useCompanionThreads } from './useCompanionThreads';
import AiMessage from './AiMessage';
import { useAiConversation, AiBubble } from '../../context/AiConversationContext';
import ChatComposer from '../chat/ChatComposer';
import VoiceBar from './VoiceBar';
import { useVoiceConversation } from './useVoiceConversation';

const avatarFor = (name: string) => `https://api.dicebear.com/7.x/avataaars/png?seed=${encodeURIComponent(name)}`;

interface Props {
  onClose: () => void;
  /** Stretch to fill its container instead of the small popover's fixed 460px cap — used when hosted in the full-height tray sheet. */
  fill?: boolean;
  /** Talking instead of typing: same conversation, spoken both ways. */
  voice?: boolean;
  onVoiceChange?: (voice: boolean) => void;
}

export default function AiChatDropdown({ onClose, fill, voice = false, onVoiceChange }: Props) {
  const {
    agentName, agentExists, bubbles, thinking, pending,
    sendMessage, resolveAction,
  } = useAiConversation();
  const [input, setInput] = useState('');
  const [companions, setCompanions] = useState<Companion[]>([]);
  const listRef = useRef<FlatList>(null);

  const { theme } = useTheme();
  const { COLORS, SPACING } = theme;

  // One entry point, several personas (vision §3 / architecture Phase 4.1): the fixed
  // companions (Sipho/Thandi/Guranda AI) open right here, the same way the user's own
  // agent does. Opening them from the chat list still gives a normal chat screen.
  const [active, setActive] = useState<Companion | null>(null);
  const { threads, busy, load, send: sendToCompanion } = useCompanionThreads();
  useEffect(() => {
    let cancelled = false;
    fetchApi('/ai/companions').then(async (res) => {
      if (!res.ok || cancelled) return;
      const raw: Companion[] = await res.json();
      if (!cancelled) setCompanions(raw);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const openCompanion = (companion: Companion) => {
    setActive(companion);
    load(companion);
  };

  const name = active?.name ?? agentName;
  const working = active ? busy === active.id : thinking;
  const shown = active ? threads[active.id] ?? [] : bubbles;

  const styles = useThemedStyles(({ COLORS, RADIUS, SPACING, TYPOGRAPHY, SHADOW }) => ({
    // Note: `maxHeight` is intentionally only set here, not overridden in
    // panelFill below — RN's style-array merge skips keys whose override
    // value is `undefined` rather than clearing them, so a `maxHeight:
    // undefined` in panelFill would silently leave this 460 cap in place
    // and starve the flex:1 layout the tray depends on to reach its full height.
    panel: {
      width: '100%',
      maxHeight: 460,
      backgroundColor: COLORS.surfaceElevated,
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: COLORS.glassBorder,
      overflow: 'hidden',
      ...SHADOW.glow,
    },
    panelFill: {
      flex: 1,
      // Actually overrides panel's 460 cap (unlike `undefined`, which RN's
      // style-array merge would silently ignore) — effectively uncapped so
      // flex:1 can size this to the tray's real height instead.
      maxHeight: 2000,
      // Transparent so the BlurView the tray wraps this in shows through —
      // the frosted-glass look comes from that blur layer, not a flat fill.
      backgroundColor: 'transparent',
      borderRadius: 0,
      borderWidth: 0,
      shadowOpacity: 0,
      elevation: 0,
    },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
      borderBottomWidth: 1, borderBottomColor: COLORS.glassBorder,
    },
    // flex:1 + minHeight:0 lets this shrink to whatever space the panel's
    // other (fixed-height) children leave within the 460px cap, then scroll
    // internally for anything beyond that — without minHeight:0, a flex child
    // refuses to shrink below its content's natural size and the panel's
    // overflow:hidden just clips it instead of letting it scroll.
    list: { flex: 1, minHeight: 0 },
    headerCenter: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    avatarOrb: {
      width: 26, height: 26, borderRadius: 13,
      backgroundColor: COLORS.primary,
      justifyContent: 'center', alignItems: 'center',
    },
    headerName: { color: COLORS.text, fontWeight: '800', fontSize: 13 },
    // flexGrow 0: a ScrollView grows by default, which stretched the chips into tall columns
    personaRow: {
      flexGrow: 0, flexShrink: 0,
      borderBottomWidth: 1, borderBottomColor: COLORS.glassBorder,
    },
    personaRowContent: { alignItems: 'center', gap: 6, paddingHorizontal: SPACING.md, paddingVertical: 8 },
    personaChip: {
      flexDirection: 'row', alignItems: 'center', gap: 5,
      paddingHorizontal: 10, paddingVertical: 5,
      borderRadius: RADIUS.pill,
      backgroundColor: COLORS.glass,
      borderWidth: 1, borderColor: COLORS.glassBorder,
    },
    personaChipActive: {
      backgroundColor: COLORS.primary + '26',
      borderColor: COLORS.primary,
    },
    personaAvatar: { width: 18, height: 18, borderRadius: 9 },
    personaChipText: { color: COLORS.textMuted, fontSize: 11.5, fontWeight: '700' },
    personaChipTextActive: { color: COLORS.text },
    headerStatus: { color: COLORS.success, fontSize: 10 },
    iconBtn: {
      width: 30, height: 30, borderRadius: RADIUS.pill,
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      justifyContent: 'center', alignItems: 'center',
    },
    thinkingRow: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: SPACING.md, paddingBottom: 6 },
    thinkingText: { color: COLORS.textMuted, fontSize: 11 },
    approvalCard: {
      marginHorizontal: SPACING.md, marginBottom: 8,
      backgroundColor: 'rgba(245,158,11,0.1)',
      borderWidth: 1, borderColor: 'rgba(245,158,11,0.5)',
      borderRadius: RADIUS.md, padding: 10,
    },
    approvalHeader: { flexDirection: 'row', gap: 6, alignItems: 'center' },
    approvalTitle: { color: '#F59E0B', fontWeight: '800', fontSize: 12 },
    approvalSummary: { color: COLORS.text, fontSize: 12.5, marginTop: 6, lineHeight: 17 },
    approvalButtons: { flexDirection: 'row', gap: 8, marginTop: 10 },
    approvalBtn: { flex: 1, paddingVertical: 9, borderRadius: RADIUS.pill, alignItems: 'center' },
    declineBtn: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.glassBorder },
    declineText: { color: COLORS.textMuted, fontWeight: '700', fontSize: 12.5 },
    approveBtn: { backgroundColor: COLORS.success },
    approveText: { color: '#04291B', fontWeight: '800', fontSize: 12.5 },
    setupCard: { padding: SPACING.lg, alignItems: 'center', gap: 8 },
    setupTitle: { ...TYPOGRAPHY.h4, textAlign: 'center' },
    setupBody: { ...TYPOGRAPHY.body2, textAlign: 'center', fontSize: 12.5 },
    setupBtn: {
      marginTop: 6, backgroundColor: COLORS.primary,
      paddingHorizontal: 20, paddingVertical: 10, borderRadius: RADIUS.pill,
    },
    setupBtnText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  }));

  // Bootstrap/history/welcome are all handled once, centrally, by
  // AiConversationProvider (mounted at the app root) — this component just
  // renders whatever the shared session currently holds.
  useEffect(() => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
  }, [shown.length]);

  const send = () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    prompt(text);
  };

  // typed messages and card buttons go to whoever is open
  const prompt = (text: string) => (active ? sendToCompanion(active.id, text) : sendMessage(text));

  const talking = voice && !(agentExists === false && !active);
  const spoken = useVoiceConversation({
    enabled: talking,
    threadKey: active?.id ?? 'agent',
    messages: shown,
    working,
    // Approvals belong to the user's own assistant.
    pending: active ? null : pending,
    send: prompt,
    resolve: resolveAction,
  });

  const goToSetup = () => {
    onClose();
    navigate('AiSetup');
  };

  // Following a link from a card closes the tray, or it would stay on top of the screen it opened.
  const trayNavigation = {
    navigate: (name: string, params?: object) => { onClose(); navigate(name, params); },
  };

  const renderBubble = ({ item }: { item: AiBubble }) => (
    <AiMessage bubble={item} navigation={trayNavigation} onPrompt={prompt} />
  );

  return (
    <View style={[styles.panel, fill && styles.panelFill]}>
      <View style={styles.header}>
        <View style={styles.headerCenter}>
          {active ? (
            <Image source={{ uri: avatarFor(active.name) }} style={styles.avatarOrb} />
          ) : (
            <View style={styles.avatarOrb}>
              <Ionicons name="sparkles" size={14} color="#FFF" />
            </View>
          )}
          <View>
            <Text style={styles.headerName}>{name}</Text>
            <Text style={styles.headerStatus}>{working ? 'thinking…' : talking ? 'voice' : 'online'}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {!talking && onVoiceChange && (
            <TouchableOpacity style={styles.iconBtn} onPress={() => onVoiceChange(true)} accessibilityLabel="Talk instead">
              <Ionicons name="mic-outline" size={17} color={COLORS.text} />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.iconBtn} onPress={goToSetup} accessibilityLabel="AI settings">
            <Ionicons name="settings-outline" size={16} color={COLORS.text} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={onClose} accessibilityLabel="Close">
            <Ionicons name="close" size={18} color={COLORS.text} />
          </TouchableOpacity>
        </View>
      </View>

      {!!companions.length && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.personaRow} contentContainerStyle={styles.personaRowContent}>
          {[null, ...companions].map((c) => {
            const on = (c?.id ?? null) === (active?.id ?? null);
            return (
              <TouchableOpacity
                key={c?.id ?? 'agent'}
                style={[styles.personaChip, on && styles.personaChipActive]}
                activeOpacity={0.8}
                onPress={() => (c ? openCompanion(c) : setActive(null))}
                accessibilityState={{ selected: on }}
              >
                {c ? (
                  <Image source={{ uri: avatarFor(c.name) }} style={styles.personaAvatar} />
                ) : (
                  <Ionicons name="sparkles" size={13} color={on ? COLORS.primary : COLORS.textMuted} />
                )}
                <Text style={[styles.personaChipText, on && styles.personaChipTextActive]}>{c?.name ?? agentName}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {agentExists === false && !active ? (
        <View style={styles.setupCard}>
          <Ionicons name="sparkles-outline" size={28} color={COLORS.primary} />
          <Text style={styles.setupTitle}>Set up your AI companion</Text>
          <Text style={styles.setupBody}>Give it a name and personality to start chatting or issuing voice commands.</Text>
          <TouchableOpacity style={styles.setupBtn} onPress={goToSetup}>
            <Text style={styles.setupBtnText}>Get started</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <FlatList
            ref={listRef}
            data={shown}
            keyExtractor={b => String(b.id)}
            renderItem={renderBubble}
            style={styles.list}
            contentContainerStyle={{ padding: SPACING.md, gap: 10 }}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => {
              // Widget card rows can settle their height a tick after this first
              // fires (nested horizontal ScrollView measurement), so scrollToEnd
              // once more shortly after to actually reach the new bottom.
              listRef.current?.scrollToEnd({ animated: true });
              setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 150);
            }}
          />

          {working && !talking && (
            <View style={styles.thinkingRow}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={styles.thinkingText}>{name} is thinking…</Text>
            </View>
          )}

          {pending && !active && (
            <View style={styles.approvalCard}>
              <View style={styles.approvalHeader}>
                <Ionicons name="shield-checkmark" size={16} color="#F59E0B" />
                <Text style={styles.approvalTitle}>Approval needed</Text>
              </View>
              <Text style={styles.approvalSummary}>{pending.summary}</Text>
              <View style={styles.approvalButtons}>
                <TouchableOpacity style={[styles.approvalBtn, styles.declineBtn]} onPress={() => resolveAction(false)}>
                  <Text style={styles.declineText}>Decline</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.approvalBtn, styles.approveBtn]} onPress={() => resolveAction(true)}>
                  <Text style={styles.approveText}>Approve</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {talking ? (
            <VoiceBar
              name={name}
              phase={spoken.phase}
              note={spoken.note}
              transcript={spoken.transcript}
              onMic={spoken.tapMic}
              onType={() => onVoiceChange?.(false)}
            />
          ) : (
            <ChatComposer
              value={input}
              onChangeText={setInput}
              onSend={send}
              placeholder={`Message ${name}…`}
              sending={working}
            />
          )}
        </>
      )}
    </View>
  );
}
