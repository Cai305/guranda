import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { getWcType, WcTypeDef } from '../../config/watercooler';
import { setLiveState, sendLiveSignal } from '../../data/platformApi';
import type { WcSignal } from '../../live/useLiveSocket';

// Per-type live controls from the Watercooler design, one set for each side:
//   WcStaffPanel   — host and moderators: the queue of what viewers send in
//                    (questions, song requests, hands up...) and what to do
//                    with each, plus the type's own tools (slides, offer...).
//   WcViewerPanel  — viewers: what is happening now, and how to take part.
// Everything shared goes through /live/rooms/:id/wc-state (staff only writes);
// everything viewers send goes through /wc-signal (staff only reads).

function useStyles() {
  return useThemedStyles(({ RADIUS }) => ({
    card: {
      backgroundColor: 'rgba(14,13,20,0.92)',
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.10)',
      overflow: 'hidden',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
    headIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    headTitle: { flex: 1, color: '#FFF', fontSize: 14, fontWeight: '800' },
    badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
    badgeText: { fontSize: 12, fontWeight: '800' },
    body: { paddingHorizontal: 14, paddingBottom: 14, gap: 10 },
    nowRow: {
      flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: RADIUS.md,
      borderWidth: 1,
    },
    nowLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
    nowText: { color: '#FFF', fontSize: 14, fontWeight: '700', marginTop: 2 },
    link: { fontSize: 13, fontWeight: '800' },
    sectionLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
    item: { backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: RADIUS.md, padding: 10, gap: 8 },
    itemName: { color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '700' },
    itemText: { color: '#FFF', fontSize: 14, fontWeight: '600', lineHeight: 19 },
    itemActions: { flexDirection: 'row', gap: 8 },
    btn: { paddingHorizontal: 14, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
    btnText: { fontSize: 13, fontWeight: '800' },
    ghost: { backgroundColor: 'rgba(255,255,255,0.10)' },
    ghostText: { color: '#FFF' },
    empty: { color: 'rgba(255,255,255,0.55)', fontSize: 13, textAlign: 'center', paddingVertical: 10 },
    input: {
      flex: 1, height: 42, borderRadius: 21, paddingHorizontal: 14, color: '#FFF',
      backgroundColor: 'rgba(255,255,255,0.08)', fontSize: 14,
    },
    inputRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    toast: { color: '#FFF', fontSize: 13, fontWeight: '700', textAlign: 'center', paddingVertical: 4 },
    undo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: RADIUS.md, backgroundColor: 'rgba(255,255,255,0.08)' },
    pausedBar: { backgroundColor: '#b5122c', padding: 10, borderRadius: RADIUS.md },
    pausedText: { color: '#FFF', fontWeight: '800', fontSize: 13, textAlign: 'center' },
  }));
}

function Chip({ def, label }: { def: WcTypeDef; label: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.badge, { backgroundColor: def.tint }]}>
      <Text style={[styles.badgeText, { color: '#1a1226' }]}>{label}</Text>
    </View>
  );
}

// ───────────────────────────── staff ─────────────────────────────

interface StaffProps {
  roomId: string;
  liveType?: string | null;
  role: 'host' | 'mod';
  wcState: Record<string, any>;
  signals: WcSignal[];
  onDismiss: (id: string) => void;
  startOpen?: boolean;
}

