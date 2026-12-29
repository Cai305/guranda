import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chess } from 'chess.js';
import type { ChessMoveRecord } from '@mxit2/types';
import Sheet from '../../components/Sheet';
import { useAuth } from '../../context/AuthContext';
import SessionHeaderActions from '../../components/SessionHeaderActions';
import Board, { BoardMove } from '../../components/chess/Board';
import BotAvatar from '../../components/chess/BotAvatar';
import { CC, MoveStrip, MoveTable, PlayerBar } from '../../components/chess/GameParts';
import { useChessSounds } from '../../components/chess/useChessSounds';
import { Bot, botById, botWantsDraw, chooseBotMove, hintFor, resetEngine } from '../../components/chess/bots';
import {
  BotRecordEntry, clearSavedBotGame, loadSavedBotGame, recordBotResult, saveBotGame,
} from '../../components/chess/botStore';
import {
  BOARD_THEMES, controlLabel, loadBoardThemeId, loadSoundOn, materialFrom, saveBoardThemeId, saveSoundOn,
} from '../../components/chess/chessKit';

type Color = 'w' | 'b';
type EndReason = 'checkmate' | 'resignation' | 'timeout' | 'stalemate' | 'agreement' | 'repetition' | 'insufficient' | 'fifty_move';
interface Over { winner: Color | null; reason: EndReason }
interface Cfg { bot: Bot; playerColor: Color; base: number; inc: number; takebacks: boolean }
interface Clock { w: number; b: number; stamp: number }
type SheetKind = null | 'menu' | 'resign' | 'draw' | 'moves';

const REASON: Record<EndReason, string> = {
  checkmate: 'by checkmate',
  resignation: 'by resignation',
  timeout: 'on time',
  stalemate: 'by stalemate',
  agreement: 'by agreement',
  repetition: 'by repetition',
  insufficient: 'by insufficient material',
  fifty_move: 'by the 50-move rule',
};

const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion || '');
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function soundFor(san: string) {
  if (san.includes('#') || san.includes('+')) return 'check' as const;
  if (san.includes('x')) return 'capture' as const;
  if (san.startsWith('O-O')) return 'castle' as const;
  return 'move' as const;
}

function hasMatingMaterial(chess: Chess, color: Color): boolean {
  let minors = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== color) continue;
      if (sq.type === 'p' || sq.type === 'r' || sq.type === 'q') return true;
      if (sq.type === 'n' || sq.type === 'b') minors++;
    }
  }
  return minors >= 2;
}

function Pill({ icon, label, onPress, disabled, tone = 'default', badge }: {
  icon: string; label: string; onPress: () => void; disabled?: boolean; tone?: 'default' | 'danger' | 'primary'; badge?: string;
}) {
  const color = disabled ? '#5E5C58' : tone === 'danger' ? '#E8706B' : tone === 'primary' ? CC.green : '#D6D5D2';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 }}
    >
      <View>
        <Ionicons name={icon as any} size={24} color={color} />
        {!!badge && (
          <View style={{ position: 'absolute', right: -9, top: -4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: CC.green, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
            <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>{badge}</Text>
          </View>
        )}
      </View>
      <Text style={{ color, fontSize: 11, fontWeight: '700', marginTop: 2 }}>{label}</Text>
    </TouchableOpacity>
  );
}

