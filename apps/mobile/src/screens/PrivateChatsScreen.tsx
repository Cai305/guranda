import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, Image, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import EmptyState from '../components/EmptyState';
import ChatPinGate from '../components/chat/ChatPinGate';
import { ChatPrivacyMode, fetchProtectedChats, lockNow, unprotectChat, useChatPrivacy } from '../utils/chatLock';
import { notify } from '../utils/notify';
import { useHardwareBack } from '../navigation/useHardwareBack';

// Locked and hidden chats, behind the chat PIN. Leaving the screen locks again.
export default function PrivateChatsScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { unlock } = useChatPrivacy();
  const [tab, setTab] = useState<ChatPrivacyMode>(route.params?.tab === 'HIDDEN' ? 'HIDDEN' : 'LOCKED');
  const [chats, setChats] = useState<{ locked: any[]; hidden: any[] } | null>(null);
  const [changingPin, setChangingPin] = useState(false);
  useHardwareBack(changingPin, () => setChangingPin(false));

  const styles = useThemedStyles(({ COLORS, SPACING, RADIUS, TYPOGRAPHY }) => ({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: SPACING.md },
    title: { ...TYPOGRAPHY.h3, color: COLORS.text, flex: 1 },
    tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: SPACING.md, paddingBottom: SPACING.sm },
    tab: { flex: 1, paddingVertical: 10, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center' },
    tabOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
    tabText: { color: COLORS.text, fontWeight: '600' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginHorizontal: SPACING.md, marginBottom: SPACING.sm, backgroundColor: COLORS.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border },
    avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: COLORS.background },
    group: { width: 46, height: 46, borderRadius: 23, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: COLORS.border },
    name: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
    detail: { color: COLORS.textMuted, fontSize: 12, marginTop: 3 },
    action: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border },
    actionText: { color: COLORS.text, fontSize: 12, fontWeight: '600' },
  }));

  useEffect(() => navigation.addListener('beforeRemove', () => lockNow()), [navigation]);

  const load = useCallback(async () => {
    try {
      setChats(await fetchProtectedChats());
    } catch {
      lockNow();
    }
  }, []);

  useFocusEffect(useCallback(() => { if (unlock) void load(); }, [unlock, load]));
  // Nothing is kept on screen once locked.
  useEffect(() => { if (!unlock) setChats(null); }, [unlock]);

  const release = async (chat: any) => {
    try {
      await unprotectChat(chat.id);
      await load();
    } catch (e: any) {
      notify('Could not move that chat', e.message);
    }
  };

  const list = tab === 'LOCKED' ? chats?.locked ?? [] : chats?.hidden ?? [];

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => (changingPin ? setChangingPin(false) : navigation.goBack())} hitSlop={10} accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={24} color={COLORS.text} />
      </TouchableOpacity>
      <Text style={styles.title}>{changingPin ? 'Change PIN' : 'Locked & hidden'}</Text>
      {!!unlock && !changingPin && (
        <TouchableOpacity onPress={() => setChangingPin(true)} hitSlop={10} accessibilityLabel="Change PIN">
          <Ionicons name="key-outline" size={22} color={COLORS.text} />
        </TouchableOpacity>
      )}
    </View>
  );

  if (changingPin) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <ChatPinGate change reason="Your new PIN opens locked and hidden chats." onDone={() => setChangingPin(false)} />
      </SafeAreaView>
    );
  }

  if (!unlock) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <ChatPinGate reason="To see your locked and hidden chats." onDone={() => {}} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {header}
      <View style={styles.tabs}>
        {(['LOCKED', 'HIDDEN'] as const).map((t) => (
          <TouchableOpacity key={t} style={[styles.tab, tab === t && styles.tabOn]} onPress={() => setTab(t)}>
            <Text style={[styles.tabText, tab === t && { color: '#FFF' }]}>
              {t === 'LOCKED' ? 'Locked' : 'Hidden'} ({(t === 'LOCKED' ? chats?.locked : chats?.hidden)?.length ?? 0})
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {!chats ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 30 }} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(c) => c.id}
          contentContainerStyle={list.length === 0 ? { flex: 1 } : { paddingBottom: 100 }}
          ListEmptyComponent={
            <EmptyState
              icon={tab === 'LOCKED' ? 'lock-closed-outline' : 'eye-off-outline'}
              title={tab === 'LOCKED' ? 'No locked chats' : 'No hidden chats'}
              subtitle={`Press and hold a chat to ${tab === 'LOCKED' ? 'lock' : 'hide'} it.`}
            />
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.row}
              accessibilityLabel={`Open ${item.name}`}
              onPress={() =>
                navigation.navigate('ChatRoom', {
                  roomId: item.id,
                  roomName: item.name,
                  roomType: item.type,
                  targetUserId: item.targetUserId,
                  avatarUrl: item.avatarUrl,
                  sharedByUserId: item.sharedByUserId,
                  mutedUntil: item.mutedUntil,
                })
              }
            >
              {item.type === 'DIRECT' ? (
                <Image source={{ uri: item.avatarUrl || `https://api.dicebear.com/7.x/avataaars/png?seed=${item.name}` }} style={styles.avatar} />
              ) : (
                <View style={styles.group}><Ionicons name="people" size={22} color={COLORS.text} /></View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                <Text style={[styles.detail, !!item.unreadCount && { color: COLORS.secondary }]}>
                  {item.unreadCount ? `${item.unreadCount} unread` : 'No new messages'}
                </Text>
              </View>
              <TouchableOpacity style={styles.action} onPress={() => release(item)} accessibilityLabel={`${tab === 'LOCKED' ? 'Unlock' : 'Unhide'} ${item.name}`}>
                <Text style={styles.actionText}>{tab === 'LOCKED' ? 'Unlock' : 'Unhide'}</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
}
