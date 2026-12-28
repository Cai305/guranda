import React, { memo, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ChessMoveRecord } from '@mxit2/types';
import { PIECE_IMAGES } from './pieces';
import { formatClock } from './chessKit';

// chess.com's dark palette, so the game screen reads like the real thing.
export const CC = {
  bg: '#302E2B',
  panel: '#262421',
  panel2: '#211F1C',
  line: '#3D3A36',
  text: '#FFFFFF',
  muted: '#A7A6A2',
  green: '#81B64C',
  greenDark: '#5D8C37',
  red: '#E0443E',
  gold: '#F5B301',
};

// ── clock ──────────────────────────────────────────────────────────────────

/** Remaining ms, counting down locally from a snapshot taken at `stamp`. */
export function useLiveMs(baseMs: number, running: boolean, stamp: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [running, baseMs, stamp]);
  return running ? Math.max(0, baseMs - (now - stamp)) : baseMs;
}

export const ClockBox = memo(function ClockBox({
  baseMs, running, stamp, untimed, active, onLowTime,
}: { baseMs: number; running: boolean; stamp: number; untimed: boolean; active: boolean; onLowTime?: () => void }) {
  const ms = useLiveMs(baseMs, running, stamp);
  const low = !untimed && ms < 20_000;
  const critical = !untimed && ms < 10_000;
  const warned = useRef(false);
  useEffect(() => {
    if (!active || untimed) { warned.current = false; return; }
    if (ms < 10_000 && !warned.current) { warned.current = true; onLowTime?.(); }
    if (ms >= 10_000) warned.current = false;
  }, [ms, active, untimed, onLowTime]);

  const bg = active ? (critical ? CC.red : '#FFFFFF') : '#1B1A18';
  const fg = active ? (critical ? '#FFFFFF' : '#1A1A1A') : low ? CC.red : '#C9C8C5';
  return (
    <View style={{ minWidth: 92, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: bg, alignItems: 'flex-end' }}>
      <Text
        accessibilityLabel={untimed ? 'No clock' : `Clock ${formatClock(ms)}`}
        style={{ fontSize: 24, fontWeight: '800', color: fg, fontVariant: ['tabular-nums'], letterSpacing: 0.5 }}
      >
        {formatClock(ms, untimed)}
      </Text>
    </View>
  );
});

// ── player bar ─────────────────────────────────────────────────────────────

export interface PlayerBarProps {
  name: string;
  rating?: number | null;
  provisional?: boolean;
  avatarUrl?: string | null;
  /** Pieces this player has captured, e.g. ['p','p','n'] (they are the opponent's colour). */
  captured: string[];
  capturedColor: 'w' | 'b';
  advantage: number;
  clock: { baseMs: number; running: boolean; stamp: number; untimed: boolean; active: boolean };
  onLowTime?: () => void;
  ratingChange?: number | null;
  offline?: boolean;
  /** Small status text next to the name, e.g. "thinking…". */
  badge?: string;
  /** Replaces the avatar tile (used for bots). */
  avatar?: React.ReactNode;
}

export const PlayerBar = memo(function PlayerBar(p: PlayerBarProps) {
  const initials = (p.name || '?').slice(0, 1).toUpperCase();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, gap: 10 }}>
      {p.avatar ?? (
        <View style={{ width: 40, height: 40, borderRadius: 4, backgroundColor: '#4B4845', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          {p.avatarUrl ? (
            <Image source={{ uri: p.avatarUrl }} style={{ width: 40, height: 40 }} />
          ) : (
            <Text style={{ color: CC.text, fontWeight: '800', fontSize: 18 }}>{initials}</Text>
          )}
        </View>
      )}
      <View style={{ flex: 1, minHeight: 40, justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ color: CC.text, fontWeight: '700', fontSize: 15, flexShrink: 1 }}>{p.name}</Text>
          {p.rating != null && (
            <Text style={{ color: CC.muted, fontSize: 13 }}>({p.rating}{p.provisional ? '?' : ''})</Text>
          )}
          {p.ratingChange != null && p.ratingChange !== 0 && (
            <Text style={{ color: p.ratingChange > 0 ? CC.green : CC.red, fontSize: 13, fontWeight: '800' }}>
              {p.ratingChange > 0 ? `+${p.ratingChange}` : p.ratingChange}
            </Text>
          )}
          {p.offline && <Ionicons name="cloud-offline" size={14} color={CC.muted} />}
          {!!p.badge && <Text style={{ color: CC.green, fontSize: 12, fontWeight: '700' }}>{p.badge}</Text>}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 18, marginTop: 1 }}>
          {p.captured.map((t, i) => (
            <Image
              key={`${t}${i}`}
              source={PIECE_IMAGES[`${p.capturedColor}${t}`]}
              style={{ width: 16, height: 16, marginLeft: i === 0 ? 0 : t === p.captured[i - 1] ? -7 : 1 }}
            />
          ))}
          {p.advantage > 0 && (
            <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '700', marginLeft: 5 }}>+{p.advantage}</Text>
          )}
        </View>
      </View>
      <ClockBox {...p.clock} onLowTime={p.onLowTime} />
    </View>
  );
});

