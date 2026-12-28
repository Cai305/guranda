import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert, TextInput, Modal, RefreshControl, Share, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../context/ThemeContext';
import { DAY_NAMES, WC_TYPE_BY_ID, slotLabel, WcType } from '../../config/watercooler';
import {
  MyPlatform, PastLive, TeamState, PlanDay, getMyPlatform, savePlan, skipTonight, getPastLives, hideLive,
  getTeam, respondToRequest, setMemberPerms, removeMember, addTeamMember, TeamPerms,
} from '../../data/platformApi';
import { ScreenShell, Card, Label, BigButton, Row, Toggle, TypeBadge, Centered, accentOf, ago } from './kit';
import { TimeStepper } from './PlatformCreateScreen';

// A host's home: Today, Plan (the week), Lives (past), Team. The accent colour
// is the one they picked when they created the platform.

type Tab = 'today' | 'plan' | 'lives' | 'team';

export default function PlatformHomeScreen({ navigation }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [platform, setPlatform] = useState<MyPlatform | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>('today');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      setPlatform(await getMyPlatform());
    } catch (e: any) {
      setError(e?.message || 'Could not load your platform.');
      setPlatform((p) => (p === undefined ? null : p));
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (platform === undefined) {
    return <ScreenShell title="My platform" onBack={() => navigation.goBack()}><Centered><ActivityIndicator color={COLORS.primary} /></Centered></ScreenShell>;
  }

  if (platform === null) {
    return (
      <ScreenShell title="My platform" onBack={() => navigation.goBack()}>
        <Centered>
          <Ionicons name="radio" size={52} color={COLORS.primary} />
          <Text style={{ color: COLORS.text, fontSize: 22, fontWeight: '900', textAlign: 'center' }}>Create your platform</Text>
          <Text style={{ color: COLORS.textMuted, fontSize: 15, textAlign: 'center', lineHeight: 22 }}>
            {error || 'A place for your lives: a name, a weekly plan, followers who get reminded, and a team to help you run it.'}
          </Text>
          <BigButton label="Create my platform" onPress={() => navigation.navigate('PlatformCreate')} />
          {!!error && <BigButton label="Try again" ghost onPress={load} />}
        </Centered>
      </ScreenShell>
    );
  }

  const accent = accentOf(platform.colorIdx);
  const tabs: { id: Tab; label: string; icon: string; badge?: number }[] = [
    { id: 'today', label: 'Today', icon: 'sunny' },
    { id: 'plan', label: 'Plan', icon: 'calendar' },
    { id: 'lives', label: 'Lives', icon: 'play-circle' },
    { id: 'team', label: 'Team', icon: 'people', badge: platform.teamRequests },
  ];

  return (
    <ScreenShell
      title={platform.name}
      onBack={() => navigation.goBack()}
      right={
        <TouchableOpacity onPress={() => navigation.navigate('PlatformManage')} accessibilityLabel="Platform settings" style={{ padding: 8 }}>
          <Ionicons name="settings-outline" size={22} color={COLORS.text} />
        </TouchableOpacity>
      }
    >
      <View style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={accent.hex} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        >
          {tab === 'today' && <TodayTab platform={platform} reload={load} navigation={navigation} goTab={setTab} />}
          {tab === 'plan' && <PlanTab platform={platform} reload={load} />}
          {tab === 'lives' && <LivesTab platform={platform} />}
          {tab === 'team' && <TeamTab platform={platform} reload={load} />}
        </ScrollView>

        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: COLORS.glassBorder, backgroundColor: COLORS.background }}>
          {tabs.map((t) => {
            const on = tab === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => setTab(t.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 10, gap: 3 }}
              >
                <View>
                  <Ionicons name={(on ? t.icon : `${t.icon}-outline`) as any} size={22} color={on ? accent.hex : COLORS.textMuted} />
                  {!!t.badge && (
                    <View style={{ position: 'absolute', top: -4, right: -10, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: '#e5484d', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                      <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{t.badge}</Text>
                    </View>
                  )}
                </View>
                <Text style={{ fontSize: 12, fontWeight: '800', color: on ? accent.hex : COLORS.textMuted }}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </ScreenShell>
  );
}

// ───────────────────────────── Today ─────────────────────────────

function TodayTab({ platform, reload, navigation, goTab }: { platform: MyPlatform; reload: () => void; navigation: any; goTab: (t: Tab) => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const accent = accentOf(platform.colorIdx);
  const [busy, setBusy] = useState(false);
  const tonight = platform.tonight;

  const goLiveNow = (type?: WcType) => navigation.navigate('GoLive', { platformId: platform.id, liveType: type });

  const toggleSkip = async () => {
    setBusy(true);
    try {
      await skipTonight(!tonight?.skipped);
      await reload();
    } catch (e: any) {
      Alert.alert('Could not update tonight', e?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const statusLabel: Record<string, string> = { done: 'Done', missed: 'Missed', today: 'Today', upcoming: '', off: 'Off' };

  return (
    <>
      <Card tint={accent.hex} style={{ gap: 12 }}>
        <Label style={{ color: accent.hex }}>Today</Label>
        {tonight ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ color: COLORS.text, fontSize: 30, fontWeight: '900', fontVariant: ['tabular-nums'], textDecorationLine: tonight.skipped ? 'line-through' : 'none', opacity: tonight.skipped ? 0.5 : 1 }}>
                {slotLabel(tonight.t)}
              </Text>
              <TypeBadge type={tonight.type} />
            </View>
            <Text style={{ color: COLORS.textMuted, fontSize: 14 }}>
              {tonight.skipped ? 'You skipped tonight. Your followers were told.' : platform.followers === 0 ? 'No followers yet. Share your page to get some.' : `${platform.followers} follower${platform.followers === 1 ? '' : 's'} ${platform.remindFollowers ? 'will be reminded 15 minutes before.' : 'are following you.'}`}
            </Text>
            {!tonight.skipped && <BigButton label="Go live now" icon="radio" tint={accent.hex} ink={accent.ink} onPress={() => goLiveNow(tonight.type)} />}
            <BigButton label={tonight.skipped ? 'Put tonight back' : 'Skip tonight'} ghost busy={busy} onPress={toggleSkip} />
          </>
        ) : (
          <>
            <Text style={{ color: COLORS.text, fontSize: 20, fontWeight: '800' }}>{platform.onBreak ? "You're on a break" : 'Nothing planned today'}</Text>
            <Text style={{ color: COLORS.textMuted, fontSize: 14 }}>
              {platform.onBreak ? 'Followers see that you are away. Turn the break off in settings.' : 'You can still go live any time.'}
            </Text>
            <BigButton label="Go live now" icon="radio" tint={accent.hex} ink={accent.ink} onPress={() => goLiveNow()} />
          </>
        )}
      </Card>

      {platform.teamRequests > 0 && (
        <TouchableOpacity activeOpacity={0.85} onPress={() => goTab('team')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="person-add" size={22} color={accent.hex} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: '800' }}>
                {platform.teamRequests} {platform.teamRequests === 1 ? 'person wants' : 'people want'} to help
              </Text>
              <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>Open Team to answer</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
          </Card>
        </TouchableOpacity>
      )}

      <View style={{ gap: 4 }}>
        <Label>This week</Label>
        <Card style={{ paddingVertical: 4 }}>
          {platform.week.map((d, i) => (
            <Row
              key={d.day}
              last={i === platform.week.length - 1}
              title={DAY_NAMES[i]}
              sub={d.type ? WC_TYPE_BY_ID[d.type]?.name : undefined}
              right={
                <Text style={{ color: d.status === 'done' ? '#34D399' : d.status === 'missed' ? '#f87171' : d.status === 'today' ? accent.hex : COLORS.textMuted, fontWeight: '800', fontSize: 14 }}>
                  {d.status === 'off' ? 'Off' : d.status === 'upcoming' || d.status === 'today' ? `${statusLabel[d.status]}${statusLabel[d.status] ? ' · ' : ''}${slotLabel(d.t ?? 0)}` : statusLabel[d.status]}
                </Text>
              }
            />
          ))}
        </Card>
        <Text style={{ color: COLORS.textMuted, fontSize: 13, paddingTop: 6 }}>
          {platform.weekDone} done · {platform.weekToGo} to go
        </Text>
      </View>

      {platform.lastLive && (
        <TouchableOpacity activeOpacity={0.85} onPress={() => goTab('lives')}>
          <Card style={{ gap: 4 }}>
            <Label>Last live</Label>
            <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>{platform.lastLive.title}</Text>
            <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>{ago(platform.lastLive.startedAt)} · {platform.lastLive.watched} watched</Text>
          </Card>
        </TouchableOpacity>
      )}
    </>
  );
}

// ───────────────────────────── Plan ─────────────────────────────

function PlanTab({ platform, reload }: { platform: MyPlatform; reload: () => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const accent = accentOf(platform.colorIdx);
  const [plan, setPlan] = useState<PlanDay[]>(platform.plan);
  const [repeat, setRepeat] = useState(platform.repeatWeekly);
  const [editing, setEditing] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setPlan(platform.plan); setRepeat(platform.repeatWeekly); }, [platform.plan, platform.repeatWeekly]);

  const persist = async (next: PlanDay[], rep = repeat) => {
    const before = plan;
    setPlan(next);
    setSaving(true);
    try {
      await savePlan(next, rep);
      reload();
    } catch (e: any) {
      setPlan(before);
      Alert.alert('Could not save your plan', e?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <View style={{ gap: 4 }}>
        <Text style={{ color: COLORS.text, fontSize: 24, fontWeight: '900' }}>Your week</Text>
        <Text style={{ color: COLORS.textMuted, fontSize: 14 }}>Tap a day to change it.</Text>
      </View>
      <Card style={{ paddingVertical: 4 }}>
        {plan.map((d, i) => (
          <Row
            key={i}
            last={i === 6}
            title={DAY_NAMES[i]}
            sub={d ? `${WC_TYPE_BY_ID[d.type]?.name ?? d.type}` : 'Day off'}
            onPress={() => setEditing(i)}
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: d ? accent.hex : COLORS.textMuted, fontWeight: '800', fontSize: 15 }}>{d ? slotLabel(d.t) : 'Off'}</Text>
                <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
              </View>
            }
          />
        ))}
      </Card>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>Repeat every week</Text>
          <Text style={{ color: COLORS.textMuted, fontSize: 13, marginTop: 2 }}>Keep this plan going until you change it</Text>
        </View>
        <Toggle value={repeat} tint={accent.hex} onChange={(v) => { setRepeat(v); persist(plan, v); }} />
      </Card>
      {saving && <Text style={{ color: COLORS.textMuted, fontSize: 13, textAlign: 'center' }}>Saving…</Text>}

      <DayEditor
        visible={editing !== null}
        dayIndex={editing ?? 0}
        value={editing !== null ? plan[editing] : null}
        types={platform.liveTypes}
        accent={accent}
        onClose={() => setEditing(null)}
        onSave={(v) => {
          const i = editing as number;
          setEditing(null);
          persist(plan.map((x, j) => (j === i ? v : x)));
        }}
      />
    </>
  );
}