function BigButton({ label, onPress, kind = 'green', icon }: { label: string; onPress: () => void; kind?: 'green' | 'gray'; icon?: string }) {
  const bg = kind === 'green' ? CC.green : '#4B4845';
  const edge = kind === 'green' ? CC.greenDark : '#3A3835';
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      style={{ flex: 1, minHeight: 50, borderRadius: 8, backgroundColor: bg, borderBottomWidth: 4, borderBottomColor: edge, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 }}
    >
      {icon && <Ionicons name={icon as any} size={20} color="#fff" />}
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function ChessBotGameScreen({ route, navigation }: any) {
  const params = route.params ?? {};
  const { user } = useAuth();
  const myName = user?.displayName || user?.username || 'You';
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const sounds = useChessSounds();

  const chessRef = useRef(new Chess());
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const cfgRef = useRef<Cfg | null>(null);
  const [missing, setMissing] = useState(false);
  const [moves, setMoves] = useState<ChessMoveRecord[]>([]);
  const [clock, setClockState] = useState<Clock>({ w: 0, b: 0, stamp: Date.now() });
  const clockRef = useRef<Clock>(clock);
  const clockHist = useRef<{ w: number; b: number }[]>([]);
  const [over, setOver] = useState<Over | null>(null);
  const overRef = useRef<Over | null>(null);
  const [thinking, setThinking] = useState(false);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [themeId, setThemeId] = useState('green');
  const [soundOn, setSoundOn] = useState(true);
  const [premove, setPremove] = useState<BoardMove | null>(null);
  const premoveRef = useRef<BoardMove | null>(null);
  premoveRef.current = premove;
  const [hint, setHint] = useState<{ from: string; to: string } | null>(null);
  const [hintsLeft, setHintsLeft] = useState(0);
  const hintsRef = useRef(0);
  const hintsEnabled = useRef(true);
  const [hintBusy, setHintBusy] = useState(false);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [showResult, setShowResult] = useState(true);
  const [toast, setToast] = useState('');
  const [record, setRecord] = useState<BotRecordEntry | null>(null);
  const slideForward = useRef(true);
  const genRef = useRef(0);
  const lastDrawOfferPly = useRef(-100);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  }, []);

  const setClock = useCallback((c: Clock) => { clockRef.current = c; setClockState(c); }, []);

  // ── clocks ─────────────────────────────────────────────────────────────
  const remaining = useCallback((c: Color) => {
    const k = clockRef.current;
    const running = !overRef.current && chessRef.current.history().length >= 2 && chessRef.current.turn() === c;
    return running ? Math.max(0, k[c] - (Date.now() - k.stamp)) : k[c];
  }, []);

  const saveNow = useCallback(() => {
    const c = cfgRef.current;
    if (!c || overRef.current) return;
    saveBotGame({
      v: 1, botId: c.bot.id, playerColor: c.playerColor, base: c.base, inc: c.inc, takebacks: c.takebacks,
      hintsLeft: hintsRef.current,
      moves: chessRef.current.history({ verbose: true }).map(uciOf),
      clockW: remaining('w'), clockB: remaining('b'), savedAt: Date.now(),
    });
  }, [remaining]);

  // ── setup ──────────────────────────────────────────────────────────────
  useEffect(() => {
    let dead = false;
    loadBoardThemeId().then(setThemeId);
    loadSoundOn().then(setSoundOn);
    (async () => {
      resetEngine();
      let c: Cfg;
      let ucis: string[] = [];
      let startClock: { w: number; b: number };
      let hints = 0;
      if (params.resume) {
        const s = await loadSavedBotGame();
        const bot = s ? botById(s.botId) : undefined;
        if (!s || !bot) { if (!dead) setMissing(true); return; }
        c = { bot, playerColor: s.playerColor, base: s.base, inc: s.inc, takebacks: s.takebacks };
        ucis = s.moves; startClock = { w: s.clockW, b: s.clockB }; hints = s.hintsLeft;
      } else {
        const bot = botById(params.botId);
        if (!bot) { if (!dead) setMissing(true); return; }
        c = { bot, playerColor: params.color === 'b' ? 'b' : 'w', base: params.base ?? 0, inc: params.inc ?? 0, takebacks: params.takebacks !== false };
        startClock = { w: (params.base ?? 0) * 1000, b: (params.base ?? 0) * 1000 };
        hints = params.hints === false ? 0 : 3;
      }
      const chess = new Chess();
      const recs: ChessMoveRecord[] = [];
      for (const u of ucis) {
        try {
          const mv = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
          recs.push({ san: mv.san, from: mv.from, to: mv.to, clk: 0 } as ChessMoveRecord);
        } catch { break; }
      }
      if (dead) return;
      chessRef.current = chess;
      cfgRef.current = c;
      hintsRef.current = hints;
      hintsEnabled.current = hints > 0;
      clockHist.current = Array.from({ length: recs.length + 1 }, () => ({ ...startClock }));
      setClock({ ...startClock, stamp: Date.now() });
      setMoves(recs);
      setHintsLeft(hints);
      setCfg(c);
      if (c.playerColor === 'b') setFlipped(false);
      if (!params.resume) sounds.play('start');
      saveBotGame({
        v: 1, botId: c.bot.id, playerColor: c.playerColor, base: c.base, inc: c.inc, takebacks: c.takebacks, hintsLeft: hints,
        moves: ucis, clockW: startClock.w, clockB: startClock.b, savedAt: Date.now(),
      });
    })();
    return () => { dead = true; genRef.current++; if (toastTimer.current) clearTimeout(toastTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── ending a game ──────────────────────────────────────────────────────
  const finish = useCallback((o: Over) => {
    const c = cfgRef.current;
    if (!c || overRef.current) return;
    overRef.current = o;
    genRef.current++;
    setOver(o);
    setThinking(false);
    setHint(null);
    setPremove(null);
    setShowResult(true);
    sounds.play('end');
    clearSavedBotGame();
    const res = o.winner === null ? 'd' : o.winner === c.playerColor ? 'w' : 'l';
    recordBotResult(c.bot.id, res).then((all) => setRecord(all[c.bot.id] ?? null));
  }, [sounds]);

  const flag = useCallback((loser: Color) => {
    const chess = chessRef.current;
    const winner: Color = loser === 'w' ? 'b' : 'w';
    setClock({ ...clockRef.current, [loser]: 0, stamp: Date.now() });
    finish({ winner: hasMatingMaterial(chess, winner) ? winner : null, reason: 'timeout' });
  }, [finish, setClock]);

  // ── making a move (either side) ────────────────────────────────────────
  const applyMove = useCallback((m: { from: string; to: string; promotion?: string }): boolean => {
    const c = cfgRef.current;
    if (!c || overRef.current) return false;
    const chess = chessRef.current;
    const before = chess.history().length;
    let mv;
    try { mv = chess.move({ from: m.from, to: m.to, promotion: m.promotion }); } catch { return false; }

    const now = Date.now();
    const k = clockRef.current;
    let w = k.w, b = k.b;
    if (c.base > 0 && before >= 2) {
      const rem = Math.max(0, k[mv.color] - (now - k.stamp)) + c.inc * 1000;
      if (mv.color === 'w') w = rem; else b = rem;
    }
    setClock({ w, b, stamp: now });
    clockHist.current[before + 1] = { w, b };
    clockHist.current.length = before + 2;

    const rec = { san: mv.san, from: mv.from, to: mv.to, clk: c.base > 0 ? (mv.color === 'w' ? w : b) : 0 } as ChessMoveRecord;
    setMoves((prev) => [...prev.slice(0, before), rec]);
    setHint(null);
    setViewPly(null);
    sounds.play(soundFor(mv.san));

    if (chess.isCheckmate()) finish({ winner: mv.color, reason: 'checkmate' });
    else if (chess.isStalemate()) finish({ winner: null, reason: 'stalemate' });
    else if (chess.isInsufficientMaterial()) finish({ winner: null, reason: 'insufficient' });
    else if (chess.isThreefoldRepetition()) finish({ winner: null, reason: 'repetition' });
    else if (chess.isDrawByFiftyMoves()) finish({ winner: null, reason: 'fifty_move' });
    else saveNow();
    return true;
  }, [finish, saveNow, setClock, sounds]);

  // ── the bot's turn ─────────────────────────────────────────────────────
  const plies = moves.length;
  const ready = !!cfg;
  useEffect(() => {
    const c = cfgRef.current;
    if (!c || over || overRef.current) return;
    const chess = chessRef.current;
    const botColor: Color = c.playerColor === 'w' ? 'b' : 'w';
    if (chess.turn() !== botColor) return;

    const gen = ++genRef.current;
    setThinking(true);
    const started = Date.now();
    (async () => {
      await sleep(170); // let the player's move finish sliding before the search blocks the JS thread
      if (genRef.current !== gen || overRef.current) return;
      const ucis = chess.history({ verbose: true }).map(uciOf);
      const left = c.base > 0 ? remaining(botColor) : undefined;
      let uci: string | null = null;
      try {
        uci = (await chooseBotMove(c.bot, ucis, { timeLeftMs: left })).uci;
      } catch {
        const legal = chess.moves({ verbose: true });
        if (legal.length) uci = uciOf(legal[Math.floor(Math.random() * legal.length)]);
      }
      const hurry = left != null && left < 15_000;
      const [lo, hi] = c.bot.delay;
      const want = hurry ? 120 : lo + Math.random() * (hi - lo);
      const wait = want - (Date.now() - started);
      if (wait > 0) await sleep(wait);
      if (genRef.current !== gen || overRef.current || !uci) return;
      setThinking(false);
      const ok = applyMove({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      const pm = premoveRef.current;
      if (ok && pm) {
        setPremove(null);
        setTimeout(() => { applyMove(pm); }, 60); // illegal premoves are dropped silently
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plies, over, ready]);

  // ── flag fall ──────────────────────────────────────────────────────────
  useEffect(() => {
    const c = cfgRef.current;
    if (!c || c.base === 0 || over || plies < 2) return;
    const turn = chessRef.current.turn();
    const left = clock[turn] - (Date.now() - clock.stamp);
    const t = setTimeout(() => flag(turn), Math.max(0, left) + 30);
    return () => clearTimeout(t);
  }, [clock, plies, over, flag]);

  // ── positions for review ───────────────────────────────────────────────
  const positions = useMemo(() => {
    const c = new Chess();
    const out = [c.fen()];
    for (const m of moves) {
      try { c.move(m.san); } catch { /* keep last good position */ }
      out.push(c.fen());
    }
    return out;
  }, [moves]);

  const sounding = useCallback((on: boolean) => { setSoundOn(on); sounds.setEnabled(on); saveSoundOn(on); }, [sounds]);

  if (!cfg) {
    return (
      <View style={{ flex: 1, backgroundColor: CC.bg, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top }}>
        {missing ? (
          <>
            <Text style={{ color: CC.text, fontSize: 18, fontWeight: '700' }}>No saved game found</Text>
            <TouchableOpacity onPress={() => navigation.goBack()} style={{ marginTop: 16 }}>
              <Text style={{ color: CC.green, fontWeight: '700' }}>Go back</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator size="large" color={CC.green} />
        )}
      </View>
    );
  }

  // ── derived view state ─────────────────────────────────────────────────
  const { bot, playerColor } = cfg;
  const botColor: Color = playerColor === 'w' ? 'b' : 'w';
  const untimed = cfg.base === 0;
  const chess = chessRef.current;
  const turn = chess.turn();
  const orientation: Color = flipped ? botColor : playerColor;
  const bottom = orientation;
  const top: Color = bottom === 'w' ? 'b' : 'w';
  const reviewing = viewPly !== null && viewPly !== plies;
  const shownPly = viewPly ?? plies;
  const fenShown = reviewing ? positions[shownPly] ?? chess.fen() : chess.fen();
  const lastRec = shownPly > 0 ? moves[shownPly - 1] : null;
  const lastMove = lastRec ? { from: lastRec.from, to: lastRec.to } : null;
  const theme = BOARD_THEMES.find((t) => t.id === themeId) ?? BOARD_THEMES[0];
  const mat = materialFrom(fenShown);
  const myTurn = !over && turn === playerColor;
  const boardInteractive = !over && !reviewing;
  const chromeH = insets.top + insets.bottom + 56 + 2 * 58 + 36 + 64;
  const boardSize = Math.floor(Math.max(220, Math.min(width, height - chromeH)));

  const barFor = (c: Color) => {
    const isBot = c === botColor;
    return {
      name: isBot ? bot.name : myName,
      avatarUrl: isBot ? undefined : user?.avatarUrl ?? null,
      rating: isBot ? bot.rating : null,
      avatar: isBot ? <BotAvatar bot={bot} size={40} /> : undefined,
      badge: isBot && thinking && !over ? 'thinking…' : undefined,
      captured: c === 'w' ? mat.capturedByWhite : mat.capturedByBlack,
      capturedColor: (c === 'w' ? 'b' : 'w') as Color,
      advantage: Math.max(0, c === 'w' ? mat.balance : -mat.balance),
      clock: {
        baseMs: c === 'w' ? clock.w : clock.b,
        running: !over && plies >= 2 && turn === c,
        stamp: clock.stamp,
        untimed,
        active: !over && turn === c,
      },
      onLowTime: !isBot ? () => sounds.play('lowtime') : undefined,
    };
  };

  // ── actions ────────────────────────────────────────────────────────────
  const step = (to: number) => {
    const clamped = Math.max(0, Math.min(plies, to));
    slideForward.current = clamped >= shownPly;
    setViewPly(clamped === plies ? null : clamped);
    if (clamped !== shownPly && clamped > 0) sounds.play(soundFor(moves[clamped - 1].san));
  };

  const takebackCount = (() => {
    const len = chess.history().length;
    const n = turn === playerColor ? 2 : 1;
    const keep = playerColor === 'w' ? 0 : 1; // the bot's opening move stays when it plays white
    return len - n >= keep ? n : 0;
  })();
  const canTakeback = cfg.takebacks && !over && takebackCount > 0;

  const takeback = () => {
    if (!canTakeback) return;
    genRef.current++;
    setThinking(false);
    setHint(null);
    setPremove(null);
    for (let i = 0; i < takebackCount; i++) chess.undo();
    const len = chess.history().length;
    setMoves((prev) => prev.slice(0, len));
    const snap = clockHist.current[len] ?? { w: clockRef.current.w, b: clockRef.current.b };
    clockHist.current.length = len + 1;
    setClock({ w: snap.w, b: snap.b, stamp: Date.now() });
    setViewPly(null);
    sounds.play('move');
    saveNow();
  };

  const askHint = async () => {
    if (!myTurn || hintBusy || hintsLeft <= 0) return;
    setHintBusy(true);
    const ucis = chess.history({ verbose: true }).map(uciOf);
    const g = genRef.current;
    const best = await hintFor(ucis);
    setHintBusy(false);
    if (!best || genRef.current !== g || overRef.current || chess.turn() !== playerColor) return;
    const from = best.slice(0, 2), to = best.slice(2, 4);
    setHint({ from, to });
    hintsRef.current -= 1;
    setHintsLeft(hintsRef.current);
    let san = best;
    try { san = new Chess(chess.fen()).move({ from, to, promotion: best[4] }).san; } catch { /* keep uci */ }
    flash(`Try ${san} · ${hintsRef.current} hint${hintsRef.current === 1 ? '' : 's'} left`);
    saveNow();
  };

  const resign = () => { setSheet(null); finish({ winner: botColor, reason: 'resignation' }); };

  const offerDraw = async () => {
    setSheet(null);
    if (plies < 2 || over) return;
    if (plies - lastDrawOfferPly.current < 10) { flash(`${bot.name} just said no. Try again in a few moves.`); return; }
    lastDrawOfferPly.current = plies;
    flash(`Offering ${bot.name} a draw…`);
    const ucis = chess.history({ verbose: true }).map(uciOf);
    await sleep(700);
    const yes = await botWantsDraw(bot, ucis);
    if (overRef.current || chess.history().length !== ucis.length) return;
    if (yes) finish({ winner: null, reason: 'agreement' });
    else flash(`${bot.name} declined the draw`);
  };

  const rematch = () => navigation.replace('ChessBotGame', {
    botId: bot.id, color: playerColor === 'w' ? 'b' : 'w', base: cfg.base, inc: cfg.inc, takebacks: cfg.takebacks, hints: hintsEnabled.current,
  });
  const newBot = () => navigation.replace('ChessBots');

  const openAnalysis = () => {
    setSheet(null);
    setShowResult(false);
    navigation.navigate('ChessAnalysis', {
      sans: moves.map((m) => m.san),
      white: playerColor === 'w' ? myName : bot.name,
      black: playerColor === 'b' ? myName : bot.name,
      orientation: playerColor,
    });
  };
  const playerWon = over && over.winner === playerColor;
  const playerLost = over && over.winner === botColor;
  const resultTitle = !over ? '' : over.winner === null ? 'Draw' : playerWon ? 'You won' : 'You lost';
  const resultSub = !over
    ? ''
    : over.reason === 'resignation'
      ? (playerWon ? `${bot.name} resigned` : 'You resigned')
      : over.reason === 'timeout'
        ? (over.winner === null ? 'Time ran out, but there was no way to mate' : playerWon ? `${bot.name} ran out of time` : 'You ran out of time')
        : over.winner === null
          ? `Draw ${REASON[over.reason]}`
          : `${over.winner === 'w' ? 'White' : 'Black'} won ${REASON[over.reason]}`;
  const subtitle = `vs ${bot.name} · ${untimed ? 'No clock' : controlLabel(cfg.base, cfg.inc)} · Unrated`;

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 }}>
        <SessionHeaderActions
          navigation={navigation}
          session={{
            id: 'chess-bot', label: `Chess · ${bot.name}`, icon: 'grid', gradient: ['#81B64C', '#5D8C37'] as any,
            route: { name: 'Main', params: { screen: 'Life', params: { screen: 'ChessBotGame', params: { resume: true } } } },
          }}
        />
        <View style={{ alignItems: 'center' }}>
          <Text style={{ color: CC.text, fontWeight: '800', fontSize: 16 }}>Practice</Text>
          <Text style={{ color: CC.muted, fontSize: 12 }}>{subtitle}</Text>
        </View>
        <TouchableOpacity onPress={() => setSheet('menu')} accessibilityLabel="Game menu" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="ellipsis-horizontal" size={24} color={CC.text} />
        </TouchableOpacity>
      </View>

      <View style={{ flex: 1, justifyContent: 'center' }}>
        <View style={{ width: boardSize, alignSelf: 'center' }}>
          <PlayerBar {...barFor(top)} />
          <View>
            <Board
              fen={fenShown}
              size={boardSize}
              orientation={orientation}
              myColor={playerColor}
              interactive={boardInteractive}
              lastMove={lastMove}
              theme={theme}
              onMove={(m) => applyMove(m)}
              premove={premove}
              onPremove={setPremove}
              slideLastMove={!reviewing || slideForward.current}
              hint={myTurn && !reviewing ? hint : null}
            />
            {!!toast && (
              <View pointerEvents="none" style={{ position: 'absolute', top: 10, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.78)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, maxWidth: '92%' }}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>{toast}</Text>
              </View>
            )}
            {reviewing && (
              <TouchableOpacity
                onPress={() => step(plies)}
                style={{ position: 'absolute', bottom: 8, alignSelf: 'center', backgroundColor: CC.green, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18 }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Back to live position</Text>
              </TouchableOpacity>
            )}
          </View>
          <PlayerBar {...barFor(bottom)} />
        </View>
      </View>

      <MoveStrip moves={moves} viewPly={shownPly} onSelect={(p) => step(p)} />

      <View style={{ height: 64, flexDirection: 'row', backgroundColor: CC.panel, borderTopWidth: 1, borderTopColor: CC.line }}>
        {!over ? (
          <>
            <Pill icon="menu" label="Options" onPress={() => setSheet('menu')} />
            <Pill icon="arrow-undo" label="Undo" disabled={!canTakeback} onPress={takeback} />
            <Pill icon="bulb-outline" label="Hint" disabled={!myTurn || hintsLeft <= 0 || hintBusy} badge={hintsLeft > 0 ? String(hintsLeft) : undefined} onPress={askHint} />
            <Pill icon="flag-outline" label="Resign" tone="danger" onPress={() => setSheet('resign')} />
          </>
        ) : (
          <>
            <Pill icon="refresh" label="Rematch" tone="primary" onPress={rematch} />
            <Pill icon="people" label="New bot" onPress={newBot} />
            <Pill icon="analytics" label="Analyse" onPress={openAnalysis} disabled={moves.length < 2} />
          </>
        )}
        <Pill icon="chevron-back" label="Back" disabled={shownPly === 0} onPress={() => step(shownPly - 1)} />
        <Pill icon="chevron-forward" label="Forward" disabled={shownPly >= plies} onPress={() => step(shownPly + 1)} />
      </View>

      <Sheet visible={sheet === 'resign'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 20, gap: 14 }}>
          <Text style={{ color: CC.text, fontSize: 20, fontWeight: '800' }}>Resign this game?</Text>
          <Text style={{ color: CC.muted }}>It counts as a loss against {bot.name} in your record.</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <BigButton label="Keep playing" kind="gray" onPress={() => setSheet(null)} />
            <BigButton label="Resign" onPress={resign} />
          </View>
        </View>
      </Sheet>
      <Sheet visible={sheet === 'draw'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 20, gap: 14 }}>
          <Text style={{ color: CC.text, fontSize: 20, fontWeight: '800' }}>Offer a draw?</Text>
          <Text style={{ color: CC.muted }}>{bot.name} will accept if the position is about equal or going badly for them.</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <BigButton label="Cancel" kind="gray" onPress={() => setSheet(null)} />
            <BigButton label="Offer draw" onPress={offerDraw} />
          </View>
        </View>
      </Sheet>
      <Sheet visible={sheet === 'moves'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 16 }}>
          <Text style={{ color: CC.text, fontSize: 18, fontWeight: '800', marginBottom: 8 }}>Moves</Text>
          <MoveTable moves={moves} viewPly={shownPly} increment={cfg.inc} onSelect={(p) => { step(p); setSheet(null); }} />
        </View>
      </Sheet>
      <Sheet visible={sheet === 'menu'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 20, gap: 16 }}>
          <Text style={{ color: CC.text, fontSize: 18, fontWeight: '800' }}>Options</Text>
          <View>
            <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '700', marginBottom: 8 }}>BOARD</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {BOARD_THEMES.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => { setThemeId(t.id); saveBoardThemeId(t.id); }}
                  accessibilityLabel={`${t.name} board`}
                  style={{ width: 48, height: 48, borderRadius: 6, overflow: 'hidden', borderWidth: 3, borderColor: themeId === t.id ? CC.green : 'transparent' }}
                >
                  <View style={{ flexDirection: 'row', flex: 1 }}>
                    <View style={{ flex: 1, backgroundColor: t.light }} />
                    <View style={{ flex: 1, backgroundColor: t.dark }} />
                  </View>
                  <View style={{ flexDirection: 'row', flex: 1 }}>
                    <View style={{ flex: 1, backgroundColor: t.dark }} />
                    <View style={{ flex: 1, backgroundColor: t.light }} />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <TouchableOpacity onPress={() => sounding(!soundOn)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name={soundOn ? 'volume-high' : 'volume-mute'} size={22} color={CC.text} />
            <Text style={{ flex: 1, color: CC.text, fontWeight: '700', fontSize: 16 }}>Sound & haptics</Text>
            <Text style={{ color: soundOn ? CC.green : CC.muted, fontWeight: '800' }}>{soundOn ? 'On' : 'Off'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setFlipped((f) => !f); setSheet(null); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="swap-vertical" size={22} color={CC.text} />
            <Text style={{ flex: 1, color: CC.text, fontWeight: '700', fontSize: 16 }}>Flip board</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSheet('moves')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="list" size={22} color={CC.text} />
            <Text style={{ flex: 1, color: CC.text, fontWeight: '700', fontSize: 16 }}>Move list</Text>
          </TouchableOpacity>
          {!over && (
            <TouchableOpacity onPress={() => setSheet('draw')} disabled={plies < 2} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: plies < 2 ? 0.4 : 1 }}>
              <Ionicons name="remove-circle-outline" size={22} color={CC.text} />
              <Text style={{ flex: 1, color: CC.text, fontWeight: '700', fontSize: 16 }}>Offer a draw</Text>
            </TouchableOpacity>
          )}
        </View>
      </Sheet>

      <Sheet visible={!!over && showResult} onClose={() => setShowResult(false)} style={{ backgroundColor: CC.panel }}>
        {over && (
          <View style={{ padding: 22, alignItems: 'center', gap: 6 }}>
            <Ionicons
              name={playerWon ? 'trophy' : playerLost ? 'sad-outline' : 'git-compare-outline'}
              size={42}
              color={playerWon ? CC.gold : playerLost ? CC.red : CC.muted}
            />
            <Text style={{ color: CC.text, fontSize: 28, fontWeight: '900' }}>{resultTitle}</Text>
            <Text style={{ color: CC.muted, fontSize: 15, textAlign: 'center' }}>{resultSub}</Text>
            {record && (
              <Text style={{ color: CC.muted, fontSize: 13, marginTop: 6 }}>
                Your record vs {bot.name}: {record.w} won · {record.d} drawn · {record.l} lost
              </Text>
            )}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16, alignSelf: 'stretch' }}>
              <BigButton label="Rematch" icon="refresh" onPress={rematch} />
              <BigButton label="New bot" kind="gray" onPress={newBot} />
            </View>
            <View style={{ flexDirection: 'row', gap: 22, marginTop: 14 }}>
              <TouchableOpacity onPress={() => setShowResult(false)} style={{ padding: 8 }}>
                <Text style={{ color: CC.green, fontWeight: '800' }}>Review game</Text>
              </TouchableOpacity>
              {moves.length >= 2 && (
                <TouchableOpacity onPress={openAnalysis} style={{ padding: 8 }}>
                  <Text style={{ color: CC.green, fontWeight: '800' }}>Analyse game</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </Sheet>
    </View>
  );
}
