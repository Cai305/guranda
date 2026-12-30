import React, { useEffect, useState } from 'react';
import { View, Text, Modal, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { ChatPrivacyMode, protectChat, unprotectChat, useChatPrivacy } from '../../utils/chatLock';
import ChatPinGate from './ChatPinGate';

export interface HoldAction {
  icon: any;
  color: string;
  title: string;
  onPress: () => void;
}

interface Props {
  /** The chat that was held; null keeps the sheet closed. */
  chat: { id: string; name: string } | null;
  /** `changed` is true when the chat's lock or hide setting was altered. */
  onClose: (changed: boolean) => void;
  /** Everything else the hold menu offers, above lock and hide. */
  actions?: HoldAction[];
  /** Public channels can't be locked or hidden. */
  privacy?: boolean;
}

export default function ChatPrivacySheet({ chat, onClose, actions = [], privacy = true }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { hasPin, protectedIds } = useChatPrivacy();
  const [needsPinFor, setNeedsPinFor] = useState<ChatPrivacyMode | null>(null);
  const [hiddenDone, setHiddenDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isProtected = !!chat && protectedIds.includes(chat.id);

  useEffect(() => {
    setNeedsPinFor(null);
    setHiddenDone(false);
    setError('');
    setBusy(false);
  }, [chat?.id]);

  const styles = useThemedStyles(({ COLORS, SPACING, RADIUS, TYPOGRAPHY }) => ({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: COLORS.background, borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg, padding: SPACING.lg, paddingBottom: 32, gap: 6, maxHeight: '90%' },
    title: { ...TYPOGRAPHY.h3, color: COLORS.text, marginBottom: 6 },
    option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
    action: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8 },
    icon: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    optionTitle: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
    optionDetail: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
    body: { color: COLORS.text, fontSize: 14, lineHeight: 21 },
    error: { color: COLORS.error, fontSize: 13 },
    done: { marginTop: 14, backgroundColor: COLORS.primary, borderRadius: RADIUS.md, padding: 14, alignItems: 'center' },
    doneText: { color: '#FFF', fontWeight: '700' },
  }));

  const run = async (work: () => Promise<void>, after: () => void) => {
    setBusy(true);
    setError('');
    try {
      await work();
      after();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const apply = (mode: ChatPrivacyMode) =>
    run(() => protectChat(chat!.id, mode), () => (mode === 'HIDDEN' ? setHiddenDone(true) : onClose(true)));

  const choose = (mode: ChatPrivacyMode) => (hasPin ? apply(mode) : setNeedsPinFor(mode));

  const option = (icon: any, color: string, title: string, detail: string, onPress: () => void) => (
    <TouchableOpacity style={styles.option} onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={title}>
      <View style={[styles.icon, { backgroundColor: color + '26' }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionDetail}>{detail}</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <Modal visible={!!chat} transparent animationType="slide" onRequestClose={() => onClose(hiddenDone)}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={{ flex: 1 }} onPress={() => onClose(hiddenDone)} accessibilityLabel="Close" />
        <View style={styles.sheet}>
          {needsPinFor ? (
            <ChatPinGate
              reason="Create a PIN to lock or hide chats."
              onDone={() => { const mode = needsPinFor; setNeedsPinFor(null); void apply(mode); }}
            />
          ) : hiddenDone ? (
            <>
              <Text style={styles.title}>Chat hidden</Text>
              <Text style={styles.body}>
                It is gone from your chats and will not notify you. To see it again, open Profile, then Security &amp; Privacy,
                then Locked &amp; hidden chats.
              </Text>
              <TouchableOpacity style={styles.done} onPress={() => onClose(true)} accessibilityLabel="Got it">
                <Text style={styles.doneText}>Got it</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.title} numberOfLines={1}>{chat?.name}</Text>
              {actions.map((a) => (
                <TouchableOpacity key={a.title} style={styles.action} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.title}>
                  <View style={[styles.icon, { backgroundColor: a.color + '26' }]}>
                    <Ionicons name={a.icon} size={20} color={a.color} />
                  </View>
                  <Text style={styles.optionTitle}>{a.title}</Text>
                </TouchableOpacity>
              ))}
              {privacy && option('lock-closed', '#8B5CF6', 'Lock chat', 'Moves to Locked chats. Notifications show no name or message.', () => choose('LOCKED'))}
              {privacy && option('eye-off', '#F59E0B', 'Hide chat', 'Removed from your chats. No notifications at all.', () => choose('HIDDEN'))}
              {isProtected && option('lock-open', '#10B981', 'Move back to chats', 'Removes the lock or hide from this chat.',
                () => run(() => unprotectChat(chat!.id), () => onClose(true)))}
              {busy && <ActivityIndicator color={COLORS.primary} />}
              {!!error && <Text style={styles.error}>{error}</Text>}
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}
