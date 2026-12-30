import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Switch, Alert, Image, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { useAuth } from '../context/AuthContext';
import { fetchApi } from '../utils/api';
import DailyQuestionCard from '../components/couple/DailyQuestionCard';
import AnniversarySheet from '../components/couple/AnniversarySheet';
import {
  Person, PartnerRequest, RelationshipOverview, forgetRelationshipCache, loadOverview, personName, relationshipApi,
} from '../data/relationshipApi';

type SpiceLevel = 'SWEET' | 'FLIRTY' | 'SPICY';

const SPICE_LEVELS: { key: SpiceLevel; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'SWEET', label: 'Sweet', icon: 'happy' },
  { key: 'FLIRTY', label: 'Flirty', icon: 'flame' },
  { key: 'SPICY', label: 'Spicy', icon: 'bonfire' },
];

const PERKS: { icon: keyof typeof Ionicons.glyphMap; title: string; desc: string }[] = [
  { icon: 'chatbubble-ellipses', title: 'A question a day', desc: 'You both answer before either of you can read the other.' },
  { icon: 'trophy', title: 'Couple challenges', desc: 'Level up together and keep a streak going.' },
  { icon: 'game-controller', title: 'Games for two', desc: 'Truth or Dare, Spin the Bottle and conversation cards.' },
  { icon: 'calendar', title: 'Your milestones', desc: 'Days together, your anniversary and the things you have done.' },
];

// Refreshes on its own while the screen is open, so a partner's answer appears without a reload.
const REFRESH_MS = 30_000;

const longDate = (iso: string, utc = false) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', ...(utc ? { timeZone: 'UTC' } : {}) });