// ── move strip ─────────────────────────────────────────────────────────────

/** One scrolling line of moves under the board; tap a move to look at that position. */
export const MoveStrip = memo(function MoveStrip({
  moves, viewPly, onSelect,
}: { moves: ChessMoveRecord[]; viewPly: number; onSelect: (ply: number) => void }) {
  const scroller = useRef<ScrollView>(null);
  useEffect(() => {
    const t = setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(t);
  }, [moves.length]);

  return (
    <View style={{ height: 36, backgroundColor: CC.panel2, justifyContent: 'center' }}>
      <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', paddingHorizontal: 10, gap: 2 }}>
        {moves.length === 0 && <Text style={{ color: CC.muted, fontSize: 13 }}>Moves will appear here</Text>}
        {moves.map((m, i) => {
          const ply = i + 1;
          const white = i % 2 === 0;
          const selected = viewPly === ply;
          return (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center' }}>
              {white && <Text style={{ color: CC.muted, fontSize: 13, marginRight: 4, marginLeft: i === 0 ? 0 : 8 }}>{Math.floor(i / 2) + 1}.</Text>}
              <TouchableOpacity
                onPress={() => onSelect(ply)}
                accessibilityLabel={`Move ${ply}: ${m.san}`}
                style={{ paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, backgroundColor: selected ? '#4A4743' : 'transparent' }}
              >
                <Text style={{ color: selected ? CC.text : '#D6D5D2', fontSize: 15, fontWeight: selected ? '800' : '600' }}>{m.san}</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
});

/** The full two-column move list with the time each move took. */
export function MoveTable({
  moves, viewPly, onSelect, increment,
}: { moves: ChessMoveRecord[]; viewPly: number; onSelect: (ply: number) => void; increment: number }) {
  const rows: { n: number; w?: ChessMoveRecord; b?: ChessMoveRecord; wi: number }[] = [];
  for (let i = 0; i < moves.length; i += 2) rows.push({ n: i / 2 + 1, w: moves[i], b: moves[i + 1], wi: i });
  const spent = (i: number) => {
    const cur = moves[i]?.clk;
    const prev = i >= 2 ? moves[i - 2]?.clk : null;
    if (cur == null || prev == null) return '';
    const s = Math.max(0, (prev + 0 - cur + increment * 1000) / 1000);
    return s < 10 ? s.toFixed(1) + 's' : Math.round(s) + 's';
  };
  const cell = (m: ChessMoveRecord | undefined, ply: number, i: number) => (
    <TouchableOpacity
      disabled={!m}
      onPress={() => onSelect(ply)}
      style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 8, backgroundColor: viewPly === ply ? '#4A4743' : 'transparent', borderRadius: 4 }}
    >
      <Text style={{ color: CC.text, fontWeight: '700', fontSize: 15 }}>{m?.san ?? ''}</Text>
      <Text style={{ color: CC.muted, fontSize: 12 }}>{m ? spent(i) : ''}</Text>
    </TouchableOpacity>
  );
  return (
    <ScrollView style={{ maxHeight: 360 }}>
      {rows.length === 0 && <Text style={{ color: CC.muted, padding: 16 }}>No moves yet.</Text>}
      {rows.map((r) => (
        <View key={r.n} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ width: 34, textAlign: 'center', color: CC.muted, fontSize: 13 }}>{r.n}</Text>
          {cell(r.w, r.wi + 1, r.wi)}
          {cell(r.b, r.wi + 2, r.wi + 1)}
        </View>
      ))}
    </ScrollView>
  );
}
