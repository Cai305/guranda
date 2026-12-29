import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chess } from 'chess.js';
import type { Socket } from 'socket.io-client';
import type { ChessGameDto } from '@mxit2/types';
import { useAuth } from '../../context/AuthContext';
import { fetchApi } from '../../utils/api';
import Sheet from '../../components/Sheet';
import SessionHeaderActions from '../../components/SessionHeaderActions';
import Board, { BoardMove } from '../../components/chess/Board';
import { CC, MoveStrip, MoveTable, PlayerBar } from '../../components/chess/GameParts';
import { useChessSounds } from '../../components/chess/useChessSounds';
import {
  BOARD_THEMES, CATEGORY_META, connectChessSocket, controlLabel, describeResult, loadBoardThemeId,
  loadSoundOn, materialFrom, saveBoardThemeId, saveSoundOn,
} from '../../components/chess/chessKit';

type SheetKind = null | 'menu' | 'resign' | 'abort' | 'draw' | 'moves';

function soundFor(san: string) {
  if (san.includes('#') || san.includes('+')) return 'check' as const;
  if (san.includes('x')) return 'capture' as const;
  if (san.startsWith('O-O')) return 'castle' as const;
  return 'move' as const;
}

function Pill({ icon, label, onPress, disabled, tone = 'default', badge }: {
  icon: string; label: string; onPress: () => void; disabled?: boolean; tone?: 'default' | 'danger' | 'primary'; badge?: boolean;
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
        {badge && <View style={{ position: 'absolute', right: -3, top: -2, width: 9, height: 9, borderRadius: 5, backgroundColor: CC.green }} />}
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

export default function ChessGameScreen({ route, navigation }: any) {
  const { gameId } = route.params;
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const sounds = useChessSounds();

  const [game, setGame] = useState<ChessGameDto | null>(null);
  const [stamp, setStamp] = useState(Date.now());
  const [connected, setConnected] = useState(true);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [themeId, setThemeId] = useState('green');
  const [soundOn, setSoundOn] = useState(true);
  const [optimistic, setOptimistic] = useState<{ fen: string; from: string; to: string } | null>(null);
  const [premove, setPremove] = useState<BoardMove | null>(null);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [showResult, setShowResult] = useState(true);
  const [toast, setToast] = useState('');
  const [rematchAskedBy, setRematchAskedBy] = useState<string | null>(null);
  const [rematchDeclined, setRematchDeclined] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const gameRef = useRef<ChessGameDto | null>(null);
  gameRef.current = game;
  const premoveRef = useRef<BoardMove | null>(null);
  premoveRef.current = premove;
  const soundedPly = useRef(-1);
  const slideForward = useRef(true);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  }, []);

  useEffect(() => {
    loadBoardThemeId().then(setThemeId);
    loadSoundOn().then(setSoundOn);
  }, []);

  const myId = user?.userId;

  // ── incoming game state ────────────────────────────────────────────────
  const applyGame = useCallback((g: ChessGameDto) => {
    const prev = gameRef.current;
    if (prev && prev.id === g.id && g.moves.length < prev.moves.length) return; // stale
    setGame(g);
    setStamp(Date.now());
    setOptimistic(null);

    const ply = g.moves.length;
    if (!prev) {
      soundedPly.current = ply;
      if (ply === 0 && g.status === 'active') sounds.play('start');
    } else if (ply > soundedPly.current) {
      sounds.play(soundFor(g.moves[ply - 1].san));
      soundedPly.current = ply;
    }
    if (prev?.status === 'active' && g.status !== 'active') {
      sounds.play('end');
      setShowResult(true);
      setPremove(null);
    }

    // A queued premove fires the moment it is my turn and still legal.
    const mine = myId === g.whiteId ? 'w' : myId === g.blackId ? 'b' : null;
    const pm = premoveRef.current;
    if (pm && mine && g.status === 'active' && g.turn === mine) {
      setPremove(null);
      try {
        const c = new Chess(g.fen);
        const mv = c.move({ from: pm.from, to: pm.to, promotion: pm.promotion });
        setOptimistic({ fen: c.fen(), from: mv.from, to: mv.to });
        soundedPly.current = ply + 1;
        sounds.play(soundFor(mv.san));
        socketRef.current?.emit('chess_move', { gameId: g.id, from: pm.from, to: pm.to, promotion: pm.promotion });
      } catch { /* the position changed; premove no longer legal */ }
    }
  }, [myId, sounds]);
  const applyRef = useRef(applyGame);
  applyRef.current = applyGame;

  useEffect(() => {
    let dead = false;
    let socket: Socket | null = null;

    fetchApi(`/chess/${gameId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((g) => {
        if (dead) return;
        if (g) applyRef.current(g);
        else setNotFound(true);
      })
      .catch(() => { if (!dead) setNotFound(true); });

    (async () => {
      socket = await connectChessSocket();
      if (dead) { socket.disconnect(); return; }
      socketRef.current = socket;
      socket.on('connect', () => { setConnected(true); socket?.emit('join_game', { gameId }); });
      socket.on('disconnect', () => setConnected(false));
      socket.on('game_updated', (g: ChessGameDto) => { if (g.id === gameId) applyRef.current(g); });
      socket.on('invalid_move', () => { setOptimistic(null); setPremove(null); flash('That move was not accepted'); });
      socket.on('chess_error', (e: { message?: string }) => flash(e?.message || 'Something went wrong'));
      socket.on('rematch_requested', (d: { requestedBy: string }) => { setRematchAskedBy(d.requestedBy); setRematchDeclined(false); });
      socket.on('rematch_declined', () => { setRematchDeclined(true); setRematchAskedBy(null); });
      socket.on('rematch_started', (d: { gameId: string }) => navigation.replace('ChessGame', { gameId: d.gameId }));
    })();

    return () => {
      dead = true;
      if (toastTimer.current) clearTimeout(toastTimer.current);
      socket?.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId]);

  // ── positions for move review ──────────────────────────────────────────
  const positions = useMemo(() => {
    if (!game) return [] as string[];
    const c = new Chess();
    const out = [c.fen()];
    for (const m of game.moves) {
      try { c.move(m.san); } catch { /* keep last good position */ }
      out.push(c.fen());
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.id, game?.moves.length]);

  const sounding = useCallback((on: boolean) => { setSoundOn(on); sounds.setEnabled(on); saveSoundOn(on); }, [sounds]);

  if (!game) {
    return (
      <View style={{ flex: 1, backgroundColor: CC.bg, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top }}>
        {notFound ? (
          <>
            <Text style={{ color: CC.text, fontSize: 18, fontWeight: '700' }}>Game not found</Text>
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
  const myColor: 'w' | 'b' | null = myId === game.whiteId ? 'w' : myId === game.blackId ? 'b' : null;
  const isPlayer = !!myColor;
  const over = game.status !== 'active';
  const plies = game.moves.length;
  const untimed = game.timeControl === 0;
  const baseOrientation: 'w' | 'b' = myColor ?? 'w';
  const orientation: 'w' | 'b' = flipped ? (baseOrientation === 'w' ? 'b' : 'w') : baseOrientation;
  const bottom = orientation;
  const top: 'w' | 'b' = bottom === 'w' ? 'b' : 'w';

  const reviewing = viewPly !== null && viewPly !== plies;
  const shownPly = viewPly ?? plies;
  const fenShown = reviewing ? positions[shownPly] ?? game.fen : optimistic?.fen ?? game.fen;
  const lastRec = shownPly > 0 ? game.moves[shownPly - 1] : null;
  const lastMove = reviewing || !optimistic ? (lastRec ? { from: lastRec.from, to: lastRec.to } : null) : { from: optimistic.from, to: optimistic.to };
  const theme = BOARD_THEMES.find((t) => t.id === themeId) ?? BOARD_THEMES[0];
  const mat = materialFrom(fenShown);
  const category = CATEGORY_META[game.category];

  const boardInteractive = isPlayer && !over && !reviewing;
  const chromeH = insets.top + insets.bottom + 56 /*header*/ + 2 * 58 /*players*/ + 36 /*moves*/ + 64 /*controls*/;
  const boardSize = Math.floor(Math.max(220, Math.min(width, height - chromeH)));

  const playerOf = (c: 'w' | 'b') => (c === 'w' ? game.whitePlayer : game.blackPlayer);
  const ratingOf = (c: 'w' | 'b') => {
    const base = c === 'w' ? game.whiteRating : game.blackRating;
    const delta = c === 'w' ? game.whiteRatingChange : game.blackRatingChange;
    return base == null ? null : base + (over && delta ? delta : 0);
  };
  const barFor = (c: 'w' | 'b') => {
    const p = playerOf(c);
    const mine = c === myColor;
    const turnHere = !over && game.turn === c;
    return {
      name: p?.displayName || (mine ? 'You' : c === 'w' ? 'White' : 'Black'),
      rating: ratingOf(c),
      provisional: false,
      avatarUrl: p?.avatarUrl ?? null,
      captured: c === 'w' ? mat.capturedByWhite : mat.capturedByBlack,
      capturedColor: (c === 'w' ? 'b' : 'w') as 'w' | 'b',
      advantage: Math.max(0, c === 'w' ? mat.balance : -mat.balance),
      ratingChange: over ? (c === 'w' ? game.whiteRatingChange : game.blackRatingChange) : null,
      clock: {
        baseMs: c === 'w' ? game.whiteClockMs : game.blackClockMs,
        running: !over && game.clockRunning && game.turn === c,
        stamp,
        untimed,
        active: turnHere,
      },
      onLowTime: mine ? () => sounds.play('lowtime') : undefined,
    };
  };

  // ── actions ────────────────────────────────────────────────────────────
  const emit = (event: string, payload: Record<string, unknown> = {}) =>
    socketRef.current?.emit(event, { gameId, ...payload });

  const onBoardMove = (m: BoardMove) => {
    const g = gameRef.current;
    if (!g || !socketRef.current) return false;
    try {
      const c = new Chess(g.fen);
      const mv = c.move({ from: m.from, to: m.to, promotion: m.promotion });
      setOptimistic({ fen: c.fen(), from: mv.from, to: mv.to });
      soundedPly.current = g.moves.length + 1;
      sounds.play(soundFor(mv.san));
    } catch {
      return false;
    }
    setPremove(null);
    emit('chess_move', { from: m.from, to: m.to, promotion: m.promotion });
    return true;
  };

  const step = (to: number) => {
    const clamped = Math.max(0, Math.min(plies, to));
    slideForward.current = clamped >= shownPly;
    setViewPly(clamped === plies ? null : clamped);
    if (clamped !== shownPly && clamped > 0) {
      sounds.play(soundFor(game.moves[clamped - 1].san));
    }
  };

  const confirmResign = () => { setSheet(null); emit('resign_game'); };
  const confirmAbort = () => { setSheet(null); emit('abort_game'); };
  const offerDraw = () => { setSheet(null); emit('offer_draw'); };
  const iOfferedDraw = game.drawOfferBy === myId;
  const oppOfferedDraw = !!game.drawOfferBy && game.drawOfferBy !== myId && isPlayer;
  const newOpponent = () => navigation.replace('ChessLobby', {
    autoStart: { timeControl: game.timeControl, increment: game.increment, rated: game.rated },
  });
  const requestRematch = () => { emit('request_rematch'); setRematchAskedBy(myId ?? null); setRematchDeclined(false); };

  const result = over ? describeResult(game, myId) : null;
  const title = `${game.rated ? 'Rated' : 'Casual'} · ${controlLabel(game.timeControl, game.increment)}`;
  const myCat = game.category === 'untimed' ? null : game.category;
  const myAfter = myColor ? ratingOf(myColor) : null;
  const openAnalysis = () => {
    setSheet(null);
    setShowResult(false);
    navigation.navigate('ChessAnalysis', {
      sans: game.moves.map((m) => m.san),
      white: playerOf('w')?.displayName || 'White',
      black: playerOf('b')?.displayName || 'Black',
      orientation: myColor ?? 'w',
    });
  };
  const myDelta = myColor ? (myColor === 'w' ? game.whiteRatingChange : game.blackRatingChange) : null;

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      {/* header */}
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 }}>
        <SessionHeaderActions
          navigation={navigation}
          session={{
            id: 'chess',
            label: 'Chess',
            icon: 'grid',
            gradient: ['#81B64C', '#5D8C37'] as any,
            route: { name: 'Main', params: { screen: 'Life', params: { screen: 'ChessGame', params: { gameId } } } },
          }}
        />
        <View style={{ alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name={category.icon as any} size={16} color={category.color} />
            <Text style={{ color: CC.text, fontWeight: '800', fontSize: 16 }}>{category.label}</Text>
          </View>
          <Text style={{ color: CC.muted, fontSize: 12 }}>{title}{!isPlayer ? ' · Watching' : ''}</Text>
        </View>
        <TouchableOpacity onPress={() => setSheet('menu')} accessibilityLabel="Game menu" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="ellipsis-horizontal" size={24} color={CC.text} />
        </TouchableOpacity>
      </View>
      {!connected && (
        <View style={{ backgroundColor: '#7A2F2B', paddingVertical: 4, alignItems: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Reconnecting…</Text>
        </View>
      )}

      <View style={{ flex: 1, justifyContent: 'center' }}>
        <View style={{ width: boardSize, alignSelf: 'center' }}>
          <PlayerBar {...barFor(top)} />
          <View>
            <Board
              fen={fenShown}
              size={boardSize}
              orientation={orientation}
              myColor={myColor}
              interactive={boardInteractive}
              lastMove={lastMove}
              theme={theme}
              onMove={onBoardMove}
              premove={premove}
              onPremove={setPremove}
              slideLastMove={!reviewing || slideForward.current}
            />
            {!!toast && (
              <View pointerEvents="none" style={{ position: 'absolute', top: 10, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.78)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18 }}>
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

      <MoveStrip moves={game.moves} viewPly={shownPly} onSelect={(p) => step(p)} />

      {/* draw offer / rematch banners */}
      {oppOfferedDraw && !over && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, backgroundColor: CC.panel }}>
          <Text style={{ flex: 1, color: CC.text, fontWeight: '700' }}>Your opponent offers a draw</Text>
          <TouchableOpacity onPress={() => emit('answer_draw', { accept: false })} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 6, backgroundColor: '#4B4845' }}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>Decline</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => emit('answer_draw', { accept: true })} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 6, backgroundColor: CC.green }}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>Accept</Text>
          </TouchableOpacity>
        </View>
      )}
      {iOfferedDraw && !over && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, backgroundColor: CC.panel }}>
          <Text style={{ flex: 1, color: CC.muted, fontWeight: '600' }}>Draw offer sent…</Text>
          <TouchableOpacity onPress={() => emit('answer_draw', { accept: false })}>
            <Text style={{ color: CC.green, fontWeight: '800' }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}
      {over && isPlayer && !showResult && rematchAskedBy && rematchAskedBy !== myId && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, backgroundColor: CC.panel }}>
          <Text style={{ flex: 1, color: CC.text, fontWeight: '700' }}>Opponent wants a rematch</Text>
          <TouchableOpacity onPress={() => emit('decline_rematch')}><Text style={{ color: CC.muted, fontWeight: '800' }}>Decline</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => emit('accept_rematch')}><Text style={{ color: CC.green, fontWeight: '800' }}>Accept</Text></TouchableOpacity>
        </View>
      )}

      {/* controls */}
      <View style={{ height: 64, flexDirection: 'row', backgroundColor: CC.panel, borderTopWidth: 1, borderTopColor: CC.line }}>
        {isPlayer && !over ? (
          <>
            <Pill icon="menu" label="Options" onPress={() => setSheet('menu')} />
            <Pill icon="remove-circle-outline" label="Draw" disabled={plies < 2 || iOfferedDraw} onPress={() => setSheet('draw')} />
            {plies < 2
              ? <Pill icon="close-circle-outline" label="Abort" tone="danger" onPress={() => setSheet('abort')} />
              : <Pill icon="flag-outline" label="Resign" tone="danger" onPress={() => setSheet('resign')} />}
          </>
        ) : isPlayer && over ? (
          <>
            <Pill icon="refresh" label="Rematch" tone="primary" disabled={rematchAskedBy === myId || rematchDeclined} onPress={requestRematch} />
            <Pill icon="search" label="New game" onPress={newOpponent} />
            <Pill icon="analytics" label="Analyse" onPress={openAnalysis} disabled={plies < 2} />
          </>
        ) : (
          <>
            <Pill icon="menu" label="Options" onPress={() => setSheet('menu')} />
            <Pill icon="swap-vertical" label="Flip" onPress={() => setFlipped((f) => !f)} />
            <Pill icon="list" label="Moves" onPress={() => setSheet('moves')} />
          </>
        )}
        <Pill icon="chevron-back" label="Back" disabled={shownPly === 0} onPress={() => step(shownPly - 1)} />
        <Pill icon="chevron-forward" label="Forward" disabled={shownPly >= plies} onPress={() => step(shownPly + 1)} />
      </View>

      {/* ── sheets ── */}
      <Sheet visible={sheet === 'resign'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 20, gap: 14 }}>
          <Text style={{ color: CC.text, fontSize: 20, fontWeight: '800' }}>Resign this game?</Text>
          <Text style={{ color: CC.muted }}>{game.rated ? 'You will lose rating points.' : 'This is a casual game.'}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <BigButton label="Keep playing" kind="gray" onPress={() => setSheet(null)} />
            <BigButton label="Resign" onPress={confirmResign} />
          </View>
        </View>
      </Sheet>
      <Sheet visible={sheet === 'abort'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 20, gap: 14 }}>
          <Text style={{ color: CC.text, fontSize: 20, fontWeight: '800' }}>Abort this game?</Text>
          <Text style={{ color: CC.muted }}>Nobody has moved enough to count, so there is no rating change.</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <BigButton label="Keep playing" kind="gray" onPress={() => setSheet(null)} />
            <BigButton label="Abort" onPress={confirmAbort} />
          </View>
        </View>
      </Sheet>
      <Sheet visible={sheet === 'draw'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 20, gap: 14 }}>
          <Text style={{ color: CC.text, fontSize: 20, fontWeight: '800' }}>Offer a draw?</Text>
          <Text style={{ color: CC.muted }}>Your opponent can accept or decline.</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <BigButton label="Cancel" kind="gray" onPress={() => setSheet(null)} />
            <BigButton label="Offer draw" onPress={offerDraw} />
          </View>
        </View>
      </Sheet>
      <Sheet visible={sheet === 'moves'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 16 }}>
          <Text style={{ color: CC.text, fontSize: 18, fontWeight: '800', marginBottom: 8 }}>Moves</Text>
          <MoveTable moves={game.moves} viewPly={shownPly} increment={game.increment} onSelect={(p) => { step(p); setSheet(null); }} />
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
        </View>
      </Sheet>

      {/* result */}
      <Sheet visible={over && showResult} onClose={() => setShowResult(false)} style={{ backgroundColor: CC.panel }}>
        {result && (
          <View style={{ padding: 22, alignItems: 'center', gap: 6 }}>
            <Ionicons
              name={result.tone === 'win' ? 'trophy' : result.tone === 'loss' ? 'sad-outline' : 'git-compare-outline'}
              size={42}
              color={result.tone === 'win' ? CC.gold : result.tone === 'loss' ? CC.red : CC.muted}
            />
            <Text style={{ color: CC.text, fontSize: 28, fontWeight: '900' }}>{result.title}</Text>
            <Text style={{ color: CC.muted, fontSize: 15 }}>{result.sub}</Text>
            {isPlayer && game.rated && myAfter != null && myDelta != null && myCat && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, backgroundColor: CC.panel2 }}>
                <Ionicons name={CATEGORY_META[myCat].icon as any} size={18} color={CATEGORY_META[myCat].color} />
                <Text style={{ color: CC.text, fontWeight: '800', fontSize: 20 }}>{myAfter}</Text>
                <Text style={{ color: myDelta >= 0 ? CC.green : CC.red, fontWeight: '800', fontSize: 16 }}>
                  {myDelta >= 0 ? `+${myDelta}` : myDelta}
                </Text>
              </View>
            )}
            {isPlayer && rematchAskedBy && rematchAskedBy !== myId && (
              <Text style={{ color: CC.text, fontWeight: '700', marginTop: 10 }}>Your opponent wants a rematch</Text>
            )}
            {isPlayer && rematchDeclined && <Text style={{ color: CC.muted, marginTop: 10 }}>Rematch declined</Text>}
            {isPlayer ? (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 16, alignSelf: 'stretch' }}>
                {rematchAskedBy && rematchAskedBy !== myId ? (
                  <>
                    <BigButton label="Decline" kind="gray" onPress={() => emit('decline_rematch')} />
                    <BigButton label="Accept" onPress={() => emit('accept_rematch')} />
                  </>
                ) : (
                  <>
                    <BigButton
                      label={rematchAskedBy === myId ? 'Waiting…' : 'Rematch'}
                      icon="refresh"
                      onPress={() => { if (rematchAskedBy !== myId && !rematchDeclined) requestRematch(); }}
                    />
                    <BigButton label="New opponent" kind="gray" onPress={newOpponent} />
                  </>
                )}
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 22, marginTop: 14 }}>
              <TouchableOpacity onPress={() => setShowResult(false)} style={{ padding: 8 }}>
                <Text style={{ color: CC.green, fontWeight: '800' }}>Review game</Text>
              </TouchableOpacity>
              {plies >= 2 && (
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