const ordinal = (n: number) => {
  const tail = n % 100;
  if (tail >= 11 && tail <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

// react-native-web colours an "on" thumb teal unless told otherwise.
const WEB_THUMB = { activeThumbColor: '#fff' } as object;

function Avatar({ person, size, ring }: { person: Pick<Person, 'displayName' | 'username' | 'avatarUrl'>; size: number; ring?: string }) {
  const box = { width: size, height: size, borderRadius: size / 2, borderWidth: ring ? 3 : 0, borderColor: ring };
  if (person.avatarUrl) return <Image source={{ uri: person.avatarUrl }} style={box} />;
  return (
    <View style={[box, { backgroundColor: '#4C1D95', alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.4 }}>
        {(person.displayName || person.username || '?').charAt(0).toUpperCase()}
      </Text>
    </View>
  );
}

export default function CouplesHubScreen({ navigation }: any) {
  const { theme } = useTheme();
  const { COLORS, TYPOGRAPHY, SPACING } = theme;
  const { user, refreshProfile } = useAuth();
  const [data, setData] = useState<RelationshipOverview | null>(null);
  const [spice, setSpice] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [dateOpen, setDateOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const wasLinked = useRef<boolean | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await loadOverview();
      setData(next);
      setFailed(false);
      setNow(Date.now());
      // Linking or unlinking can happen on the other person's phone.
      const linked = !!next.couple;
      if (wasLinked.current !== null && wasLinked.current !== linked) {
        forgetRelationshipCache(next.couple?.partner.id).then(refreshProfile);
      }
      wasLinked.current = linked;
      if (linked) {
        const res = await fetchApi('/couples/spice-settings', { headers: { 'Cache-Control': 'no-cache' } });
        if (res.ok) setSpice(await res.json());
      } else {
        setSpice(null);
      }
    } catch {
      setFailed(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, REFRESH_MS);
      return () => clearInterval(timer);
    }, [load]),
  );

  const pullToRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  /** Runs one change, with its own spinner and a readable error. */
  const run = async (key: string, work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(key);
    try {
      await work();
    } catch (e: any) {
      Alert.alert('That did not work', e.message);
      await load();
    } finally {
      setBusy(null);
    }
  };

  const relink = async (partnerId?: string) => {
    await forgetRelationshipCache(partnerId);
    await load();
    await refreshProfile();
  };

  const respond = (request: PartnerRequest, action: 'accept' | 'decline') =>
    run(`${request.id}:${action}`, async () => {
      await relationshipApi.respond(request.id, action);
      await relink(request.person.id);
    });

  const openChat = (partner: Person) =>
    run('chat', async () => {
      const res = await fetchApi('/chats/direct', { method: 'POST', body: JSON.stringify({ targetUserId: partner.id }) });
      if (!res.ok) throw new Error('Could not open the chat');
      const chat = await res.json();
      navigation.navigate('Main', {
        screen: 'Chat',
        params: {
          screen: 'ChatRoom', initial: false,
          params: { roomId: chat.id, roomName: personName(partner), roomType: 'DIRECT', targetUserId: partner.id },
        },
      });
    });

  const openProfile = (p: Person) =>
    navigation.navigate('UserProfile', { userId: p.id, username: p.username, avatarUrl: p.avatarUrl });

  const nudge = () =>
    run('nudge', async () => {
      const { nudgeAgainAt } = await relationshipApi.nudge();
      setNow(Date.now());
      setData((d) => (d?.couple ? { ...d, couple: { ...d.couple, nudgeAgainAt } } : d));
    });

  const saveAnniversary = (date: string | null) =>
    run('date', async () => {
      try {
        setData(await relationshipApi.setAnniversary(date));
      } finally {
        setDateOpen(false);
      }
    });

  const endRelationship = (partner: Person) => {
    Alert.alert(
      `End your relationship with ${personName(partner)}?`,
      'You will both show as single, couple activities close, and any chats you shared with each other stop being shared. They will be told.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End relationship',
          style: 'destructive',
          onPress: () => run('end', async () => {
            await relationshipApi.end();
            wasLinked.current = false;
            await relink(partner.id);
          }),
        },
      ],
    );
  };

  const chooseLevel = (level: SpiceLevel) => {
    if (spice?.spiceLevel === level) return;
    run('spice', async () => {
      const res = await fetchApi('/couples/spice-level', { method: 'POST', body: JSON.stringify({ level }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.message || 'Could not change spice level');
      setSpice(body);
    });
  };

  const toggleOptIn = (optIn: boolean) =>
    run('optin', async () => {
      const res = await fetchApi('/couples/spicy-opt-in', { method: 'POST', body: JSON.stringify({ optIn }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.message || 'Could not update opt-in');
      setSpice(body);
    });

  const styles = useThemedStyles(({ COLORS, RADIUS, SPACING }) => ({
    root: { flex: 1, backgroundColor: COLORS.background },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md,
    },
    backBtn: { width: 36, height: 36, justifyContent: 'center', alignItems: 'center' },
    scroll: { paddingHorizontal: SPACING.lg, paddingBottom: 60, width: '100%', maxWidth: 560, alignSelf: 'center' },

    hero: { borderRadius: 24, padding: SPACING.lg, alignItems: 'center', marginBottom: SPACING.md },
    pair: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    heartDot: {
      width: 34, height: 34, borderRadius: 17, backgroundColor: '#fff', marginHorizontal: -8, zIndex: 2,
      alignItems: 'center', justifyContent: 'center',
    },
    heroNames: { color: '#fff', fontSize: 18, fontWeight: '800', marginTop: SPACING.md, textAlign: 'center' },
    heroDays: { color: '#fff', fontSize: 44, fontWeight: '900', marginTop: 4 },
    heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 13, textAlign: 'center', lineHeight: 19 },

    actions: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.md },
    action: {
      flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center',
      paddingVertical: 13, borderRadius: RADIUS.pill, backgroundColor: COLORS.surface,
      borderWidth: 1, borderColor: COLORS.glassBorder,
    },
    actionMain: { backgroundColor: '#F43F5E', borderColor: '#F43F5E' },
    actionOff: { opacity: 0.55 },
    actionText: { color: COLORS.text, fontWeight: '800', fontSize: 13 },

    card: {
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      borderRadius: RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.lg,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
    rowTitle: { color: COLORS.text, fontWeight: '700', fontSize: 15 },
    rowDesc: { color: COLORS.textMuted, fontSize: 12, marginTop: 2, lineHeight: 17 },
    iconCircle: { width: 42, height: 42, borderRadius: 21, justifyContent: 'center', alignItems: 'center' },
    sectionLabel: { color: COLORS.text, fontSize: 15, fontWeight: '800', marginBottom: SPACING.sm },
    track: { height: 8, borderRadius: 4, backgroundColor: COLORS.surface, overflow: 'hidden', marginTop: SPACING.sm },
    fill: { height: 8, borderRadius: 4, backgroundColor: '#F43F5E' },

    tile: {
      flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm,
    },
    spiceRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.md },
    spiceChip: {
      flex: 1, alignItems: 'center', gap: 4, paddingVertical: SPACING.sm,
      borderRadius: RADIUS.sm, borderWidth: 1, borderColor: COLORS.glassBorder, backgroundColor: COLORS.surface,
    },
    spiceChipActive: { borderColor: '#F43F5E', backgroundColor: 'rgba(244,63,94,0.14)' },
    spiceChipText: { color: COLORS.textMuted, fontWeight: '700', fontSize: 12 },
    spiceChipTextActive: { color: '#F43F5E' },
    divider: { borderTopWidth: 1, borderTopColor: COLORS.glassBorder, marginTop: SPACING.md, paddingTop: SPACING.md },

    memory: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.md },
    memoryText: { color: COLORS.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },

    request: {
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: 'rgba(244,63,94,0.4)',
      borderRadius: RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.sm,
    },
    requestButtons: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
    smallBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: RADIUS.pill, backgroundColor: COLORS.surface },
    smallBtnMain: { backgroundColor: '#F43F5E' },
    smallBtnText: { color: COLORS.text, fontWeight: '800', fontSize: 13 },

    intro: { color: COLORS.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: SPACING.lg },
    linkBtn: { borderRadius: RADIUS.pill, paddingVertical: 14, alignItems: 'center', marginBottom: SPACING.sm },
    linkBtnMain: { backgroundColor: '#F43F5E' },
    linkBtnAlt: { borderWidth: 1, borderColor: '#F43F5E' },
    linkBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
    end: { alignItems: 'center', paddingVertical: SPACING.md },
    endText: { color: COLORS.error, fontWeight: '700' },
  }));

  const header = (
    <View style={styles.header}>
      <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={22} color={COLORS.text} />
      </TouchableOpacity>
      <Text style={TYPOGRAPHY.h2}>Relationship</Text>
      <View style={{ width: 36 }} />
    </View>
  );

  if (!data) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        {header}
        {failed ? (
          <View style={{ padding: SPACING.xl, alignItems: 'center' }}>
            <Text style={styles.intro}>Could not load your relationship. Check your connection.</Text>
            <TouchableOpacity style={[styles.linkBtn, styles.linkBtnMain, { paddingHorizontal: 32 }]} onPress={load}>
              <Text style={styles.linkBtnText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: 60 }} />
        )}
      </SafeAreaView>
    );
  }

  const couple = data.couple;
  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor={COLORS.primary} />;

  if (!couple) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        {header}
        <ScrollView contentContainerStyle={styles.scroll} refreshControl={refreshControl}>
          {data.incoming.map((r) => (
            <View key={r.id} style={styles.request}>
              <TouchableOpacity style={styles.row} onPress={() => openProfile(r.person)}>
                <Avatar person={r.person} size={46} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{personName(r.person)}</Text>
                  <Text style={styles.rowDesc}>
                    @{r.person.username} wants to link up as {r.intendedStatus === 'MARRIED' ? 'married' : 'a couple'}
                  </Text>
                </View>
              </TouchableOpacity>
              <View style={styles.requestButtons}>
                <TouchableOpacity style={styles.smallBtn} onPress={() => respond(r, 'decline')} disabled={!!busy}>
                  {busy === `${r.id}:decline` ? <ActivityIndicator color={COLORS.text} /> : <Text style={styles.smallBtnText}>Decline</Text>}
                </TouchableOpacity>
                <TouchableOpacity style={[styles.smallBtn, styles.smallBtnMain]} onPress={() => respond(r, 'accept')} disabled={!!busy}>
                  {busy === `${r.id}:accept` ? <ActivityIndicator color="#fff" /> : <Text style={[styles.smallBtnText, { color: '#fff' }]}>Accept</Text>}
                </TouchableOpacity>
              </View>
            </View>
          ))}

          {data.sent.map((r) => (
            <View key={r.id} style={[styles.tile, { marginBottom: SPACING.sm }]}>
              <Avatar person={r.person} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{personName(r.person)}</Text>
                <Text style={styles.rowDesc}>Waiting for them to accept</Text>
              </View>
              <TouchableOpacity
                style={[styles.smallBtn, { flex: 0, paddingHorizontal: 16 }]}
                disabled={!!busy}
                onPress={() => run(`${r.id}:cancel`, async () => { await relationshipApi.cancel(r.id); await load(); })}
              >
                {busy === `${r.id}:cancel` ? <ActivityIndicator color={COLORS.text} /> : <Text style={styles.smallBtnText}>Cancel</Text>}
              </TouchableOpacity>
            </View>
          ))}

          <LinearGradient colors={['#BE123C', '#6D28D9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, { marginTop: SPACING.sm }]}>
            <Ionicons name="heart" size={40} color="#fff" />
            <Text style={styles.heroNames}>Link up with your partner</Text>
            <Text style={[styles.heroSub, { marginTop: 6 }]}>
              Send them a request. Nothing shows on either profile until they accept.
            </Text>
          </LinearGradient>

          <TouchableOpacity
            style={[styles.linkBtn, styles.linkBtnMain]}
            onPress={() => navigation.navigate('SendRelationshipRequest', { intendedStatus: 'IN_RELATIONSHIP' })}
          >
            <Text style={styles.linkBtnText}>We're in a relationship</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.linkBtn, styles.linkBtnAlt]}
            onPress={() => navigation.navigate('SendRelationshipRequest', { intendedStatus: 'MARRIED' })}
          >
            <Text style={[styles.linkBtnText, { color: '#F43F5E' }]}>We're married</Text>
          </TouchableOpacity>

          <View style={[styles.card, { marginTop: SPACING.md }]}>
            {PERKS.map((p, i) => (
              <View key={p.title} style={[styles.row, i > 0 && { marginTop: SPACING.md }]}>
                <View style={[styles.iconCircle, { backgroundColor: 'rgba(244,63,94,0.14)' }]}>
                  <Ionicons name={p.icon} size={19} color="#F43F5E" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{p.title}</Text>
                  <Text style={styles.rowDesc}>{p.desc}</Text>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const partner = couple.partner;
  const name = personName(partner);
  const me = { username: user?.username ?? 'me', displayName: user?.displayName, avatarUrl: user?.avatarUrl };
  const waitMinutes = couple.nudgeAgainAt ? Math.ceil((new Date(couple.nudgeAgainAt).getTime() - now) / 60_000) : 0;
  const nudged = waitMinutes > 0;
  const progress = couple.nextRank
    ? Math.min(1, Math.max(0, (couple.xp - couple.nextRank.from) / (couple.nextRank.at - couple.nextRank.from)))
    : 1;
  const anniversaryToday = couple.daysUntilAnniversary === 0 && couple.anniversaryYears > 0;
  const anniversaryLine = anniversaryToday
    ? `Happy ${ordinal(couple.anniversaryYears)} anniversary 🎉`
    : couple.daysUntilAnniversary === 1
      ? `Your ${ordinal(couple.anniversaryYears)} anniversary is tomorrow`
      : `${couple.daysUntilAnniversary} days to your ${ordinal(couple.anniversaryYears)} anniversary`;

  const activities = [
    {
      key: 'challenges', title: 'Couples Challenges', desc: 'Unlock the next level together',
      icon: 'trophy' as const, color: '#F59E0B', onPress: () => navigation.navigate('CouplesChallenges'),
    },
    {
      key: 'tod', title: 'Truth or Dare', desc: 'Pick truth or dare, draw a prompt',
      icon: 'help-circle' as const, color: '#8B5CF6', onPress: () => navigation.navigate('TruthOrDare'),
    },
    {
      key: 'bottle', title: 'Spin the Bottle', desc: 'Spin to land on truth or dare',
      icon: 'sync' as const, color: '#22D3EE', onPress: () => navigation.navigate('SpinTheBottle'),
    },
    {
      key: 'cards', title: 'Couples Cards', desc: 'Draw conversation and connection cards',
      icon: 'albums' as const, color: '#F472B6', onPress: () => navigation.navigate('CouplesCards'),
    },
    {
      key: 'cardgame', title: 'Play a Card Game', desc: 'Five Cards or Cassino, just the two of you',
      icon: 'game-controller' as const, color: '#34D399',
      onPress: () => navigation.navigate('Main', { screen: 'Life', params: { screen: 'CardsHome' } }),
    },
  ];

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      {header}
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
        <LinearGradient colors={['#BE123C', '#6D28D9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.pair}>
            <Avatar person={me} size={76} ring="#fff" />
            <View style={styles.heartDot}><Ionicons name="heart" size={17} color="#F43F5E" /></View>
            <TouchableOpacity onPress={() => openProfile(partner)} accessibilityLabel={`Open ${name}'s profile`}>
              <Avatar person={partner} size={76} ring="#fff" />
            </TouchableOpacity>
          </View>
          <Text style={styles.heroNames}>You & {name}</Text>
          <Text style={styles.heroDays}>{couple.daysTogether === 0 ? 'Day one' : couple.daysTogether.toLocaleString()}</Text>
          <Text style={styles.heroSub}>
            {couple.daysTogether === 0 ? '' : `${couple.daysTogether === 1 ? 'day' : 'days'} `}{couple.anniversaryDate ? 'together' : 'linked'} · since {longDate(couple.since, !!couple.anniversaryDate)}
          </Text>
        </LinearGradient>

        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.action, styles.actionMain, nudged && styles.actionOff]}
            onPress={nudge}
            disabled={nudged || !!busy}
          >
            {busy === 'nudge' ? <ActivityIndicator color="#fff" /> : (
              <>
                <Ionicons name={nudged ? 'checkmark' : 'heart'} size={16} color="#fff" />
                <Text style={[styles.actionText, { color: '#fff' }]}>{nudged ? `Sent · again in ${waitMinutes} min` : 'Thinking of you'}</Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.action} onPress={() => openChat(partner)} disabled={!!busy}>
            <Ionicons name="chatbubble" size={15} color={COLORS.text} />
            <Text style={styles.actionText}>Message</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={[styles.card, styles.row]} onPress={() => setDateOpen(true)}>
          <View style={[styles.iconCircle, { backgroundColor: 'rgba(245,158,11,0.16)' }]}>
            <Ionicons name="calendar" size={19} color="#F59E0B" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>{couple.anniversaryDate ? anniversaryLine : 'Set your anniversary'}</Text>
            <Text style={styles.rowDesc}>
              {couple.anniversaryDate ? longDate(couple.anniversaryDate, true) : 'So your days together count from the real date.'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
        </TouchableOpacity>

        <DailyQuestionCard key={couple.id} couple={couple} onChange={setData} />

        <View style={styles.card}>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <Text style={styles.rowTitle}>{couple.rank}</Text>
            <Text style={styles.rowDesc}>{couple.streak > 0 ? `🔥 ${couple.streak} day streak` : 'No streak yet'}</Text>
          </View>
          <View style={styles.track}><View style={[styles.fill, { width: `${progress * 100}%` }]} /></View>
          <Text style={[styles.rowDesc, { marginTop: 8 }]}>
            {couple.nextRank ? `${couple.nextRank.at - couple.xp} XP to ${couple.nextRank.name} · ${couple.xp} XP so far` : `${couple.xp} XP · the highest rank there is`}
          </Text>
        </View>

        <Text style={styles.sectionLabel}>Do together</Text>
        <View style={{ marginBottom: SPACING.md }}>
          {activities.map((a) => (
            <TouchableOpacity key={a.key} style={styles.tile} onPress={a.onPress} activeOpacity={0.8}>
              <View style={[styles.iconCircle, { backgroundColor: `${a.color}26` }]}>
                <Ionicons name={a.icon} size={20} color={a.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{a.title}</Text>
                <Text style={styles.rowDesc}>{a.desc}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.sectionLabel}>Spice level for games</Text>
        <View style={styles.card}>
          <View style={styles.spiceRow}>
            {SPICE_LEVELS.map((lvl) => {
              const active = spice?.spiceLevel === lvl.key;
              return (
                <TouchableOpacity
                  key={lvl.key}
                  style={[styles.spiceChip, active && styles.spiceChipActive]}
                  onPress={() => chooseLevel(lvl.key)}
                  disabled={!!busy}
                >
                  <Ionicons name={lvl.icon} size={16} color={active ? '#F43F5E' : COLORS.textMuted} />
                  <Text style={[styles.spiceChipText, active && styles.spiceChipTextActive]}>{lvl.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={[styles.row, styles.divider, { marginTop: 0 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>I'm comfortable with Spicy</Text>
              <Text style={styles.rowDesc}>{spice?.partnerOptIn ? `${name} has opted in` : `Waiting on ${name} to opt in`}</Text>
            </View>
            <Switch
              value={!!spice?.myOptIn}
              onValueChange={toggleOptIn}
              {...WEB_THUMB}
              disabled={!!busy}
              trackColor={{ false: COLORS.glassBorder, true: '#F43F5E' }}
              thumbColor="#fff"
            />
          </View>
          {!spice?.spicyUnlocked && (
            <Text style={[styles.rowDesc, { marginTop: SPACING.sm }]}>
              Spicy unlocks once you both opt in and both have completed 18+ identity verification.
            </Text>
          )}
        </View>

        <Text style={styles.sectionLabel}>Memories</Text>
        <View style={styles.card}>
          {couple.memories.length === 0 ? (
            <Text style={styles.rowDesc}>Answer a question together or finish a challenge and it is kept here.</Text>
          ) : (
            couple.memories.map((m, i) => (
              <View key={`${m.kind}-${m.at}-${i}`} style={[styles.memory, i === couple.memories.length - 1 && { marginBottom: 0 }]}>
                <Ionicons name={m.kind === 'challenge' ? 'trophy' : 'chatbubbles'} size={17} color={m.kind === 'challenge' ? '#F59E0B' : '#F43F5E'} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{m.title}</Text>
                  {m.kind === 'question' ? (
                    <>
                      <Text style={styles.memoryText}>You: {m.mine}</Text>
                      <Text style={styles.memoryText}>{name}: {m.theirs}</Text>
                    </>
                  ) : (
                    !!m.note && <Text style={styles.memoryText}>{m.note}</Text>
                  )}
                  <Text style={[styles.rowDesc, { marginTop: 4 }]}>{longDate(m.at, m.kind === 'question')}</Text>
                </View>
              </View>
            ))
          )}
        </View>

        <Text style={styles.sectionLabel}>Privacy</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Show us on our profiles</Text>
              <Text style={styles.rowDesc}>
                {couple.showOnProfile && !couple.partnerShowsOnProfile
                  ? `${name} has turned this off, so you don't show to others.`
                  : 'Others see who you are with. Either of you can turn it off.'}
              </Text>
            </View>
            <Switch
              value={couple.showOnProfile}
              {...WEB_THUMB}
              onValueChange={(v) => run('visibility', async () => setData(await relationshipApi.setVisibility(v)))}
              disabled={!!busy}
              trackColor={{ false: COLORS.glassBorder, true: '#F43F5E' }}
              thumbColor="#fff"
            />
          </View>
        </View>

        <TouchableOpacity style={styles.end} onPress={() => endRelationship(partner)} disabled={!!busy}>
          {busy === 'end' ? <ActivityIndicator color={COLORS.error} /> : <Text style={styles.endText}>End relationship</Text>}
        </TouchableOpacity>
      </ScrollView>

      <AnniversarySheet
        visible={dateOpen}
        value={couple.anniversaryDate}
        saving={busy === 'date'}
        onClose={() => setDateOpen(false)}
        onSave={saveAnniversary}
      />
    </SafeAreaView>
  );
}
