import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  PublicPrompt, HostPrompt, PromptDraft, PromptStats, PromptKind, PromptShow,
  listPrompts, createPrompt, updatePrompt, deletePrompt, openPrompt, closePrompt,
  getActivePrompt, viewPrompt, respondPrompt,
} from '../../data/promptApi';

// Live questions. Viewers get a card they answer with one tap; the host
// prepares questions ahead of time, opens them by hand or at a set minute of
// the live, and reads the numbers: how many were there, opened it, answered
// what, and ignored it.

const INK = '#1a1226';
const ACCENT = '#7c5cff';
const GOOD = '#4fd1a5';
const BAD = '#ff7a8a';
const WARN = '#ffb020';
const MUTED = 'rgba(255,255,255,0.62)';
const LINE = 'rgba(255,255,255,0.10)';

const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

function useEnter(active: boolean) {
  // Arrives from below, decelerating into place (ease-out, 220ms).
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) { v.setValue(0); return; }
    Animated.timing(v, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [active, v]);
  return { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] };
}

function Bar({ label, count, of, color, mark, strong }: { label: string; count: number; of: number; color: string; mark?: 'right' | 'yours' | null; strong?: boolean }) {
  const p = pct(count, of);
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ color: '#FFF', fontSize: 14, fontWeight: strong ? '800' : '600', flexShrink: 1 }} numberOfLines={2}>{label}</Text>
        {mark === 'right' && <Ionicons name="checkmark-circle" size={16} color={GOOD} />}
        {mark === 'yours' && <Text style={{ color: MUTED, fontSize: 11, fontWeight: '800' }}>YOU</Text>}
        <View style={{ flex: 1 }} />
        <Text style={{ color: '#FFF', fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{count}</Text>
        <Text style={{ color: MUTED, fontSize: 12, width: 38, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{p}%</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: LINE, overflow: 'hidden' }}>
        <View style={{ width: `${p}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
      </View>
    </View>
  );
}

// ───────────────────────── viewer ─────────────────────────

export function PromptViewerCard({
  roomId, live, results, readOnly,
}: {
  roomId: string;
  live: PublicPrompt | null;
  results: Record<string, { counts: number[]; answered: number }>;
  readOnly?: boolean;
}) {
  const [p, setP] = useState<PublicPrompt | null>(null);
  const [mine, setMine] = useState<number[] | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [hiddenId, setHiddenId] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const endAt = useRef<number | null>(null);
  const seen = useRef<string | null>(null);

  const adopt = useCallback((next: PublicPrompt, myChoices: number[] | null) => {
    setP(next);
    setMine(myChoices);
    setPicked(myChoices ?? []);
    setErr('');
    endAt.current = next.status === 'OPEN' && next.remainingSec != null ? Date.now() + next.remainingSec * 1000 : null;
    setLeft(next.status === 'OPEN' ? next.remainingSec : null);
    if (next.status === 'OPEN' && seen.current !== next.id) {
      seen.current = next.id;
      viewPrompt(next.id).catch(() => {});
    }
  }, []);

  // Joined late? Pick up whatever is open right now.
  useEffect(() => {
    let alive = true;
    getActivePrompt(roomId).then((r) => { if (alive && r.prompt) adopt(r.prompt, r.mine ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [roomId, adopt]);

  useEffect(() => {
    if (!live) return;
    if (live.id !== p?.id) adopt(live, null);
    else setP((cur) => (cur ? { ...cur, ...live } : live));
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!p || p.status !== 'OPEN' || endAt.current == null) return;
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil(((endAt.current as number) - Date.now()) / 1000))), 500);
    return () => clearInterval(t);
  }, [p?.id, p?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // A closed question stays up for a moment so the result can be read.
  useEffect(() => {
    if (p?.status !== 'CLOSED') return;
    const id = p.id;
    const t = setTimeout(() => setHiddenId((h) => h ?? id), 14000);
    return () => clearTimeout(t);
  }, [p?.id, p?.status]);

  const anim = useEnter(!!p && hiddenId !== p.id);
  if (!p || hiddenId === p.id) return null;
  const open = p.status === 'OPEN';
  const res = results[p.id];
  const answered = mine !== null;
  const canAnswer = open && !readOnly && (!answered || p.allowChange);

  const submit = async (choices: number[]) => {
    if (busy || !canAnswer || choices.length === 0) return;
    setBusy(true); setErr('');
    try {
      await respondPrompt(p.id, choices);
      setMine(choices); setPicked(choices);
    } catch (e: any) { setErr(e?.message || 'Could not send your answer'); }
    setBusy(false);
  };
  const tap = (i: number) => {
    if (!canAnswer) return;
    if (p.kind === 'SINGLE') { setPicked([i]); submit([i]); }
    else setPicked((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]));
  };

  const showNumbers = !!res && (p.showResults === 'LIVE' ? answered || !open : p.showResults === 'AFTER' ? !open : false);
  const total = res?.answered ?? 0;
  const iWasRight = p.hasCorrect && p.correctIndexes && mine
    ? mine.length === p.correctIndexes.length && mine.every((i) => p.correctIndexes!.includes(i)) : null;

  return (
    <Animated.View style={[{ position: 'absolute', left: 12, right: 12, bottom: 150, zIndex: 40, borderRadius: 22, padding: 16, gap: 12, backgroundColor: 'rgba(20,17,32,0.97)', borderWidth: 1, borderColor: open ? ACCENT : LINE }, anim]} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: open ? ACCENT : LINE, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 }}>
          <Ionicons name="help-circle" size={14} color="#FFF" />
          <Text style={{ color: '#FFF', fontSize: 11, fontWeight: '900', letterSpacing: 0.6 }}>{open ? 'QUESTION' : 'CLOSED'}</Text>
        </View>
        {open && left != null && <Text style={{ color: left <= 5 ? WARN : MUTED, fontWeight: '800', fontSize: 13, fontVariant: ['tabular-nums'] }}>{left}s left</Text>}
        <View style={{ flex: 1 }} />
        <TouchableOpacity onPress={() => setHiddenId(p.id)} accessibilityLabel={open ? 'Not now' : 'Close'} hitSlop={10}>
          <Ionicons name="close" size={20} color={MUTED} />
        </TouchableOpacity>
      </View>

      <Text style={{ color: '#FFF', fontSize: 18, fontWeight: '800', lineHeight: 24 }}>{p.question}</Text>
      {p.kind === 'MULTI' && open && <Text style={{ color: MUTED, fontSize: 12 }}>Pick all that apply</Text>}

      <View style={{ gap: 8 }}>
        {p.options.map((o, i) => {
          const isPicked = picked.includes(i);
          const right = !open && p.correctIndexes?.includes(i);
          const wrong = !open && isPicked && p.hasCorrect && !right;
          if (showNumbers) {
            return (
              <Bar key={i} label={o} count={res.counts[i] ?? 0} of={Math.max(total, 1)}
                color={right ? GOOD : isPicked ? ACCENT : 'rgba(255,255,255,0.35)'}
                mark={right ? 'right' : isPicked ? 'yours' : null} strong={isPicked} />
            );
          }
          return (
            <TouchableOpacity
              key={i}
              onPress={() => tap(i)}
              disabled={!canAnswer || busy}
              accessibilityRole={p.kind === 'SINGLE' ? 'radio' : 'checkbox'}
              accessibilityState={{ selected: isPicked, disabled: !canAnswer }}
              activeOpacity={0.75}
              style={{ minHeight: 48, borderRadius: 14, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: right ? GOOD : wrong ? BAD : isPicked ? ACCENT : LINE, backgroundColor: isPicked ? 'rgba(124,92,255,0.22)' : 'rgba(255,255,255,0.05)', opacity: canAnswer || isPicked ? 1 : 0.7 }}
            >
              <Ionicons name={p.kind === 'SINGLE' ? (isPicked ? 'radio-button-on' : 'radio-button-off') : (isPicked ? 'checkbox' : 'square-outline')} size={20} color={isPicked ? '#FFF' : MUTED} />
              <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '700', flex: 1 }}>{o}</Text>
              {right && <Ionicons name="checkmark-circle" size={20} color={GOOD} />}
            </TouchableOpacity>
          );
        })}
      </View>

      {p.kind === 'MULTI' && canAnswer && (
        <TouchableOpacity onPress={() => submit(picked)} disabled={picked.length === 0 || busy} style={{ height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', opacity: picked.length ? 1 : 0.45 }}>
          {busy ? <ActivityIndicator color={INK} /> : <Text style={{ color: INK, fontWeight: '900', fontSize: 15 }}>{answered ? 'Update answer' : 'Send answer'}</Text>}
        </TouchableOpacity>
      )}

      {!!err && <Text style={{ color: '#ff9aa8', fontSize: 13, fontWeight: '700' }}>{err}</Text>}
      {open && answered && !showNumbers && <Text style={{ color: GOOD, fontWeight: '800', fontSize: 13 }}>Answer sent{p.allowChange ? ' · tap another to change it' : ''}</Text>}
      {open && p.showResults === 'HOST' && answered && <Text style={{ color: MUTED, fontSize: 12 }}>Only the host sees the numbers.</Text>}
      {!open && !answered && <Text style={{ color: MUTED, fontSize: 13 }}>This question has closed.</Text>}
      {!open && iWasRight !== null && <Text style={{ color: iWasRight ? GOOD : BAD, fontWeight: '900', fontSize: 15 }}>{iWasRight ? 'You got it right' : 'Not quite'}</Text>}
      {showNumbers && <Text style={{ color: MUTED, fontSize: 12 }}>{total} {total === 1 ? 'person' : 'people'} answered</Text>}
    </Animated.View>
  );
}

// ───────────────────────── host ─────────────────────────

const TIME_CHOICES: { label: string; v: number | null }[] = [
  { label: 'No limit', v: null }, { label: '30 sec', v: 30 }, { label: '1 min', v: 60 }, { label: '2 min', v: 120 }, { label: '5 min', v: 300 },
];
const SHOW_CHOICES: { label: string; v: PromptShow; hint: string }[] = [
  { label: 'While it is open', v: 'LIVE', hint: 'Viewers watch the numbers move once they answer' },
  { label: 'When it closes', v: 'AFTER', hint: 'Numbers appear after you close it' },
  { label: 'Only me', v: 'HOST', hint: 'Viewers never see the numbers' },
];
const EMPTY: PromptDraft = { question: '', kind: 'SINGLE', options: ['Yes', 'No'], correctIndexes: [], timeLimitSec: null, showResults: 'LIVE', allowChange: false, fireAtMin: null };

function Chip({ label, on, onPress, color = '#FFF' }: { label: string; on: boolean; onPress: () => void; color?: string }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityState={{ selected: on }} style={{ paddingHorizontal: 12, minHeight: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color : 'rgba(255,255,255,0.10)' }}>
      <Text style={{ color: on ? INK : '#FFF', fontWeight: '800', fontSize: 12 }}>{label}</Text>
    </TouchableOpacity>
  );
}
const Label = ({ children }: { children: string }) => (
  <Text style={{ color: MUTED, fontSize: 11, fontWeight: '900', letterSpacing: 0.7, marginTop: 4 }}>{children.toUpperCase()}</Text>
);

function StatBlock({ p, s }: { p: HostPrompt; s: PromptStats }) {
  const cells: [string, number, string][] = [
    ['There', s.audience, '#FFF'], ['Opened', s.opened, '#9fd3ff'], ['Answered', s.answered, GOOD],
    ['Ignored', s.ignored, WARN], ['Never opened', s.notOpened, MUTED],
  ];
  return (
    <View style={{ gap: 10, padding: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {cells.map(([l, n, c]) => (
          <View key={l} style={{ flexGrow: 1, minWidth: 58, alignItems: 'center', paddingVertical: 6 }}>
            <Text style={{ color: c, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{n}</Text>
            <Text style={{ color: MUTED, fontSize: 11, fontWeight: '700' }}>{l}</Text>
          </View>
        ))}
      </View>
      <View style={{ gap: 8 }}>
        {p.options.map((o, i) => (
          <Bar key={i} label={o} count={s.counts[i] ?? 0} of={Math.max(s.audience, s.answered, 1)}
            color={p.correctIndexes.includes(i) ? GOOD : ACCENT} mark={p.correctIndexes.includes(i) ? 'right' : null} />
        ))}
      </View>
      <Text style={{ color: MUTED, fontSize: 11 }}>Percentages are of everyone who was in the live.</Text>
      {s.correct !== null && <Text style={{ color: GOOD, fontWeight: '800', fontSize: 13 }}>{s.correct} of {s.answered} got it fully right</Text>}
    </View>
  );
}

function DraftForm({ initial, onCancel, onSave }: { initial: PromptDraft; onCancel: () => void; onSave: (d: PromptDraft) => Promise<string | null> }) {
  const [d, setD] = useState<PromptDraft>(initial);
  const [timed, setTimed] = useState(initial.fireAtMin !== null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<PromptDraft>) => { setD((cur) => ({ ...cur, ...patch })); setErr(''); };
  const setOption = (i: number, v: string) => set({ options: d.options.map((o, k) => (k === i ? v : o)) });
  const removeOption = (i: number) => set({
    options: d.options.filter((_, k) => k !== i),
    correctIndexes: d.correctIndexes.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c)),
  });
  const toggleRight = (i: number) => {
    const has = d.correctIndexes.includes(i);
    set({ correctIndexes: d.kind === 'SINGLE' ? (has ? [] : [i]) : has ? d.correctIndexes.filter((c) => c !== i) : [...d.correctIndexes, i] });
  };
  const changeKind = (kind: PromptKind) => set({ kind, correctIndexes: kind === 'SINGLE' ? d.correctIndexes.slice(0, 1) : d.correctIndexes });
  const minute = d.fireAtMin ?? 0;
  const hasRight = d.correctIndexes.length > 0;

  const save = async () => {
    setBusy(true);
    const e = await onSave({ ...d, question: d.question.trim(), options: d.options.map((o) => o.trim()), fireAtMin: timed ? minute : null });
    setBusy(false);
    if (e) setErr(e);
  };

  return (
    <View style={{ gap: 8, padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)' }}>
      <Label>Question</Label>
      <TextInput value={d.question} onChangeText={(v) => set({ question: v })} placeholder="e.g. Did you enjoy the first hour?" placeholderTextColor="rgba(255,255,255,0.4)" maxLength={200} multiline
        style={{ minHeight: 46, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: '#FFF', fontSize: 15, backgroundColor: 'rgba(255,255,255,0.08)' }} />

      <Label>Answers</Label>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        <Chip label="Yes / No" on={d.options.length === 2 && d.options[0] === 'Yes' && d.options[1] === 'No'} onPress={() => set({ options: ['Yes', 'No'], correctIndexes: [] })} />
        <Chip label="Agree / Disagree" on={d.options[0] === 'Agree'} onPress={() => set({ options: ['Agree', 'Disagree', 'Not sure'], correctIndexes: [] })} />
        <Chip label="1 to 5" on={d.options[0] === '1'} onPress={() => set({ options: ['1', '2', '3', '4', '5'], correctIndexes: [] })} />
      </View>
      {d.options.map((o, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TouchableOpacity onPress={() => toggleRight(i)} accessibilityLabel={d.correctIndexes.includes(i) ? 'Marked as a right answer' : 'Mark as a right answer'} hitSlop={6}>
            <Ionicons name={d.correctIndexes.includes(i) ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={d.correctIndexes.includes(i) ? GOOD : MUTED} />
          </TouchableOpacity>
          <TextInput value={o} onChangeText={(v) => setOption(i, v)} placeholder={`Answer ${i + 1}`} placeholderTextColor="rgba(255,255,255,0.4)" maxLength={60}
            style={{ flex: 1, height: 42, borderRadius: 12, paddingHorizontal: 12, color: '#FFF', fontSize: 15, backgroundColor: 'rgba(255,255,255,0.08)' }} />
          {d.options.length > 2 && (
            <TouchableOpacity onPress={() => removeOption(i)} accessibilityLabel={`Remove answer ${i + 1}`} hitSlop={8}><Ionicons name="close-circle" size={22} color={MUTED} /></TouchableOpacity>
          )}
        </View>
      ))}
      {d.options.length < 8 && (
        <TouchableOpacity onPress={() => set({ options: [...d.options, ''] })} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}>
          <Ionicons name="add-circle" size={20} color="#9fd3ff" /><Text style={{ color: '#9fd3ff', fontWeight: '800', fontSize: 13 }}>Add an answer</Text>
        </TouchableOpacity>
      )}
      <Text style={{ color: MUTED, fontSize: 12 }}>{hasRight ? 'Ticked answers are the right ones. Viewers learn them when it closes.' : 'Tap a circle to mark right answers. Leave them empty for an opinion question.'}</Text>

      <Label>Viewers pick</Label>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Chip label="One answer" on={d.kind === 'SINGLE'} onPress={() => changeKind('SINGLE')} />
        <Chip label="Many answers" on={d.kind === 'MULTI'} onPress={() => changeKind('MULTI')} />
      </View>

      <Label>Time to answer</Label>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {TIME_CHOICES.map((t) => <Chip key={t.label} label={t.label} on={d.timeLimitSec === t.v} onPress={() => set({ timeLimitSec: t.v })} />)}
      </View>

      <Label>Who sees the numbers</Label>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {SHOW_CHOICES.map((s) => <Chip key={s.v} label={s.label} on={d.showResults === s.v} onPress={() => set({ showResults: s.v })} />)}
      </View>
      <Text style={{ color: MUTED, fontSize: 12 }}>{SHOW_CHOICES.find((s) => s.v === d.showResults)?.hint}. You always see everything.</Text>

      <TouchableOpacity onPress={() => set({ allowChange: !d.allowChange })} accessibilityRole="switch" accessibilityState={{ checked: d.allowChange }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
        <Ionicons name={d.allowChange ? 'toggle' : 'toggle-outline'} size={34} color={d.allowChange ? GOOD : MUTED} />
        <Text style={{ color: '#FFF', fontSize: 14, fontWeight: '700', flex: 1 }}>Let viewers change their answer</Text>
      </TouchableOpacity>

      <Label>When it opens</Label>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Chip label="I'll open it" on={!timed} onPress={() => { setTimed(false); setErr(''); }} />
        <Chip label="At a set time" on={timed} onPress={() => { setTimed(true); if (d.fireAtMin === null) set({ fireAtMin: 15 }); }} />
      </View>
      {timed && (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TouchableOpacity onPress={() => set({ fireAtMin: Math.max(0, minute - 5) })} accessibilityLabel="Earlier" style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="remove" size={20} color="#FFF" /></TouchableOpacity>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={{ color: '#FFF', fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{minute === 0 ? 'Right away' : minute >= 60 ? `${Math.floor(minute / 60)} h ${minute % 60 ? `${minute % 60} min` : ''}` : `${minute} min`}</Text>
              <Text style={{ color: MUTED, fontSize: 12 }}>{minute === 0 ? 'as soon as you go live' : 'after you go live'}</Text>
            </View>
            <TouchableOpacity onPress={() => set({ fireAtMin: Math.min(720, minute + 5) })} accessibilityLabel="Later" style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="add" size={20} color="#FFF" /></TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {[0, 15, 30, 60, 90].map((m) => <Chip key={m} label={m === 0 ? 'Start' : m >= 60 ? `${m / 60 === 1 ? '1 hour' : '1.5 hours'}` : `${m} min`} on={minute === m} onPress={() => set({ fireAtMin: m })} />)}
          </View>
        </View>
      )}

      {!!err && <Text style={{ color: '#ff9aa8', fontSize: 13, fontWeight: '700' }}>{err}</Text>}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        <TouchableOpacity onPress={onCancel} style={{ flex: 1, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}><Text style={{ color: '#FFF', fontWeight: '800' }}>Cancel</Text></TouchableOpacity>
        <TouchableOpacity onPress={save} disabled={busy} style={{ flex: 2, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF' }}>
          {busy ? <ActivityIndicator color={INK} /> : <Text style={{ color: INK, fontWeight: '900' }}>Save question</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const statusColor = (s: string) => (s === 'OPEN' ? GOOD : s === 'CLOSED' ? MUTED : WARN);
const whenText = (p: HostPrompt) => (p.status === 'DRAFT' ? (p.fireAtMin === null ? 'You open it' : p.fireAtMin === 0 ? 'Opens when you go live' : `Opens at ${p.fireAtMin >= 60 ? `${Math.floor(p.fireAtMin / 60)} h ${p.fireAtMin % 60 ? p.fireAtMin % 60 + ' min' : ''}` : `${p.fireAtMin} min`}`) : p.status === 'OPEN' ? 'Open now' : 'Closed');

export function HostPromptsPanel({
  roomId, live, stats, startOpen,
}: { roomId: string; live: PublicPrompt | null; stats: Record<string, PromptStats>; startOpen?: boolean }) {
  const [open, setOpen] = useState(!!startOpen);
  const [list, setList] = useState<HostPrompt[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<'new' | string | null>(null);
  const [note, setNote] = useState('');
  const [working, setWorking] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setList(await listPrompts(roomId)); setNote(''); } catch (e: any) { setNote(e?.message || 'Could not load your questions'); }
    setLoading(false);
  }, [roomId]);

  useEffect(() => { load(); }, [load]);
  // Something opened or closed (by us or by its timer): refresh.
  useEffect(() => { if (live) load(); }, [live?.id, live?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setWorking(id); setNote('');
    try { await fn(); await load(); } catch (e: any) { setNote(e?.message || 'Something went wrong'); }
    setWorking(null);
  };

  const openCount = list.filter((p) => p.status === 'OPEN').length;
  const editingItem = editing && editing !== 'new' ? list.find((p) => p.id === editing) : null;
  const initial: PromptDraft = editingItem
    ? { question: editingItem.question, kind: editingItem.kind, options: editingItem.options, correctIndexes: editingItem.correctIndexes, timeLimitSec: editingItem.timeLimitSec, showResults: editingItem.showResults, allowChange: editingItem.allowChange, fireAtMin: editingItem.fireAtMin }
    : EMPTY;

  const save = async (d: PromptDraft): Promise<string | null> => {
    try {
      if (editingItem) await updatePrompt(editingItem.id, d); else await createPrompt(roomId, d);
      setEditing(null); await load();
      return null;
    } catch (e: any) { return e?.message || 'Could not save that question'; }
  };

  return (
    <View style={{ backgroundColor: 'rgba(14,13,20,0.92)', borderRadius: 18, borderWidth: 1, borderColor: LINE, overflow: 'hidden' }}>
      <TouchableOpacity onPress={() => setOpen((o) => !o)} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 }}>
        <Ionicons name="help-circle" size={20} color="#FFF" />
        <Text style={{ flex: 1, color: '#FFF', fontSize: 14, fontWeight: '800' }}>Questions for viewers</Text>
        {openCount > 0 && <View style={{ backgroundColor: GOOD, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: INK, fontSize: 11, fontWeight: '900' }}>OPEN</Text></View>}
        <Text style={{ color: MUTED, fontSize: 12, fontWeight: '700' }}>{list.length}</Text>
        <Ionicons name={open ? 'chevron-down' : 'chevron-up'} size={18} color={MUTED} />
      </TouchableOpacity>

      {open && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 10 }}>
          {editing ? (
            <DraftForm key={editing} initial={initial} onCancel={() => setEditing(null)} onSave={save} />
          ) : (
            <>
              <TouchableOpacity onPress={() => setEditing('new')} style={{ height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: '#FFF' }}>
                <Ionicons name="add" size={20} color={INK} /><Text style={{ color: INK, fontWeight: '900' }}>New question</Text>
              </TouchableOpacity>
              {loading && <ActivityIndicator color="#FFF" />}
              {!loading && list.length === 0 && (
                <Text style={{ color: MUTED, fontSize: 13, textAlign: 'center', lineHeight: 19, paddingVertical: 6 }}>
                  Prepare Yes/No or multiple-choice questions now. Open them yourself, or set a time such as 1 hour in, and read how many answered what.
                </Text>
              )}
              {list.map((p) => {
                const s = stats[p.id] ?? p.stats;
                return (
                  <View key={p.id} style={{ gap: 8, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: p.status === 'OPEN' ? 1.5 : 0, borderColor: GOOD }}>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800' }}>{p.question}</Text>
                        <Text style={{ color: statusColor(p.status), fontSize: 12, fontWeight: '800' }}>{whenText(p)}{p.timeLimitSec ? ` · ${p.timeLimitSec >= 60 ? p.timeLimitSec / 60 + ' min' : p.timeLimitSec + ' sec'} to answer` : ''}</Text>
                      </View>
                    </View>
                    {p.status === 'DRAFT' && (
                      <Text style={{ color: MUTED, fontSize: 13 }}>{p.options.join('  ·  ')}</Text>
                    )}
                    {p.status !== 'DRAFT' && s && <StatBlock p={p} s={s} />}
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      {p.status === 'DRAFT' && (
                        <>
                          <TouchableOpacity disabled={working === p.id} onPress={() => act(p.id, () => openPrompt(p.id))} style={{ paddingHorizontal: 16, height: 38, borderRadius: 19, backgroundColor: GOOD, alignItems: 'center', justifyContent: 'center' }}>
                            {working === p.id ? <ActivityIndicator color={INK} /> : <Text style={{ color: INK, fontWeight: '900', fontSize: 13 }}>Open now</Text>}
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => setEditing(p.id)} style={{ paddingHorizontal: 14, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>Edit</Text></TouchableOpacity>
                          <TouchableOpacity onPress={() => act(p.id, () => deletePrompt(p.id))} accessibilityLabel="Delete question" style={{ paddingHorizontal: 14, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,122,138,0.16)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: BAD, fontWeight: '800', fontSize: 13 }}>Delete</Text></TouchableOpacity>
                        </>
                      )}
                      {p.status === 'OPEN' && (
                        <TouchableOpacity disabled={working === p.id} onPress={() => act(p.id, () => closePrompt(p.id))} style={{ paddingHorizontal: 18, height: 38, borderRadius: 19, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center' }}>
                          {working === p.id ? <ActivityIndicator color={INK} /> : <Text style={{ color: INK, fontWeight: '900', fontSize: 13 }}>Close and show result</Text>}
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
              {!!note && <Text style={{ color: '#ff9aa8', fontSize: 13, fontWeight: '700' }}>{note}</Text>}
            </>
          )}
        </View>
      )}
    </View>
  );
}
