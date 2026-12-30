import React from 'react';
import { View, Text, SectionList, TouchableOpacity, Image, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import TopBar from '../components/TopBar';
import EmptyState from '../components/EmptyState';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useFocusEffect } from '@react-navigation/native';
import { fetchApi } from '../utils/api';
import { formatLastSeen } from '../utils/format';
import { AI_ENABLED } from '../config/featureFlags';
import { FIXED_COMPANION_IDS } from '../config/fixedCompanions';
import ChatPrivacySheet, { HoldAction } from '../components/chat/ChatPrivacySheet';
import { lockNow, syncChatPrivacy, useChatPrivacy } from '../utils/chatLock';

// Pinned chats stay on top; the rest run newest first.
const pinnedFirst = (a: any, b: any) =>
  Number(!!b.pinnedAt) - Number(!!a.pinnedAt) ||
  new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime();

export default function ChatListScreen({ navigation }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { onlineUsers, activityLabels, socket } = useSocket();
  const [sections, setSections] = React.useState<any[]>([]);
  // Only a pull-to-refresh shows the spinner; live updates arrive quietly.
  const [loading, setLoading] = React.useState(false);
  const latestFetch = React.useRef(0);
  // Distinct from `loading` (which also drives the pull-to-refresh spinner,
  // and only renders inside the pull gesture) — this gates a real, visible
  // loading state for the very first mount, before which the list would
  // otherwise just render blank.
  const [initialLoading, setInitialLoading] = React.useState(true);
  const [storyGroups, setStoryGroups] = React.useState<any[]>([]);
  const [communities, setCommunities] = React.useState<any[]>([]);
  const { protectedIds, lockedCount, lockedUnread } = useChatPrivacy();
  // The chat whose hold menu is open (press and hold a row), and whether it
  // is showing the mute lengths.
  const [heldChat, setHeldChat] = React.useState<any | null>(null);
  const [choosingMute, setChoosingMute] = React.useState(false);

  const styles = useThemedStyles(({ COLORS, RADIUS, SPACING, TYPOGRAPHY }) => ({
    storyStrip: {
      paddingHorizontal: SPACING.lg,
      paddingTop: SPACING.md,
      paddingBottom: SPACING.lg,
      gap: SPACING.md,
    },
    storyBubbleWrap: { alignItems: 'center', width: 64 },
    storyRing: {
      width: 60, height: 60, borderRadius: 30,
      justifyContent: 'center', alignItems: 'center', padding: 3,
    },
    storyAvatar: { width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderColor: COLORS.background },
    storyName: { color: COLORS.textMuted, fontSize: 11, marginTop: 4, textAlign: 'center' },
    container: {
      flex: 1,
      backgroundColor: COLORS.background,
    },
    listContent: {
      paddingTop: SPACING.sm,
      paddingBottom: 20,
    },
    sectionHeader: {
      paddingHorizontal: SPACING.lg,
      paddingVertical: SPACING.sm,
      backgroundColor: COLORS.background,
      marginTop: SPACING.lg,
      marginBottom: SPACING.sm,
    },
    sectionHeaderText: {
      ...TYPOGRAPHY.body2,
      color: COLORS.secondary,
      textTransform: 'uppercase',
      fontWeight: 'bold',
    },
    chatItem: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 15,
      marginHorizontal: SPACING.lg,
      marginBottom: SPACING.md,
      backgroundColor: COLORS.surface,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      borderColor: COLORS.border,
    },
    avatarContainer: {
      position: 'relative',
      marginRight: 15,
    },
    avatar: {
      width: 50,
      height: 50,
      borderRadius: 25,
      backgroundColor: COLORS.background,
    },
    groupAvatar: {
      width: 50,
      height: 50,
      borderRadius: 25,
      backgroundColor: COLORS.background,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: COLORS.border,
    },
    // Same outer-gradient/inner-solid-avatar shape as storyRing/storyAvatar
    // above, sized for the 50x50 row avatar instead of the 54x54 strip one.
    chatRowStoryRing: {
      width: 54, height: 54, borderRadius: 27,
      justifyContent: 'center', alignItems: 'center', padding: 2,
    },
    chatRowStoryAvatarInner: {
      width: 50, height: 50, borderRadius: 25,
      borderWidth: 2, borderColor: COLORS.surface,
    },
    statusDot: {
      position: 'absolute',
      bottom: 2,
      right: 2,
      width: 12,
      height: 12,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: COLORS.surface,
    },
    chatInfo: {
      flex: 1,
      justifyContent: 'center',
    },
    chatName: {
      ...TYPOGRAPHY.body1,
      fontWeight: 'bold',
      marginBottom: 4,
    },
    chatType: {
      ...TYPOGRAPHY.body2,
      color: COLORS.textMuted,
      fontSize: 12,
    },
    envelopeContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    unreadBadge: {
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 4,
      backgroundColor: '#FFD700',
      justifyContent: 'center',
      alignItems: 'center',
    },
    unreadBadgeText: {
      color: '#1A1A1A',
      fontSize: 10,
      fontWeight: 'bold',
    },
    fab: {
      position: 'absolute',
      // bottom is set dynamically via insets in JSX (matches AiFloatingOrb's
      // insets.bottom + 76 — without that tab-bar-height offset this sits
      // low enough to render underneath the bottom tab bar, invisible and
      // unclickable even though the component itself is mounted fine)
      bottom: 30,
      right: SPACING.lg,
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: COLORS.primary,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 999,
      elevation: 8,
      shadowColor: COLORS.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.35,
      shadowRadius: 8,
    }
  }));

  const fetchStories = async () => {
    try {
      // Bypasses fetchApi's 5-minute GET cache — the status ring and story
      // strip need to reflect a contact's just-posted/expired/deleted story
      // on this screen's own refetch (useFocusEffect below), not stale data.
      const res = await fetchApi('/stories/feed', { headers: { 'Cache-Control': 'no-cache' } });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setStoryGroups(data);
      }
    } catch {}
  };

  const fetchCommunities = async () => {
    try {
      const res = await fetchApi('/communities/my');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setCommunities(data);
      }
    } catch {}
  };

  useFocusEffect(
    React.useCallback(() => {
      // Back at the list, locked chats are locked again.
      lockNow();
      if (user?.userId) void syncChatPrivacy(user.userId);
      // The saved copy paints instantly; unread counts are then confirmed.
      fetchChats().then(() => fetchChats({ fresh: true }));
      fetchStories();
      fetchCommunities();
    }, [user?.userId])
  );

  React.useEffect(() => {
    if (!socket) return;
    
    const handleNewMessage = () => {
      fetchChats({ fresh: true });
    };
    // Read on another of my devices, or by the person I'm waiting on.
    const handleRead = () => { fetchChats({ fresh: true }); };

    // Says only that something arrived in a locked chat, never which.
    const handleLocked = () => { if (user?.userId) void syncChatPrivacy(user.userId); };

    socket.on('new_message', handleNewMessage);
    socket.on('messages_read', handleRead);
    socket.on('locked_chat_activity', handleLocked);
    return () => {
      socket.off('new_message', handleNewMessage);
      socket.off('messages_read', handleRead);
      socket.off('locked_chat_activity', handleLocked);
    };
  }, [socket, user?.userId]);

  const fetchChats = async ({ fresh = false, pull = false } = {}) => {
    const mine = ++latestFetch.current;
    try {
      if (pull) setLoading(true);
      const [res, publicRes, companionsRes] = await Promise.all([
        fetchApi('/chats', fresh || pull ? { headers: { 'Cache-Control': 'refresh' } } : {}),
        fetchApi('/chats/public'),
        AI_ENABLED ? fetchApi('/ai/companions') : Promise.resolve(null),
      ]);
      // A slower, older answer must not undo a newer one.
      if (res.ok && mine === latestFetch.current) {
        const chats = await res.json();

        // Real, backend-driven global channels (e.g. "Global Lounge") — any
        // authenticated user can read/post, no membership row required.
        const publicChannels = publicRes.ok ? await publicRes.json() : [];

        const groups = chats.filter((c: any) => c.type === 'GROUP').sort(pinnedFirst);

        // Sipho/Thandi/Guranda Assistant — fixed, always-available companions
        // (see fixedCompanions.ts), sorted by their real last-message time
        // (null when never messaged, so a fresh companion doesn't jump above
        // an actual recent conversation).
        const companionsRaw = companionsRes?.ok ? await companionsRes.json() : [];
        const idByBackendId = Object.fromEntries(
          Object.entries(FIXED_COMPANION_IDS).map(([localId, backendId]) => [backendId, localId]),
        );
        const companions = companionsRaw.map((c: any) => ({
          id: idByBackendId[c.id] ?? `ai-${c.id}`,
          name: c.name,
          type: 'AI',
          status: 'online',
          hasNewMessage: false,
          unreadCount: 0,
          lastMessageAt: c.lastMessageAt,
        }));

        const privateContacts = [
          ...companions,
          ...chats.filter((c: any) => c.type === 'DIRECT'),
        ].sort(pinnedFirst);

        const grouped = [
          { title: 'Private Contacts', data: privateContacts },
          { title: 'Public Channels', data: publicChannels },
          { title: 'Custom Groups', data: groups },
        ];

        setSections(grouped.filter(g => g.data.length > 0));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setInitialLoading(false);
    }
  };

  const closeHold = () => { setHeldChat(null); setChoosingMute(false); };

  /** Changes a row straight away, ahead of the server's answer. */
  const patchRow = (id: string, changes: Record<string, unknown>) => {
    latestFetch.current += 1;
    setSections((current) => current.map((section) => ({
      ...section,
      data: section.data.map((chat: any) => (chat.id === id ? { ...chat, ...changes } : chat)),
    })));
  };

  const change = async (path: string, options: RequestInit) => {
    closeHold();
    const res = await fetchApi(path, options).catch(() => null);
    if (!res?.ok) {
      const message = (await res?.json().catch(() => null))?.message;
      Alert.alert("Couldn't do that", message || 'Please try again.');
    }
    fetchChats({ fresh: true });
  };

  const mute = (ms: number | null) =>
    change(`/chats/${heldChat.id}/mute`, { method: 'PATCH', body: JSON.stringify({ mutedUntil: ms ? new Date(Date.now() + ms).toISOString() : null }) });

  /** What holding this chat offers, beyond lock and hide. */
  const holdActions = (): HoldAction[] => {
    const chat = heldChat;
    if (!chat) return [];
    if (choosingMute) {
      const HOURS = 60 * 60 * 1000;
      return [
        { icon: 'time-outline', color: '#3B82F6', title: 'Mute for 8 hours', onPress: () => mute(8 * HOURS) },
        { icon: 'calendar-outline', color: '#3B82F6', title: 'Mute for 1 week', onPress: () => mute(7 * 24 * HOURS) },
        { icon: 'notifications-off-outline', color: '#3B82F6', title: 'Mute always', onPress: () => mute(100 * 365 * 24 * HOURS) },
        { icon: 'arrow-back', color: '#94A3B8', title: 'Back', onPress: () => setChoosingMute(false) },
      ];
    }
    // A chat a partner shared with you isn't yours to manage.
    if (chat.sharedByUserId) return [];
    const actions: HoldAction[] = [{
      icon: 'camera-outline', color: '#DB2777', title: 'Guranda screenshot',
      onPress: () => { closeHold(); navigation.navigate('GurandaShot', { chatId: chat.id, chatName: chat.name }); },
    }];
    if (chat.type === 'Public') return actions;
    const muted = !!chat.mutedUntil && new Date(chat.mutedUntil) > new Date();
    actions.push(
      {
        icon: 'pin-outline', color: '#22C55E', title: chat.pinnedAt ? 'Unpin from top' : 'Pin to top',
        onPress: () => change(`/chats/${chat.id}/pin`, { method: 'PATCH', body: JSON.stringify({ pinned: !chat.pinnedAt }) }),
      },
      {
        icon: muted ? 'notifications-outline' : 'notifications-off-outline', color: '#3B82F6', title: muted ? 'Unmute' : 'Mute',
        onPress: () => (muted ? mute(null) : setChoosingMute(true)),
      },
    );
    if (chat.type === 'DIRECT') {
      actions.push(
        chat.unreadCount
          ? { icon: 'mail-open-outline', color: '#F59E0B', title: 'Mark as read', onPress: () => { patchRow(chat.id, { unreadCount: 0 }); change(`/chats/${chat.id}/read`, { method: 'POST' }); } }
          : { icon: 'mail-unread-outline', color: '#F59E0B', title: 'Mark as unread', onPress: () => { patchRow(chat.id, { unreadCount: 1 }); change(`/chats/${chat.id}/unread`, { method: 'POST' }); } },
      );
      if (chat.targetUserId) {
        actions.push({
          icon: 'person-outline', color: '#8B5CF6', title: 'View profile',
          onPress: () => { closeHold(); navigation.navigate('UserProfile', { userId: chat.targetUserId, username: chat.name, avatarUrl: chat.avatarUrl }); },
        });
      }
    }
    return actions;
  };

  const getStatusColor = (s: string) => {
    switch (s) {
      case 'online': return '#22C55E';
      case 'away': return '#F59E0B';
      case 'busy': return '#F59E0B';
      default: return '#6B7280'; // offline (or unknown) — was wrongly defaulting to green
    }
  };

  const renderItem = ({ item }: { item: any }) => (
    <TouchableOpacity 
      style={styles.chatItem} 
      activeOpacity={0.7}
      onLongPress={['DIRECT', 'GROUP', 'Public'].includes(item.type) ? () => setHeldChat(item) : undefined}
      onPress={() => {
        if (item.type === 'COMMUNITY') {
          navigation.navigate('Community', { communityId: item.id, communityName: item.name });
          return;
        }
        const companionId = AI_ENABLED ? FIXED_COMPANION_IDS[item.id] : undefined;
        if (companionId) {
          navigation.navigate('CompanionChat', { companionId, companionName: item.name });
          return;
        }
        // Opening it reads it: the badge goes now, not after the next fetch.
        if (item.unreadCount) patchRow(item.id, { unreadCount: 0 });
        navigation.navigate('ChatRoom', {
          roomId: item.id,
          roomName: item.name,
          roomType: item.type,
          targetUserId: item.targetUserId,
          avatarUrl: item.avatarUrl,
          // Set only for a chat a relationship partner shared with this
          // user (see ChatShare) — ChatScreen uses this to hide the
          // "share this chat" action from the delegate's own view (only
          // the real owner can share/unshare it).
          sharedByUserId: item.sharedByUserId,
          mutedUntil: item.mutedUntil,
        });
      }}
    >
      <View style={styles.avatarContainer}>
        {item.type === 'Private' || item.type === 'AI' || item.type === 'DIRECT' ? (
          (() => {
            const statusEntry = item.targetUserId ? contactStatusByUserId.get(item.targetUserId) : undefined;
            const avatarUri = item.avatarUrl || `https://api.dicebear.com/7.x/avataaars/png?seed=${item.name}`;
            return (
              <TouchableOpacity
                onPress={() => {
                  if (statusEntry) {
                    navigation.navigate('StoryViewer', { groups: [statusEntry.group], initialGroupIndex: 0 });
                    return;
                  }
                  if (item.targetUserId) {
                    navigation.navigate('UserProfile', {
                      userId: item.targetUserId,
                      username: item.name,
                      avatarUrl: avatarUri,
                    });
                  }
                }}
                disabled={!item.targetUserId}
              >
                {statusEntry ? (
                  <LinearGradient
                    colors={statusEntry.allViewed ? ['#9CA3AF', '#9CA3AF'] : ['#7C3AED', '#DB2777']}
                    style={styles.chatRowStoryRing}
                  >
                    <Image source={{ uri: avatarUri }} style={styles.chatRowStoryAvatarInner} />
                  </LinearGradient>
                ) : (
                  <Image source={{ uri: avatarUri }} style={styles.avatar} />
                )}
              </TouchableOpacity>
            );
          })()
        ) : (
          <View style={styles.groupAvatar}>
            <Ionicons
              name={item.type === 'COMMUNITY' ? 'earth' : item.type === 'Public' ? 'globe' : 'people'}
              size={24}
              color={COLORS.text}
            />
          </View>
        )}
        {item.type !== 'COMMUNITY' && (
          <View style={[styles.statusDot, { backgroundColor: getStatusColor(item.targetUserId ? onlineUsers[item.targetUserId] || 'offline' : item.status) }]} />
        )}
      </View>

      <View style={styles.chatInfo}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Text style={styles.chatName}>{item.name}</Text>
          {!!item.pinnedAt && <Ionicons name="pin" size={13} color={COLORS.primary} />}
          {!!item.mutedUntil && new Date(item.mutedUntil) > new Date() && (
            <Ionicons name="notifications-off-outline" size={13} color={COLORS.textMuted} />
          )}
        </View>
        <Text style={styles.chatType} numberOfLines={1}>
          {item.type === 'COMMUNITY'
            ? `${item.memberCount} members`
            : (() => {
                const presence = item.targetUserId ? onlineUsers[item.targetUserId] : item.status;
                if (presence === 'online') return item.effectiveStatus || 'online';
                if (presence === 'busy' || presence === 'away') {
                  return (item.targetUserId && activityLabels[item.targetUserId]) || 'busy';
                }
                return item.targetUserId ? formatLastSeen(item.lastSeenAt ?? null) : (item.status || item.type);
              })()}
        </Text>
      </View>

      {item.type === 'Private' || item.type === 'AI' || item.type === 'DIRECT' ? (
        <View style={styles.envelopeContainer}>
          <Ionicons
            name={item.hasNewMessage ? 'mail' : 'mail-open-outline'}
            size={20}
            color={item.hasNewMessage ? '#FFD700' : COLORS.textMuted}
          />
          {!!item.unreadCount && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>{item.unreadCount > 99 ? '99+' : item.unreadCount}</Text>
            </View>
          )}
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
      )}
    </TouchableOpacity>
  );

  const renderSectionHeader = ({ section: { title } }: any) => (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionHeaderText}>{title}</Text>
    </View>
  );

  // Only other people's active stories show here — no "add your own story"
  // bubble, so this strip stays purely a signal of who has something live
  // right now, not a permanent create-story prompt.
  const otherStoryGroups = storyGroups.filter(g => g.userId !== user?.userId);

  // CONTACTS-only (Status) stories from friends — PUBLIC stories never
  // render a chat-row ring (that's what the horizontal strip above is for);
  // this is specifically the WhatsApp-style "this contact posted a status"
  // signal. The feed endpoint already only returns CONTACTS stories from
  // friends or the caller, so no client-side friend check is needed here.
  const contactStatusByUserId = new Map(
    otherStoryGroups
      .map((g): [string, { group: any; allViewed: boolean }] | null => {
        const contactsStories = g.stories.filter((s: any) => s.visibility === 'CONTACTS');
        if (contactsStories.length === 0) return null;
        return [g.userId, { group: { ...g, stories: contactsStories }, allViewed: contactsStories.every((s: any) => s.viewedByMe) }];
      })
      .filter((e): e is [string, { group: any; allViewed: boolean }] => e !== null),
  );

  const renderStoryStrip = () => {
    if (otherStoryGroups.length === 0) return null;
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.storyStrip}
      >
        {otherStoryGroups.map(group => (
          <TouchableOpacity
            key={group.userId}
            style={styles.storyBubbleWrap}
            onPress={() => navigation.navigate('StoryViewer', { groups: otherStoryGroups, initialGroupIndex: otherStoryGroups.indexOf(group) })}
          >
            <LinearGradient colors={['#7C3AED', '#DB2777']} style={styles.storyRing}>
              <Image
                source={{ uri: group.user.profile?.avatarUrl || `https://api.dicebear.com/7.x/avataaars/png?seed=${group.user.username}` }}
                style={styles.storyAvatar}
              />
            </LinearGradient>
            <Text style={styles.storyName} numberOfLines={1}>
              {group.user.profile?.displayName || group.user.username}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    );
  };

  const communitySection = communities.length
    ? [{
        title: 'Community',
        data: communities.map((c: any) => ({
          id: c.id,
          name: c.name,
          type: 'COMMUNITY',
          memberCount: c._count?.members ?? 0,
        })),
      }]
    : [];
  // Filtered here too, so a list cached before a chat was locked cannot show it.
  const allSections = [...sections, ...communitySection]
    .map((s) => ({ ...s, data: s.data.filter((c: any) => !protectedIds.includes(c.id)) }))
    .filter((s) => s.data.length > 0);

  const renderLockedRow = () =>
    lockedCount === 0 ? null : (
      <TouchableOpacity
        style={styles.chatItem}
        activeOpacity={0.7}
        onPress={() => navigation.navigate('PrivateChats', { tab: 'LOCKED' })}
        accessibilityLabel="Locked chats"
      >
        <View style={styles.avatarContainer}>
          <View style={styles.groupAvatar}>
            <Ionicons name="lock-closed" size={22} color="#8B5CF6" />
          </View>
        </View>
        <View style={styles.chatInfo}>
          <Text style={styles.chatName}>Locked chats</Text>
          <Text style={styles.chatType}>{lockedUnread ? 'New messages' : `${lockedCount} locked`}</Text>
        </View>
        {lockedUnread ? (
          <View style={styles.unreadBadge}>
            <Text style={styles.unreadBadgeText}>{lockedUnread}</Text>
          </View>
        ) : (
          <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
        )}
      </TouchableOpacity>
    );

  return (
    <SafeAreaView style={styles.container}>
      <TopBar navigation={navigation} />
      {renderStoryStrip()}
      {initialLoading ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <ActivityIndicator color={COLORS.primary} />
        </View>
      ) : (
        <SectionList
          sections={allSections}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          ListHeaderComponent={renderLockedRow()}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 90 }, allSections.length === 0 && { flex: 1 }]}
          stickySectionHeadersEnabled={false}
          refreshing={loading}
          onRefresh={() => { fetchChats({ pull: true }); fetchCommunities(); }}
          ListEmptyComponent={
            <EmptyState
              icon="chatbubbles-outline"
              title="No conversations yet"
              subtitle="Start a chat and it'll show up here."
            />
          }
        />
      )}
      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + 76 }]}
        activeOpacity={0.8}
        onPress={() => navigation.navigate('AddContact')}
      >
        <Ionicons name="add" size={30} color={COLORS.surface} />
      </TouchableOpacity>
      <ChatPrivacySheet
        chat={heldChat && { id: heldChat.id, name: heldChat.name }}
        actions={holdActions()}
        privacy={!choosingMute && (heldChat?.type === 'DIRECT' || heldChat?.type === 'GROUP')}
        onClose={(changed) => {
          closeHold();
          if (changed) { lockNow(); fetchChats({ fresh: true }); }
        }}
      />
    </SafeAreaView>
  );
}
