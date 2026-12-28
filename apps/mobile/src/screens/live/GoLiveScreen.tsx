import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, Alert, Platform, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { LIVE_CATEGORIES, getLiveCategory } from '../../config/liveCategories';
import { goLive, inviteGuest } from '../../data/liveApi';
import { getMyPlatform, MyPlatform } from '../../data/platformApi';
import { WC_TYPES, getWcType, WcType } from '../../config/watercooler';
import { getFriends } from '../../data/liveCategoryApi';
import { getGoLiveSetup } from '../../components/live/goLiveSetupRegistry';
import '../../components/live/GoLiveCategorySetups';

type Friend = { id: string; username: string; profile?: { displayName?: string } | null };

export default function GoLiveScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const { COLORS, GRADIENTS, TYPOGRAPHY, SPACING } = theme;
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState(route?.params?.categoryId || 'social');
  const [conversationTopic, setConversationTopic] = useState('');
  const [scheduled, setScheduled] = useState(false);
  const [scheduleWhen, setScheduleWhen] = useState('');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(true);
  const [invitedGuests, setInvitedGuests] = useState<string[]>([]);
  const [moderatorsOn, setModeratorsOn] = useState(false);
  const [starting, setStarting] = useState(false);
  // Watercooler: what you're going live with, and which platform it belongs to.
  // `platform` is null when you have none (the gate below) and undefined when
  // the check failed, so a flaky connection never locks someone out of going live.
  const [platform, setPlatform] = useState<MyPlatform | null | undefined>(undefined);
  const [platformChecked, setPlatformChecked] = useState(false);
  const [liveType, setLiveType] = useState<WcType | null>((route?.params?.liveType as WcType) || null);

  const styles = useThemedStyles(({ COLORS, TYPOGRAPHY, RADIUS, SPACING }) => ({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: SPACING.lg,
      paddingVertical: SPACING.md,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.pill,
      backgroundColor: COLORS.glass,
      borderWidth: 1,
      borderColor: COLORS.glassBorder,
      justifyContent: 'center',
      alignItems: 'center',
    },
    preview: {
      marginHorizontal: SPACING.lg,
      height: 160,
      borderRadius: RADIUS.lg,
      justifyContent: 'center',
      alignItems: 'center',
      gap: SPACING.sm,
      marginBottom: SPACING.lg,
    },
    previewTitle: {
      color: '#FFF',
      fontSize: 16,
      fontWeight: '700',
      textAlign: 'center',
      paddingHorizontal: SPACING.lg,
    },
    hostSummaryCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.sm,
    },
    hostSummaryText: {
      color: COLORS.text,
      flex: 1,
      fontSize: 13,
      fontWeight: '600',
      lineHeight: 18,
    },
    card: {
      marginHorizontal: SPACING.lg,
      marginBottom: SPACING.md,
      backgroundColor: COLORS.glass,
      borderWidth: 1,
      borderColor: COLORS.glassBorder,
      borderRadius: RADIUS.lg,
      padding: SPACING.lg,
    },
    label: {
      color: COLORS.text,
      fontSize: 14,
      fontWeight: '600',
      marginBottom: SPACING.sm,
    },
    hint: {
      ...TYPOGRAPHY.caption,
      fontSize: 12,
      marginBottom: SPACING.md,
    },
    input: {
      backgroundColor: COLORS.surface,
      color: COLORS.text,
      padding: 12,
      borderRadius: RADIUS.sm,
      borderWidth: 1,
      borderColor: COLORS.border,
    },
    categoryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: SPACING.sm,
    },
    categoryChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: COLORS.surface,
      borderWidth: 1,
      borderColor: COLORS.border,
      borderRadius: RADIUS.pill,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    categoryChipActive: {
      backgroundColor: COLORS.primary,
      borderColor: COLORS.primary,
    },
    categoryChipText: {
      color: COLORS.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    categoryChipTextActive: {
      color: '#FFF',
    },
    rowBetween: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    toggle: {
      width: 44,
      height: 26,
      borderRadius: 13,
      backgroundColor: COLORS.surface,
      borderWidth: 1,
      borderColor: COLORS.border,
      justifyContent: 'center',
      padding: 2,
    },
    toggleOn: {
      backgroundColor: COLORS.primary,
      borderColor: COLORS.primary,
    },
    toggleKnob: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: COLORS.textMuted,
    },
    toggleKnobOn: {
      backgroundColor: '#FFF',
      alignSelf: 'flex-end',
    },
    friendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.md,
      paddingVertical: SPACING.sm,
    },
    friendAvatar: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: COLORS.surface,
      justifyContent: 'center',
      alignItems: 'center',
    },
    friendInitial: {
      color: COLORS.text,
      fontWeight: '700',
    },
    friendName: {
      color: COLORS.text,
      flex: 1,
      fontSize: 14,
    },
    startBtn: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 16,
      borderRadius: RADIUS.md,
    },
    startBtnText: {
      color: '#FFF',
      fontWeight: '700',
      fontSize: 16,
    },
  }));

  useEffect(() => {
    let alive = true;
    getMyPlatform()
      .then((p) => { if (alive) { setPlatform(p); setPlatformChecked(true); } })
      .catch(() => { if (alive) { setPlatform(undefined); setPlatformChecked(true); } });
    return () => { alive = false; };
  }, []);
  // Coming in from "Go live now" on a platform's Today tab with the type chosen.
  useEffect(() => {
    const t = route?.params?.liveType as WcType | undefined;
    if (t && getWcType(t)) { setLiveType(t); setCategoryId(getWcType(t)!.categoryId); }
  }, [route?.params?.liveType]);

  const pickType = (id: WcType) => {
    const def = getWcType(id)!;
    setLiveType(id);
    setCategoryId(def.categoryId);
    setSetupValue(getGoLiveSetup(def.categoryId)?.initialValue);
  };
  const mappedCategoryIds = new Set(WC_TYPES.map((t) => t.categoryId));

  const category = getLiveCategory(categoryId);
  const availableCategories = LIVE_CATEGORIES.filter(c => c.status === 'live');

  // Each category can register its own pre-live setup step (see
  // GoLiveCategorySetups.tsx) — e.g. Shopping builds its showcase,
  // Career posts the job — so the creation flow itself feels
  // different per category, not just a color on the preview banner.
  const categorySetup = getGoLiveSetup(categoryId);
  const [setupValue, setSetupValue] = useState<any>(categorySetup?.initialValue);
  useEffect(() => {
    setSetupValue(getGoLiveSetup(categoryId)?.initialValue);
  }, [categoryId]);

  useEffect(() => {
    // /friends returns [{friendshipId, user: {id, username, profile}}] —
    // flatten to the {id, username, profile} shape this screen renders.
    getFriends()
      .then((rows: any[]) => setFriends(rows.map((r) => r.user)))
      .catch(() => setFriends([]))
      .finally(() => setLoadingFriends(false));
  }, []);

  const toggleGuest = (id: string) => {
    setInvitedGuests(prev => prev.includes(id) ? prev.filter(g => g !== id) : [...prev, id]);
  };

  const startStreaming = async () => {
    if (!title.trim()) {
      Alert.alert('Add a title', 'Give your stream a title before going live.');
      return;
    }
    if (scheduled) {
      Alert.alert('Stream scheduled', `"${title}" is scheduled for ${scheduleWhen || 'later'}. We'll notify your followers.`);
      navigation.goBack();
      return;
    }

    // Real camera streaming only runs on web today (see LiveHostScreen).
    // On native we still open the host studio in its honest preview mode.
    if (Platform.OS !== 'web') {
      navigation.replace('LiveHost', { title: title.trim(), categoryId, moderatorsOn, liveType });
      return;
    }

    setStarting(true);
    try {
      const room = await goLive(title.trim(), categoryId, categoryId === 'conversation' ? conversationTopic.trim() : undefined, {
        liveType: liveType || undefined,
        platformId: platform?.id,
      });
      // Best-effort — a friend who unfriended you between selecting them
      // and going live shouldn't block the stream from starting. Same for
      // the category setup step (e.g. Shopping's showcase, Career's job
      // post) — it's a head start, not a requirement to go live.
      await Promise.allSettled([
        ...invitedGuests.map((guestId) => inviteGuest(room.id, guestId)),
        categorySetup ? categorySetup.apply(room.id, setupValue) : Promise.resolve(),
      ]);
      navigation.replace('LiveHost', {
        roomId: room.id,
        roomName: room.roomName,
        token: room.token,
        wsUrl: room.wsUrl,
        title: room.title,
        categoryId: room.categoryId,
        moderatorsOn,
        liveType: room.liveType ?? liveType,
        platformId: room.platformId ?? platform?.id,
      });
    } catch (e: any) {
      Alert.alert('Could not go live', e.message || 'Please try again.');
    } finally {
      setStarting(false);
    }
  };

  if (!platformChecked) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 120 }} />
      </SafeAreaView>
    );
  }
  // Confirmed no platform: a host needs one before going live.
  if (platform === null) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} accessibilityLabel="Close">
            <Ionicons name="close" size={22} color={COLORS.text} />
          </TouchableOpacity>
          <View style={{ width: 40 }} />
        </View>
        <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 16 }}>
          <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: COLORS.primary + '33', alignItems: 'center', justifyContent: 'center', alignSelf: 'center' }}>
            <Ionicons name="radio" size={40} color={COLORS.primary} />
          </View>
          <Text style={{ color: COLORS.text, fontSize: 26, fontWeight: '900', textAlign: 'center' }}>You need a platform to go live</Text>
          <Text style={{ color: COLORS.textMuted, fontSize: 16, lineHeight: 23, textAlign: 'center' }}>
            A platform is your place on Guranda: a name, a weekly plan, followers who get reminded, and a team to help you.
            It takes about a minute.
          </Text>
          <TouchableOpacity style={{ height: 52, borderRadius: 26, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' }} onPress={() => navigation.replace('PlatformCreate')} accessibilityRole="button">
            <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '800' }}>Create my platform</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.goBack()} style={{ alignItems: 'center', padding: 12 }} accessibilityRole="button">
            <Text style={{ color: COLORS.textMuted, fontSize: 15, fontWeight: '700' }}>Just watch for now</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="close" size={22} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={TYPOGRAPHY.h3}>Go Live</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Thumbnail preview */}
        <LinearGradient colors={category?.gradient || GRADIENTS.live} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.preview}>
          <Ionicons name={category?.icon as any || 'radio'} size={48} color="rgba(255,255,255,0.5)" />
          <Text style={styles.previewTitle} numberOfLines={2}>{title || 'Your stream title'}</Text>
        </LinearGradient>

        <View style={styles.card}>
          <Text style={styles.label}>Stream Title</Text>
          <TextInput
            style={styles.input}
            placeholder="What's happening?"
            placeholderTextColor={COLORS.textMuted}
            value={title}
            onChangeText={setTitle}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>What are you going live with?</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm }}>
            {WC_TYPES.map((t) => {
              const on = liveType === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => pickType(t.id)}
                  activeOpacity={0.85}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  style={{
                    width: '48%', flexGrow: 1, flexDirection: 'column', alignItems: 'flex-start', gap: 8, padding: 12, borderRadius: 16,
                    backgroundColor: on ? t.tint + '26' : COLORS.surface, borderWidth: 2, borderColor: on ? t.tint : COLORS.border,
                  }}
                >
                  <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.tint, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={t.icon as any} size={18} color="#1a1226" />
                  </View>
                  <View>
                    <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: '800' }}>{t.name}</Text>
                    <Text style={{ color: COLORS.textMuted, fontSize: 12, marginTop: 2, lineHeight: 16 }}>{t.blurb}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[styles.label, { marginTop: SPACING.lg }]}>More kinds of live</Text>
          <View style={styles.categoryGrid}>
            {availableCategories.filter((c) => !mappedCategoryIds.has(c.id)).map((c) => (
              <TouchableOpacity
                key={c.id}
                style={[styles.categoryChip, !liveType && categoryId === c.id && styles.categoryChipActive]}
                onPress={() => {
                  setLiveType(null);
                  setCategoryId(c.id);
                  setSetupValue(getGoLiveSetup(c.id)?.initialValue);
                }}
              >
                <Ionicons name={c.icon as any} size={14} color={!liveType && categoryId === c.id ? '#FFF' : COLORS.textMuted} />
                <Text style={[styles.categoryChipText, !liveType && categoryId === c.id && styles.categoryChipTextActive]}>
                  {c.name.replace(' Live', '')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {category && (
          <View style={[styles.card, styles.hostSummaryCard, { borderColor: `${category.gradient[0]}55`, backgroundColor: `${category.gradient[0]}14` }]}>
            <Ionicons name="flash" size={18} color={category.gradient[0]} />
            <Text style={styles.hostSummaryText}>{category.hostSummary}</Text>
          </View>
        )}

        {categorySetup && (
          <View style={styles.card}>
            <Text style={styles.label}>Set up {category?.name}</Text>
            <categorySetup.Panel value={setupValue} onChange={setSetupValue} />
          </View>
        )}

        {categoryId === 'conversation' && (
          <View style={styles.card}>
            <Text style={styles.label}>Topic</Text>
            <Text style={styles.hint}>Banter, Politics, Relationships — whatever you're talking about. You can change this any time once you're live.</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Relationship red flags"
              placeholderTextColor={COLORS.textMuted}
              value={conversationTopic}
              onChangeText={setConversationTopic}
            />
          </View>
        )}

        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.label}>Schedule for later</Text>
            <TouchableOpacity
              style={[styles.toggle, scheduled && styles.toggleOn]}
              onPress={() => setScheduled(s => !s)}
            >
              <View style={[styles.toggleKnob, scheduled && styles.toggleKnobOn]} />
            </TouchableOpacity>
          </View>
          {scheduled && (
            <TextInput
              style={[styles.input, { marginTop: SPACING.md }]}
              placeholder="e.g. Tomorrow, 18:00"
              placeholderTextColor={COLORS.textMuted}
              value={scheduleWhen}
              onChangeText={setScheduleWhen}
            />
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Invite Guests</Text>
          <Text style={styles.hint}>Guests appear on screen once multi-guest streaming is live.</Text>
          {loadingFriends ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginVertical: SPACING.md }} />
          ) : friends.length === 0 ? (
            <Text style={styles.hint}>Add friends to invite them to your stream.</Text>
          ) : (
            friends.map(f => {
              const selected = invitedGuests.includes(f.id);
              const name = f.profile?.displayName || f.username;
              return (
                <TouchableOpacity key={f.id} style={styles.friendRow} onPress={() => toggleGuest(f.id)}>
                  <View style={styles.friendAvatar}>
                    <Text style={styles.friendInitial}>{name[0]?.toUpperCase()}</Text>
                  </View>
                  <Text style={styles.friendName}>{name}</Text>
                  <Ionicons
                    name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                    size={20}
                    color={selected ? COLORS.primary : COLORS.textMuted}
                  />
                </TouchableOpacity>
              );
            })
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.label}>Enable Moderators</Text>
            <TouchableOpacity
              style={[styles.toggle, moderatorsOn && styles.toggleOn]}
              onPress={() => setModeratorsOn(m => !m)}
            >
              <View style={[styles.toggleKnob, moderatorsOn && styles.toggleKnobOn]} />
            </TouchableOpacity>
          </View>
          <Text style={styles.hint}>Lets you assign moderators once live, who can mute, kick, and ban viewers from the stream.</Text>
        </View>

        <TouchableOpacity activeOpacity={0.85} onPress={startStreaming} disabled={starting} style={{ marginHorizontal: SPACING.lg }}>
          <LinearGradient colors={GRADIENTS.live} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.startBtn, starting && { opacity: 0.7 }]}>
            {starting ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <>
                <Ionicons name="radio" size={18} color="#FFF" />
                <Text style={styles.startBtnText}>{scheduled ? 'Schedule Stream' : 'Start Streaming Now'}</Text>
              </>
            )}
          </LinearGradient>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