function DayEditor({
  visible, dayIndex, value, types, accent, onClose, onSave,
}: { visible: boolean; dayIndex: number; value: PlanDay; types: WcType[]; accent: { hex: string; ink: string }; onClose: () => void; onSave: (v: PlanDay) => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [type, setType] = useState<WcType>(value?.type ?? types[0]);
  const [t, setT] = useState(value?.t ?? 38);
  useEffect(() => { if (visible) { setType(value?.type ?? types[0]); setT(value?.t ?? 38); } }, [visible, dayIndex]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" />
        <View style={{ backgroundColor: COLORS.surfaceElevated, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, gap: 18 }}>
          <Text style={{ color: COLORS.text, fontSize: 22, fontWeight: '900' }}>{DAY_NAMES[dayIndex]}</Text>
          <View style={{ gap: 8 }}>
            <Label>What are you going live with?</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {types.map((id) => {
                const d = WC_TYPE_BY_ID[id];
                const on = id === type;
                return (
                  <TouchableOpacity key={id} onPress={() => setType(id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 40, borderRadius: 20, backgroundColor: on ? d.tint : COLORS.glass, borderWidth: 1, borderColor: on ? d.tint : COLORS.glassBorder }}>
                    <Ionicons name={d.icon as any} size={15} color={on ? '#1a1226' : COLORS.text} />
                    <Text style={{ color: on ? '#1a1226' : COLORS.text, fontWeight: '800', fontSize: 13 }}>{d.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <View style={{ gap: 10 }}>
            <Label>Start time</Label>
            <TimeStepper t={t} onChange={setT} tint={accent.hex} ink={accent.ink} />
          </View>
          <BigButton label="Save" tint={accent.hex} ink={accent.ink} onPress={() => onSave({ type, t })} />
          <BigButton label="Take the day off" ghost onPress={() => onSave(null)} />
        </View>
      </View>
    </Modal>
  );
}

// ───────────────────────────── Lives ─────────────────────────────

function LivesTab({ platform }: { platform: MyPlatform }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const accent = accentOf(platform.colorIdx);
  const [data, setData] = useState<{ items: PastLive[]; top: PastLive | null } | null>(null);
  const [error, setError] = useState('');
  const [undo, setUndo] = useState<PastLive | null>(null);
  const undoTimer = useRef<any>(null);

  const load = useCallback(() => {
    getPastLives().then(setData).catch((e) => setError(e?.message || 'Could not load your lives.'));
  }, []);
  useEffect(load, [load]);

  const remove = async (live: PastLive) => {
    setData((d) => d && { ...d, items: d.items.filter((x) => x.id !== live.id) });
    setUndo(live);
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 6000);
    try { await hideLive(live.id, true); } catch (e: any) { Alert.alert('Could not delete that live', e?.message || ''); load(); }
  };
  const restore = async () => {
    if (!undo) return;
    const id = undo.id;
    setUndo(null);
    try { await hideLive(id, false); } catch {}
    load();
  };

  if (error) return <Text style={{ color: COLORS.textMuted, textAlign: 'center', marginTop: 40 }}>{error}</Text>;
  if (!data) return <ActivityIndicator color={accent.hex} style={{ marginTop: 40 }} />;

  return (
    <>
      <Text style={{ color: COLORS.text, fontSize: 24, fontWeight: '900' }}>Your lives</Text>
      {data.top && data.top.watched > 0 && (
        <Card tint={accent.hex} style={{ gap: 4 }}>
          <Label style={{ color: accent.hex }}>Most watched this week</Label>
          <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: '800' }}>{data.top.title}</Text>
          <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>{data.top.watched} watched · {data.top.minutes} min</Text>
        </Card>
      )}
      {data.items.length === 0 ? (
        <Card style={{ alignItems: 'center', gap: 6, paddingVertical: 28 }}>
          <Ionicons name="videocam-outline" size={32} color={COLORS.textMuted} />
          <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>No lives yet</Text>
          <Text style={{ color: COLORS.textMuted, fontSize: 14, textAlign: 'center' }}>Your lives show up here after you go live from this platform.</Text>
        </Card>
      ) : (
        <Card style={{ paddingVertical: 4 }}>
          {data.items.map((l, i) => (
            <Row
              key={l.id}
              last={i === data.items.length - 1}
              title={l.title}
              sub={`${ago(l.startedAt)} · ${l.minutes} min · ${l.watched} watched${l.newFollowers ? ` · +${l.newFollowers} followers` : ''}`}
              right={
                <TouchableOpacity onPress={() => Alert.alert('Delete this live?', 'It is removed from your platform page.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => remove(l) }])} accessibilityLabel={`Delete ${l.title}`} style={{ padding: 8 }}>
                  <Ionicons name="trash-outline" size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              }
            />
          ))}
        </Card>
      )}
      <Text style={{ color: COLORS.textMuted, fontSize: 12, textAlign: 'center' }}>
        This list keeps the numbers from each live. Replays are not available yet.
      </Text>
      {undo && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderRadius: 14, backgroundColor: COLORS.surfaceElevated }}>
          <Text style={{ color: COLORS.text, fontWeight: '700' }}>Live deleted</Text>
          <TouchableOpacity onPress={restore}><Text style={{ color: accent.hex, fontWeight: '800' }}>Undo</Text></TouchableOpacity>
        </View>
      )}
    </>
  );
}

// ───────────────────────────── Team ─────────────────────────────

const PERMS: { key: keyof TeamPerms; label: string }[] = [
  { key: 'canModerateChat', label: 'Look after chat' },
  { key: 'canMuteRemove', label: 'Mute or remove people' },
  { key: 'canBlockEverywhere', label: 'Block from every live' },
  { key: 'canEditPlan', label: 'Change your plan' },
];

function TeamTab({ platform, reload }: { platform: MyPlatform; reload: () => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const accent = accentOf(platform.colorIdx);
  const [team, setTeam] = useState<TeamState | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { getTeam().then(setTeam).catch((e) => Alert.alert('Could not load your team', e?.message || '')); }, []);

  const run = async (fn: () => Promise<TeamState>) => {
    setBusy(true);
    try { setTeam(await fn()); reload(); } catch (e: any) { Alert.alert('That did not work', e?.message || 'Please try again.'); } finally { setBusy(false); }
  };

  if (!team) return <ActivityIndicator color={accent.hex} style={{ marginTop: 40 }} />;

  return (
    <>
      <Text style={{ color: COLORS.text, fontSize: 24, fontWeight: '900' }}>Your team</Text>

      {team.requests.length > 0 && (
        <View style={{ gap: 8 }}>
          <Label>Wants to help</Label>
          {team.requests.map((r) => (
            <Card key={r.userId} style={{ gap: 10 }}>
              <View>
                <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>{r.name}</Text>
                <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>@{r.username}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <BigButton label="Add to team" tint={accent.hex} ink={accent.ink} style={{ flex: 1, height: 44 }} disabled={busy} onPress={() => run(() => respondToRequest(r.userId, true))} />
                <BigButton label="No thanks" ghost style={{ flex: 1, height: 44 }} disabled={busy} onPress={() => run(() => respondToRequest(r.userId, false))} />
              </View>
            </Card>
          ))}
        </View>
      )}

      <View style={{ gap: 8 }}>
        <Label>On your team</Label>
        {team.members.length === 0 ? (
          <Card><Text style={{ color: COLORS.textMuted, fontSize: 14 }}>No one yet. Add a friend by username below, or people can ask to help from your public page.</Text></Card>
        ) : (
          team.members.map((m) => {
            const isOpen = open === m.userId;
            return (
              <Card key={m.userId} style={{ gap: 4 }}>
                <TouchableOpacity onPress={() => setOpen(isOpen ? null : m.userId)} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>{m.name}</Text>
                    <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>@{m.username}{m.watchedLives ? ` · watched ${m.watchedLives} of your lives` : ''}</Text>
                  </View>
                  <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
                {isOpen && (
                  <View style={{ marginTop: 6 }}>
                    {PERMS.map((p) => (
                      <Row key={p.key} title={p.label} right={<Toggle value={m.perms[p.key]} tint={accent.hex} disabled={busy} onChange={(v) => run(() => setMemberPerms(m.userId, { [p.key]: v }))} />} />
                    ))}
                    <BigButton label="Remove from team" danger style={{ height: 44, marginTop: 10 }} disabled={busy} onPress={() => Alert.alert(`Remove ${m.name}?`, 'They stop being a moderator on your lives.', [{ text: 'Keep', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => run(() => removeMember(m.userId)) }])} />
                  </View>
                )}
              </Card>
            );
          })
        )}
      </View>

      <View style={{ gap: 8 }}>
        <Label>Add someone</Label>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Username"
            placeholderTextColor={COLORS.textMuted}
            style={{ flex: 1, height: 48, borderRadius: 24, paddingHorizontal: 16, color: COLORS.text, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder }}
          />
          <BigButton label="Add" tint={accent.hex} ink={accent.ink} style={{ height: 48 }} disabled={!username.trim() || busy} onPress={() => run(async () => { const r = await addTeamMember(username.trim().replace(/^@/, '')); setUsername(''); return r; })} />
        </View>
        <BigButton
          label="Share my platform page"
          ghost
          icon="share-outline"
          onPress={() => Share.share({ message: `Follow ${platform.name} on Guranda, or ask to help run it: https://app.watercoolerhub.co.za/platform/${platform.id}` })}
        />
      </View>
    </>
  );
}
