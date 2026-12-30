import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, FlatList, TextInput, ActivityIndicator, Alert, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { gameSocket } from '../../services/gameSocket';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useAuth } from '../../context/AuthContext';
import { fetchApi } from '../../utils/api';

export default function FriendsListScreen({ route, navigation }: any) {
  const { theme } = useTheme();
  const { COLORS, TYPOGRAPHY } = theme;
  const styles = useThemedStyles(({ COLORS, TYPOGRAPHY, RADIUS, SPACING }) => ({
    root: { flex: 1, backgroundColor: COLORS.background },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md },
    backBtn: { width: 36, height: 36, justifyContent: 'center', alignItems: 'center' },
    addRow: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.lg, marginBottom: SPACING.md },
    addInput: {
      flex: 1, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, color: COLORS.text,
    },
    addBtn: { backgroundColor: COLORS.primary, borderRadius: RADIUS.md, width: 44, alignItems: 'center', justifyContent: 'center' },
    sectionLabel: { ...TYPOGRAPHY.label, paddingHorizontal: SPACING.lg, marginBottom: SPACING.sm },
    pendingRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: SPACING.lg, marginBottom: SPACING.sm,
    },
    acceptBtn: { backgroundColor: COLORS.success, borderRadius: RADIUS.pill, padding: 8 },
    declineBtn: { backgroundColor: COLORS.error, borderRadius: RADIUS.pill, padding: 8 },
    friendRow: {
      flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm,
    },
    friendName: { color: COLORS.text, fontWeight: '600' },
    friendAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.surface },
    friendStatus: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  }));
  const { user } = useAuth();
  const pickForRoomId: string | undefined = route.params?.pickForRoomId;
  const [friends, setFriends] = useState<any[]>([]);
  const [pending, setPending] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [username, setUsername] = useState('');
  const [sending, setSending] = useState(false);
  const [respondingKey, setRespondingKey] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetchApi('/friends').then((r) => (r.ok ? r.json() : [])),
      fetchApi('/friends/pending').then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([f, p]) => {
        setFriends(Array.isArray(f) ? f : []);
        setPending(Array.isArray(p) ? p : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const sendRequest = async () => {
    if (!username.trim()) return;
    setSending(true);
    try {
      const res = await fetchApi('/friends/request', { method: 'POST', body: JSON.stringify({ username: username.trim() }) });
      if (!res.ok) throw new Error((await res.json())?.message || 'Failed to send request');
      setUsername('');
      load();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSending(false);
    }
  };

  const respond = async (id: string, action: 'accept' | 'decline') => {
    setRespondingKey(`${id}:${action}`);
    try {
      const res = await fetchApi(`/friends/${id}/${action}`, { method: 'POST' });
      if (!res.ok) throw new Error((await res.json())?.message || `Couldn't ${action} the request`);
      load();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setRespondingKey(null);
    }
  };

  const invite = (friendUserId: string) => {
    if (!pickForRoomId || !user) return;
    const sock = gameSocket('cards');
    const timeout = setTimeout(() => {
      sock.disconnect();
      Alert.alert('Error', "Couldn't reach the game — check your connection and try again.");
    }, 5000);
    sock.on('connect', () => {
      clearTimeout(timeout);
      sock.emit('invite_friend_to_room', { roomId: pickForRoomId, requesterId: user.userId, friendUserId });
      setTimeout(() => sock.disconnect(), 500);
      Alert.alert('Invite sent');
      navigation.goBack();
    });
    sock.on('connect_error', () => {
      clearTimeout(timeout);
      sock.disconnect();
      Alert.alert('Error', "Couldn't reach the game — check your connection and try again.");
    });
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={TYPOGRAPHY.h2}>{pickForRoomId ? 'Invite a Friend' : 'Friends'}</Text>
        <View style={{ width: 36 }} />
      </View>

      {!pickForRoomId && (
        <View style={styles.addRow}>
          <TextInput
            style={styles.addInput}
            placeholder="Add by username"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="none"
            value={username}
            onChangeText={setUsername}
          />
          <TouchableOpacity style={styles.addBtn} onPress={sendRequest} disabled={sending}>
            {sending ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="person-add" size={18} color="#fff" />}
          </TouchableOpacity>
        </View>
      )}

      {!pickForRoomId && pending.length > 0 && (
        <>
          <Text style={styles.sectionLabel}>Pending Requests</Text>
          {pending.map((p) => (
            <View key={p.id} style={styles.pendingRow}>
              <Text style={styles.friendName}>{p.requester?.profile?.displayName || p.requester?.username}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity style={styles.acceptBtn} onPress={() => respond(p.id, 'accept')} disabled={respondingKey === `${p.id}:accept` || respondingKey === `${p.id}:decline`}>
                  {respondingKey === `${p.id}:accept` ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Ionicons name="checkmark" size={16} color="#fff" />
                  )}
                </TouchableOpacity>
                <TouchableOpacity style={styles.declineBtn} onPress={() => respond(p.id, 'decline')} disabled={respondingKey === `${p.id}:accept` || respondingKey === `${p.id}:decline`}>
                  {respondingKey === `${p.id}:decline` ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Ionicons name="close" size={16} color="#fff" />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </>
      )}

      <Text style={styles.sectionLabel}>Friends</Text>
      <FlatList
        data={friends}
        keyExtractor={(f) => f.friendshipId}
        contentContainerStyle={{ paddingHorizontal: theme.SPACING.lg, paddingBottom: 100 }}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.friendRow}
            onPress={pickForRoomId ? () => invite(item.user.id) : undefined}
            disabled={!pickForRoomId}
          >
            {item.user?.profile?.avatarUrl ? (
              <Image source={{ uri: item.user.profile.avatarUrl }} style={styles.friendAvatar} />
            ) : (
              <Ionicons name="person-circle" size={28} color={COLORS.primary} />
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.friendName}>{item.user?.profile?.displayName || item.user?.username}</Text>
              {!!item.effectiveStatus && (
                <Text style={styles.friendStatus} numberOfLines={1}>{item.effectiveStatus}</Text>
              )}
            </View>
            {pickForRoomId && <Ionicons name="send" size={16} color={COLORS.textMuted} />}
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', padding: theme.SPACING.xl }}>
            {loading ? <ActivityIndicator color={COLORS.primary} /> : <Text style={{ color: COLORS.textMuted }}>No friends yet — add one above.</Text>}
          </View>
        }
      />
    </SafeAreaView>
  );
}