export function WcStaffPanel({ roomId, liveType, role, wcState, signals, onDismiss, startOpen }: StaffProps) {
  const def = getWcType(liveType);
  const styles = useStyles();
  const [open, setOpen] = useState(!!startOpen);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [lastSkipped, setLastSkipped] = useState<WcSignal | null>(null);
  const [draft, setDraft] = useState('');
  const [draft2, setDraft2] = useState('');
  const toastTimer = useRef<any>(null);

  if (!def) return null;

  const say = (m: string) => {
    setToast(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3500);
  };

  const patch = async (p: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    try {
      await setLiveState(roomId, p);
      if (ok) say(ok);
    } catch (e: any) {
      say(e?.message || 'Could not do that');
    } finally {
      setBusy(false);
    }
  };

  const queueKind = def.viewerAction?.kind;
  const queue = signals.filter((s) => s.kind === queueKind && !skippedIds.includes(s.id));
  const cues = signals.filter((s) => s.kind === 'cue');
  const current = wcState[def.stateKey] as { name?: string; text?: string } | string | undefined;
  const currentText = typeof current === 'string' ? current : current?.text || current?.name;
  const slide = (wcState.slide as { n: number; title?: string }) || { n: 1, title: '' };
  const paused = !!wcState.paused;

  const act = async (s: WcSignal) => {
    await patch({ [def.stateKey]: { id: s.id, name: s.from.name, text: s.data?.text || s.data?.song || '' } }, `${def.stateLabel}: ${s.from.name}`);
    onDismiss(s.id);
  };
  const skip = (s: WcSignal) => {
    setSkippedIds((ids) => [...ids, s.id]);
    setLastSkipped(s);
  };

  const count = queue.length + cues.length;
  const tint = def.tint;

  return (
    <View style={styles.card}>
      <TouchableOpacity style={styles.head} onPress={() => setOpen((o) => !o)} activeOpacity={0.8}>
        <View style={[styles.headIcon, { backgroundColor: tint }]}>
          <Ionicons name={def.icon as any} size={16} color="#1a1226" />
        </View>
        <Text style={styles.headTitle}>{role === 'mod' ? `${def.name} · moderating` : def.name}</Text>
        {count > 0 && <Chip def={def} label={String(count)} />}
        <Ionicons name={open ? 'chevron-down' : 'chevron-up'} size={18} color="rgba(255,255,255,0.7)" />
      </TouchableOpacity>

      {open && (
        <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {paused && (
            <View style={styles.pausedBar}><Text style={styles.pausedText}>Paused. Viewers see "Back in a moment".</Text></View>
          )}

          {currentText ? (
            <View style={[styles.nowRow, { borderColor: tint + '88', backgroundColor: tint + '1f' }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.nowLabel, { color: tint }]}>{def.stateLabel}</Text>
                <Text style={styles.nowText} numberOfLines={2}>{currentText}</Text>
              </View>
              <TouchableOpacity onPress={() => patch({ [def.stateKey]: null })}>
                <Text style={[styles.link, { color: tint }]}>{def.id === 'qa' || def.id === 'chat' ? 'Mark as answered' : 'Clear'}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* ── type-specific tools ── */}
          {def.id === 'class' && (
            <View style={{ gap: 8 }}>
              <Text style={styles.sectionLabel}>Slide {slide.n}</Text>
              <View style={styles.inputRow}>
                <TextInput
                  style={styles.input}
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={slide.title || 'Title shown to the class'}
                  placeholderTextColor="rgba(255,255,255,0.4)"
                />
                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: tint }]}
                  disabled={busy}
                  onPress={async () => { await patch({ slide: { n: slide.n, title: draft.trim() } }); setDraft(''); }}
                >
                  <Text style={[styles.btnText, { color: '#1a1226' }]}>Show</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.itemActions}>
                <TouchableOpacity style={[styles.btn, styles.ghost]} disabled={slide.n <= 1 || busy} onPress={() => patch({ slide: { n: slide.n - 1, title: '' } })}>
                  <Text style={[styles.btnText, styles.ghostText]}>Back</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, { backgroundColor: tint }]} disabled={busy} onPress={() => patch({ slide: { n: slide.n + 1, title: '' } })}>
                  <Text style={[styles.btnText, { color: '#1a1226' }]}>Next slide</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {def.id === 'shop' && (
            <View style={{ gap: 8 }}>
              <Text style={styles.sectionLabel}>On show now</Text>
              <View style={styles.inputRow}>
                <TextInput style={styles.input} value={draft} onChangeText={setDraft} placeholder="Item" placeholderTextColor="rgba(255,255,255,0.4)" />
                <TextInput style={[styles.input, { flex: 0, width: 96 }]} value={draft2} onChangeText={setDraft2} placeholder="Price" placeholderTextColor="rgba(255,255,255,0.4)" />
              </View>
              <View style={styles.itemActions}>
                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: tint, opacity: draft.trim() ? 1 : 0.5 }]}
                  disabled={!draft.trim() || busy}
                  onPress={async () => { await patch({ offer: { name: draft.trim().slice(0, 80), price: draft2.trim().slice(0, 20) } }, 'Showing to viewers'); setDraft(''); setDraft2(''); }}
                >
                  <Text style={[styles.btnText, { color: '#1a1226' }]}>Show to viewers</Text>
                </TouchableOpacity>
                {wcState.offer ? (
                  <TouchableOpacity style={[styles.btn, styles.ghost]} onPress={() => patch({ offer: null })}>
                    <Text style={[styles.btnText, styles.ghostText]}>Take down</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          )}

          {def.id === 'music' && (
            <View style={{ gap: 8 }}>
              <Text style={styles.sectionLabel}>Now playing</Text>
              <View style={styles.inputRow}>
                <TextInput style={styles.input} value={draft} onChangeText={setDraft} placeholder="Song title" placeholderTextColor="rgba(255,255,255,0.4)" />
                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: tint, opacity: draft.trim() ? 1 : 0.5 }]}
                  disabled={!draft.trim() || busy}
                  onPress={async () => { await patch({ nowPlaying: { name: 'You', text: draft.trim().slice(0, 100) } }); setDraft(''); }}
                >
                  <Text style={[styles.btnText, { color: '#1a1226' }]}>Set</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {def.id === 'game' && (
            <View style={styles.itemActions}>
              <TouchableOpacity style={[styles.btn, paused ? { backgroundColor: tint } : styles.ghost]} disabled={busy} onPress={() => patch({ paused: !paused })}>
                <Ionicons name={paused ? 'play' : 'pause'} size={14} color={paused ? '#1a1226' : '#FFF'} />
                <Text style={[styles.btnText, paused ? { color: '#1a1226' } : styles.ghostText]}>{paused ? 'Resume' : 'Pause for a moment'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.ghost]} disabled={busy} onPress={() => patch({ clips: (Number(wcState.clips) || 0) + 1 }, 'Clip saved')}>
                <Ionicons name="film" size={14} color="#FFF" />
                <Text style={[styles.btnText, styles.ghostText]}>Clip{Number(wcState.clips) ? ` (${wcState.clips})` : ''}</Text>
              </TouchableOpacity>
            </View>
          )}

          {def.id === 'audio' && (
            <View style={styles.itemActions}>
              <TouchableOpacity style={[styles.btn, wcState.handsLocked ? { backgroundColor: tint } : styles.ghost]} disabled={busy} onPress={() => patch({ handsLocked: !wcState.handsLocked })}>
                <Ionicons name={wcState.handsLocked ? 'lock-closed' : 'hand-left'} size={14} color={wcState.handsLocked ? '#1a1226' : '#FFF'} />
                <Text style={[styles.btnText, wcState.handsLocked ? { color: '#1a1226' } : styles.ghostText]}>{wcState.handsLocked ? 'Hands are locked' : 'Lock hands'}</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ── the queue ── */}
          <Text style={styles.sectionLabel}>{def.queueTitle}{queue.length ? ` · ${queue.length}` : ''}</Text>
          {queue.length === 0 ? (
            <Text style={styles.empty}>{def.queueEmpty}. New ones appear here as viewers send them.</Text>
          ) : (
            queue.map((s, i) => (
              <View key={s.id} style={styles.item}>
                <Text style={styles.itemName}>{s.from.name}</Text>
                {!!(s.data?.text || s.data?.song) && <Text style={styles.itemText}>{s.data.text || s.data.song}</Text>}
                <View style={styles.itemActions}>
                  <TouchableOpacity style={[styles.btn, { backgroundColor: tint, opacity: i === 0 ? 1 : 0.85 }]} disabled={busy} onPress={() => act(s)}>
                    <Text style={[styles.btnText, { color: '#1a1226' }]}>{def.primaryAct}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.btn, styles.ghost]} onPress={() => skip(s)}>
                    <Text style={[styles.btnText, styles.ghostText]}>Skip</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}

          {lastSkipped && (
            <View style={styles.undo}>
              <Text style={{ color: '#FFF', fontSize: 13, fontWeight: '600', flex: 1 }}>Skipped {lastSkipped.from.name}'s {def.viewerAction?.kind === 'song_request' ? 'request' : 'message'}</Text>
              <TouchableOpacity onPress={() => { setSkippedIds((ids) => ids.filter((x) => x !== lastSkipped.id)); setLastSkipped(null); }}>
                <Text style={[styles.link, { color: tint }]}>Undo</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ── notes from moderators (or to the host) ── */}
          {role === 'host' && cues.length > 0 && (
            <View style={{ gap: 8 }}>
              <Text style={styles.sectionLabel}>From your moderators</Text>
              {cues.map((c) => (
                <View key={c.id} style={styles.item}>
                  <Text style={styles.itemName}>{c.from.name}</Text>
                  <Text style={styles.itemText}>{c.data?.text || 'Needs your attention'}</Text>
                  <View style={styles.itemActions}>
                    <TouchableOpacity style={[styles.btn, styles.ghost]} onPress={() => onDismiss(c.id)}>
                      <Text style={[styles.btnText, styles.ghostText]}>Got it</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}

          {role === 'mod' && <CueRow roomId={roomId} say={say} tint={tint} />}

          {!!toast && <Text style={styles.toast}>{toast}</Text>}
        </ScrollView>
      )}
    </View>
  );
}

function CueRow({ roomId, say, tint }: { roomId: string; say: (m: string) => void; tint: string }) {
  const styles = useStyles();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const quick = ['Sound is low', 'Picture is frozen', 'Someone needs help'];
  const send = async (t: string) => {
    if (!t.trim()) return;
    setSending(true);
    try {
      await sendLiveSignal(roomId, 'cue', { text: t.trim().slice(0, 200) });
      setText('');
      say('Sent. Only the host sees this.');
    } catch (e: any) {
      say(e?.message || 'Could not send');
    } finally {
      setSending(false);
    }
  };
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.sectionLabel}>Message the host</Text>
      <View style={[styles.itemActions, { flexWrap: 'wrap' }]}>
        {quick.map((q) => (
          <TouchableOpacity key={q} style={[styles.btn, styles.ghost]} disabled={sending} onPress={() => send(q)}>
            <Text style={[styles.btnText, styles.ghostText]}>{q}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.inputRow}>
        <TextInput style={styles.input} value={text} onChangeText={setText} placeholder="Write a note" placeholderTextColor="rgba(255,255,255,0.4)" />
        <TouchableOpacity style={[styles.btn, { backgroundColor: tint, opacity: text.trim() ? 1 : 0.5 }]} disabled={sending || !text.trim()} onPress={() => send(text)}>
          {sending ? <ActivityIndicator color="#1a1226" /> : <Text style={[styles.btnText, { color: '#1a1226' }]}>Send</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ───────────────────────────── viewer ─────────────────────────────

interface ViewerProps {
  roomId: string;
  liveType?: string | null;
  wcState: Record<string, any>;
  /** Hide the "take part" box (e.g. for the host watching their own live). */
  readOnly?: boolean;
}

export function WcViewerPanel({ roomId, liveType, wcState, readOnly }: ViewerProps) {
  const def = getWcType(liveType);
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');

  if (!def) return null;
  const tint = def.tint;
  const action = def.viewerAction;
  const current = wcState[def.stateKey] as { name?: string; text?: string } | undefined;
  const slide = wcState.slide as { n: number; title?: string } | undefined;
  const offer = wcState.offer as { name: string; price?: string } | undefined;
  const paused = !!wcState.paused;
  const handsLocked = !!wcState.handsLocked;
  const canSend = !!action && !readOnly && !(def.id === 'audio' && handsLocked);

  const send = async () => {
    if (!action) return;
    const needsText = action.kind !== 'hand';
    if (needsText && !text.trim()) return;
    setSending(true);
    setNote('');
    try {
      const body = action.kind === 'song_request' ? { song: text.trim().slice(0, 100), text: text.trim().slice(0, 100) } : { text: text.trim().slice(0, 300) };
      await sendLiveSignal(roomId, action.kind, body);
      setText('');
      setOpen(false);
      setNote(action.sent);
      setTimeout(() => setNote(''), 3500);
    } catch (e: any) {
      setNote(e?.message || 'Could not send that');
    } finally {
      setSending(false);
    }
  };

  const nothingToShow = !paused && !current && !slide && !offer && !note && !canSend;
  if (nothingToShow) return null;

  return (
    <View style={[styles.card, { padding: 12, gap: 10 }]}>
      {paused && (
        <View style={styles.pausedBar}>
          <Text style={styles.pausedText}>Back in a moment</Text>
        </View>
      )}

      {def.id === 'class' && slide && (slide.title || slide.n > 0) ? (
        <View style={[styles.nowRow, { borderColor: tint + '88', backgroundColor: tint + '1f' }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.nowLabel, { color: tint }]}>Slide {slide.n}</Text>
            {!!slide.title && <Text style={styles.nowText}>{slide.title}</Text>}
          </View>
        </View>
      ) : null}

      {def.id === 'shop' && offer ? (
        <View style={[styles.nowRow, { borderColor: tint + '88', backgroundColor: tint + '1f' }]}>
          <Ionicons name="bag-handle" size={18} color={tint} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.nowLabel, { color: tint }]}>On show now</Text>
            <Text style={styles.nowText}>{offer.name}{offer.price ? ` · ${offer.price}` : ''}</Text>
          </View>
        </View>
      ) : null}

      {current && (current.text || current.name) ? (
        <View style={[styles.nowRow, { borderColor: tint + '88', backgroundColor: tint + '1f' }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.nowLabel, { color: tint }]}>{def.stateLabel}</Text>
            <Text style={styles.nowText} numberOfLines={3}>
              {current.text || current.name}
            </Text>
            {!!current.text && !!current.name && current.name !== 'You' && (
              <Text style={[styles.itemName, { marginTop: 2 }]}>from {current.name}</Text>
            )}
          </View>
        </View>
      ) : null}

      {def.id === 'audio' && handsLocked && <Text style={styles.empty}>The host has locked hands for now.</Text>}

      {canSend && !open && (
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: tint, alignSelf: 'flex-start' }]}
          onPress={() => setOpen(true)}
        >
          <Ionicons name={def.icon as any} size={15} color="#1a1226" />
          <Text style={[styles.btnText, { color: '#1a1226' }]}>{action!.label}</Text>
        </TouchableOpacity>
      )}

      {canSend && open && (
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            autoFocus
            value={text}
            onChangeText={setText}
            placeholder={action!.placeholder}
            placeholderTextColor="rgba(255,255,255,0.4)"
            maxLength={300}
            onSubmitEditing={send}
            returnKeyType="send"
          />
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: tint, opacity: sending || (action!.kind !== 'hand' && !text.trim()) ? 0.5 : 1 }]}
            disabled={sending || (action!.kind !== 'hand' && !text.trim())}
            onPress={send}
          >
            {sending ? <ActivityIndicator color="#1a1226" /> : <Text style={[styles.btnText, { color: '#1a1226' }]}>Send</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setOpen(false); setText(''); }}>
            <Ionicons name="close" size={20} color="rgba(255,255,255,0.7)" />
          </TouchableOpacity>
        </View>
      )}

      {!!note && <Text style={styles.toast}>{note}</Text>}
    </View>
  );
}
