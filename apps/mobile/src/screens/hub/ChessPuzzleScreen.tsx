import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chess } from 'chess.js';
import Board, { BoardMove } from '../../components/chess/Board';
import { CC } from '../../components/chess/GameParts';
import { useChessSounds } from '../../components/chess/useChessSounds';
import { BOARD_THEMES, loadBoardThemeId, loadSoundOn } from '../../components/chess/chessKit';
import {
  DEFAULT_STATS, Puzzle, PuzzleStats, PuzzleTheme, THEME_LABEL, applyAttempt, dailyPuzzle, loadPuzzleStats, pickPuzzle,
  puzzleById, savePuzzleStats, todayKey,
} from '../../components/chess/puzzles';

const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion || '');

function soundFor(san: string) {
  if (san.includes('#') || san.includes('+')) return 'check' as const;
  if (san.includes('x')) return 'capture' as const;
  if (san.startsWith('O-O')) return 'castle' as const;
  return 'move' as const;
}

type Phase = 'intro' | 'solve' | 'solved' | 'revealed';

function Btn({ label, icon, onPress, kind = 'gray', disabled }: { label: string; icon?: string; onPress: () => void; kind?: 'green' | 'gray'; disabled?: boolean }) {
  const bg = kind === 'green' ? CC.green : '#4B4845';
  const edge = kind === 'green' ? CC.greenDark : '#3A3835';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={{ flex: 1, minHeight: 48, borderRadius: 8, backgroundColor: bg, borderBottomWidth: 4, borderBottomColor: edge, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 10, opacity: disabled ? 0.45 : 1 }}
    >
      {icon && <Ionicons name={icon as any} size={19} color="#fff" />}
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function ChessPuzzleScreen({ route, navigation }: any) {
  const params = route.params ?? {};
  const theme: PuzzleTheme | 'all' = params.theme ?? 'all';
  const isDaily = !!params.daily;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const sounds = useChessSounds();

  const chessRef = useRef(new Chess());
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const puzzleRef = useRef<Puzzle | null>(null);
  const [stats, setStats] = useState<PuzzleStats>(DEFAULT_STATS);
  const statsRef = useRef<PuzzleStats>(DEFAULT_STATS);
  const [ready, setReady] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [fen, setFen] = useState('');
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [userColor, setUserColor] = useState<'w' | 'b'>('w');
  const [phase, setPhase] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const [busy, setBusy] = useState(true);
  const busyRef = useRef(true);
  const [hint, setHint] = useState<{ from: string; to: string } | null>(null);
  const hintLevel = useRef(0);
  const [failed, setFailed] = useState(false);
  const failedRef = useRef(false);
  const [delta, setDelta] = useState<number | null>(null);
  const [wrongFlash, setWrongFlash] = useState(false);
  const [themeId, setThemeId] = useState('green');
  const plyRef = useRef(1);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(fn, ms);
    timers.current.push(t);
  }, []);
  const clearTimers = useCallback(() => { timers.current.forEach(clearTimeout); timers.current = []; }, []);

  const setPhaseBoth = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  const setBusyBoth = (b: boolean) => { busyRef.current = b; setBusy(b); };

  const persist = useCallback((s: PuzzleStats) => { statsRef.current = s; setStats(s); savePuzzleStats(s); }, []);

  const startPuzzle = useCallback((p: Puzzle) => {
    clearTimers();
    puzzleRef.current = p;
    setPuzzle(p);
    failedRef.current = false;
    setFailed(false);
    setDelta(null);
    setHint(null);
    hintLevel.current = 0;
    setWrongFlash(false);
    setLastMove(null);
    setPhaseBoth('intro');
    setBusyBoth(true);
    const chess = new Chess(p.fen);
    chessRef.current = chess;
    setFen(chess.fen());
    // the player is the side that moves AFTER the opponent's first move
    const peek = new Chess(p.fen);
    try { peek.move({ from: p.moves[0].slice(0, 2), to: p.moves[0].slice(2, 4), promotion: p.moves[0][4] }); } catch { /* bad data */ }
    setUserColor(peek.turn());
    plyRef.current = 1;
    later(() => {
      try {
        const mv = chess.move({ from: p.moves[0].slice(0, 2), to: p.moves[0].slice(2, 4), promotion: p.moves[0][4] });
        setFen(chess.fen());
        setLastMove({ from: mv.from, to: mv.to });
        sounds.play(soundFor(mv.san));
      } catch { /* ignore */ }
      setPhaseBoth('solve');
      setBusyBoth(false);
    }, 700);
  }, [clearTimers, later, sounds]);

  // ── load ───────────────────────────────────────────────────────────────
  useEffect(() => {
    let dead = false;
    loadBoardThemeId().then(setThemeId);
    loadSoundOn().then((on) => sounds.setEnabled(on));
    (async () => {
      const s = await loadPuzzleStats();
      if (dead) return;
      statsRef.current = s; setStats(s);
      let p: Puzzle | null | undefined = null;
      if (params.puzzleId) p = puzzleById(params.puzzleId);
      else if (isDaily) p = dailyPuzzle();
      else p = pickPuzzle(s, theme);
      if (!p) { setEmpty(true); setReady(true); return; }
      setReady(true);
      startPuzzle(p);
    })();
    return () => { dead = true; clearTimers(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── outcomes ───────────────────────────────────────────────────────────
  const markFailed = useCallback(() => {
    const p = puzzleRef.current;
    if (!p || failedRef.current) return;
    failedRef.current = true;
    setFailed(true);
    const r = applyAttempt(statsRef.current, p, false);
    setDelta(r.delta);
    persist(r.stats);
  }, [persist]);

  const onSolved = useCallback(() => {
    const p = puzzleRef.current;
    if (!p) return;
    let s = statsRef.current;
    if (!failedRef.current) {
      const r = applyAttempt(s, p, true);
      setDelta(r.delta);
      s = r.stats;
    }
    if (isDaily) s = { ...s, dailyDone: todayKey() };
    persist(s);
    setHint(null);
    setPhaseBoth('solved');
    setBusyBoth(true);
    sounds.play('end');
  }, [isDaily, persist, sounds]);

  // ── the player's move ──────────────────────────────────────────────────
  const onMove = (m: BoardMove): boolean => {
    const p = puzzleRef.current;
    if (!p || busyRef.current || phaseRef.current !== 'solve') return false;
    const chess = chessRef.current;
    const expected = p.moves[plyRef.current];
    const probe = new Chess(chess.fen());
    let tried;
    try { tried = probe.move({ from: m.from, to: m.to, promotion: m.promotion }); } catch { return false; }
    const correct = uciOf(tried) === expected || probe.isCheckmate();
    if (!correct) {
      markFailed();
      setWrongFlash(true);
      later(() => setWrongFlash(false), 1500);
      return false;
    }
    const mv = chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    setFen(chess.fen());
    setLastMove({ from: mv.from, to: mv.to });
    setHint(null);
    setWrongFlash(false);
    sounds.play(soundFor(mv.san));
    plyRef.current += 1;
    if (plyRef.current >= p.moves.length || chess.isCheckmate()) {
      later(onSolved, 250);
    } else {
      setBusyBoth(true);
      later(() => {
        const reply = p.moves[plyRef.current];
        try {
          const r = chess.move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] });
          setFen(chess.fen());
          setLastMove({ from: r.from, to: r.to });
          sounds.play(soundFor(r.san));
        } catch { /* ignore */ }
        plyRef.current += 1;
        setBusyBoth(false);
      }, 520);
    }
    return true;
  };

  // ── helpers ────────────────────────────────────────────────────────────
  const giveHint = () => {
    const p = puzzleRef.current;
    if (!p || phaseRef.current !== 'solve' || busyRef.current) return;
    const exp = p.moves[plyRef.current];
    markFailed();
    hintLevel.current = Math.min(2, hintLevel.current + 1);
    setHint(hintLevel.current === 1 ? { from: exp.slice(0, 2), to: exp.slice(0, 2) } : { from: exp.slice(0, 2), to: exp.slice(2, 4) });
  };

  const showSolution = () => {
    const p = puzzleRef.current;
    if (!p || phaseRef.current !== 'solve') return;
    markFailed();
    setHint(null);
    setBusyBoth(true);
    setPhaseBoth('revealed');
    const chess = chessRef.current;
    let i = plyRef.current;
    const step = () => {
      if (i >= p.moves.length) return;
      const u = p.moves[i];
      try {
        const mv = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        setFen(chess.fen());
        setLastMove({ from: mv.from, to: mv.to });
        sounds.play(soundFor(mv.san));
      } catch { /* ignore */ }
      i += 1;
      plyRef.current = i;
      if (i < p.moves.length) later(step, 800);
    };
    later(step, 300);
  };

  const next = () => {
    if (isDaily) { navigation.goBack(); return; }
    const p = pickPuzzle(statsRef.current, theme, puzzleRef.current?.id);
    if (p) startPuzzle(p);
    else navigation.goBack();
  };
  const retry = () => { if (puzzleRef.current) startPuzzle(puzzleRef.current); };

  // ── render ─────────────────────────────────────────────────────────────
  const boardTheme = BOARD_THEMES.find((t) => t.id === themeId) ?? BOARD_THEMES[0];
  const chromeH = insets.top + insets.bottom + 56 + 74 + 150;
  const boardSize = Math.floor(Math.max(220, Math.min(width, height - chromeH)));
  const colorName = userColor === 'w' ? 'White' : 'Black';
  const done = phase === 'solved' || phase === 'revealed';
  const userTurn = phase === 'solve' && !busy;

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: CC.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={CC.green} />
      </View>
    );
  }
  if (empty || !puzzle) {
    return (
      <View style={{ flex: 1, backgroundColor: CC.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ color: CC.text, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>No puzzles available for this theme.</Text>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ marginTop: 16 }}>
          <Text style={{ color: CC.green, fontWeight: '800' }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 }}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back" style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={CC.text} />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={{ color: CC.text, fontWeight: '900', fontSize: 17 }}>{isDaily ? 'Daily puzzle' : 'Puzzles'}</Text>
          <Text style={{ color: CC.muted, fontSize: 12 }}>{THEME_LABEL[puzzle.theme]} · ≈{puzzle.rating}</Text>
        </View>
        <View style={{ minWidth: 64, height: 32, borderRadius: 16, backgroundColor: CC.panel, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, flexDirection: 'row', gap: 4 }}>
          <Ionicons name="extension-puzzle" size={14} color={CC.green} />
          <Text style={{ color: CC.text, fontWeight: '900' }}>{stats.rating}</Text>
        </View>
      </View>

      {/* prompt */}
      <View style={{ height: 74, paddingHorizontal: 14, justifyContent: 'center' }}>
        {phase === 'intro' && <Text style={{ color: CC.muted, fontSize: 16, fontWeight: '700' }}>Get ready…</Text>}
        {(phase === 'solve') && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 28, height: 28, borderRadius: 4, backgroundColor: userColor === 'w' ? '#fff' : '#000', borderWidth: 2, borderColor: '#777' }} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: wrongFlash ? '#F0877F' : CC.text, fontSize: 18, fontWeight: '900' }}>
                {wrongFlash ? 'That is not the move. Try again.' : busy ? '…' : 'Your move'}
              </Text>
              <Text style={{ color: CC.muted, fontSize: 13 }}>
                {wrongFlash ? 'Look for something forcing.' : `Find the best move for ${colorName}`}
              </Text>
            </View>
          </View>
        )}
        {done && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name={phase === 'solved' ? 'checkmark-circle' : 'eye'} size={32} color={phase === 'solved' ? CC.green : CC.muted} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: CC.text, fontSize: 18, fontWeight: '900' }}>{phase === 'solved' ? 'Puzzle solved!' : 'Here is the solution'}</Text>
              <Text style={{ color: CC.muted, fontSize: 13 }}>
                {delta == null
                  ? 'No rating change'
                  : `Rating ${delta >= 0 ? '+' : ''}${delta} → ${stats.rating}`}
                {failed && phase === 'solved' && delta != null ? ' (hints or mistakes were used)' : ''}
              </Text>
            </View>
          </View>
        )}
      </View>

      <View style={{ flex: 1, justifyContent: 'flex-start' }}>
        <View style={{ width: boardSize, alignSelf: 'center' }}>
          <Board
            fen={fen}
            size={boardSize}
            orientation={userColor}
            myColor={userColor}
            interactive={userTurn}
            lastMove={lastMove}
            theme={boardTheme}
            onMove={onMove}
            hint={hint}
          />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18, marginTop: 10 }}>
          {Array.from({ length: Math.ceil((puzzle.moves.length - 1) / 2) }).map((_, i) => {
            const step = Math.floor((plyRef.current - 1) / 2);
            const filled = done || i < step;
            return <View key={i} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: filled ? CC.green : '#4B4845' }} />;
          })}
        </View>
      </View>

      <View style={{ paddingHorizontal: 12, paddingBottom: 10, gap: 8 }}>
        {done ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Retry" icon="refresh" onPress={retry} />
            <Btn label={isDaily ? 'Done' : 'Next puzzle'} icon={isDaily ? 'checkmark' : 'arrow-forward'} kind="green" onPress={next} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label={hintLevel.current >= 1 ? 'More' : 'Hint'} icon="bulb-outline" onPress={giveHint} disabled={!userTurn || hintLevel.current >= 2} />
            <Btn label="Solution" icon="eye-outline" onPress={showSolution} disabled={phase !== 'solve'} />
            {!isDaily && <Btn label="Skip" icon="play-skip-forward" onPress={next} disabled={phase === 'intro'} />}
          </View>
        )}
      </View>
    </View>
  );
}
