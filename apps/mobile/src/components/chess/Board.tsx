import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Chess, Square } from 'chess.js';
import { PIECE_IMAGES } from './pieces';
import type { BoardTheme } from './chessKit';

export type Promo = 'q' | 'r' | 'b' | 'n';
export interface BoardMove { from: string; to: string; promotion?: Promo }

interface Props {
  fen: string;
  size: number;
  /** Which colour sits at the bottom. */
  orientation: 'w' | 'b';
  /** The colour the viewer plays, or null when watching. */
  myColor: 'w' | 'b' | null;
  /** False while reviewing old positions, after the game, or when watching. */
  interactive: boolean;
  lastMove?: { from: string; to: string } | null;
  theme: BoardTheme;
  /** Return false to refuse the move (the piece snaps back). */
  onMove: (move: BoardMove) => boolean | void;
  premove?: BoardMove | null;
  onPremove?: (move: BoardMove | null) => void;
  /** Slide the piece that just moved in from its old square. */
  slideLastMove?: boolean;
  /** A suggested move to show as a blue highlight. */
  hint?: { from: string; to: string } | null;
}

const FILES = 'abcdefgh';

function PieceView({
  code, x, y, size, from, dim,
}: { code: string; x: number; y: number; size: number; from?: { x: number; y: number } | null; dim?: boolean }) {
  const tx = useSharedValue(from ? from.x - x : 0);
  const ty = useSharedValue(from ? from.y - y : 0);
  useEffect(() => {
    if (!from) return;
    const cfg = { duration: 150, easing: Easing.out(Easing.cubic) };
    tx.value = withTiming(0, cfg);
    ty.value = withTiming(0, cfg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }] }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: x, top: y, width: size, height: size, opacity: dim ? 0.3 : 1, zIndex: from ? 5 : 2 }, style]}
    >
      <Image source={PIECE_IMAGES[code]} style={{ width: size, height: size }} resizeMode="contain" />
    </Animated.View>
  );
}

function ChessBoard({
  fen, size, orientation, myColor, interactive, lastMove, theme, onMove, premove, onPremove, slideLastMove = true, hint,
}: Props) {
  const sq = size / 8;
  const chess = useMemo(() => new Chess(fen), [fen]);
  const board = useMemo(() => chess.board(), [chess]);

  const [selected, setSelected] = useState<Square | null>(null);
  const [legal, setLegal] = useState<Square[]>([]);
  const [dragFrom, setDragFrom] = useState<Square | null>(null);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const skipSlide = useRef<string | null>(null);

  const ghostX = useSharedValue(0);
  const ghostY = useSharedValue(0);
  const ghostOn = useSharedValue(0);
  const ghostStyle = useAnimatedStyle(() => ({
    opacity: ghostOn.value,
    transform: [
      { translateX: ghostX.value - sq * 0.6 },
      { translateY: ghostY.value - sq * 0.6 },
    ],
  }));

  // A new position (move arrived, review step, reset) drops any half-made move.
  useEffect(() => {
    setSelected(null);
    setLegal([]);
    setDragFrom(null);
    setPromo(null);
    ghostOn.value = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen]);

  const toXY = useCallback((square: string) => {
    const file = FILES.indexOf(square[0]);
    const rank = parseInt(square[1], 10) - 1;
    const col = orientation === 'w' ? file : 7 - file;
    const row = orientation === 'w' ? 7 - rank : rank;
    return { x: col * sq, y: row * sq };
  }, [orientation, sq]);

  const fromXY = useCallback((x: number, y: number): Square => {
    const col = Math.min(7, Math.max(0, Math.floor(x / sq)));
    const row = Math.min(7, Math.max(0, Math.floor(y / sq)));
    const file = orientation === 'w' ? col : 7 - col;
    const rank = orientation === 'w' ? 7 - row : row;
    return `${FILES[file]}${rank + 1}` as Square;
  }, [orientation, sq]);

  const myTurn = !!myColor && chess.turn() === myColor;

  // Where a piece may go: real legal moves on my turn, otherwise "pre-moves"
  // (what would be legal if it were my turn).
  const targetsFor = useCallback((square: Square): Square[] => {
    if (!myColor) return [];
    if (myTurn) return chess.moves({ square, verbose: true }).map((m) => m.to as Square);
    try {
      const parts = fen.split(' ');
      parts[1] = myColor;
      parts[3] = '-';
      const hypothetical = new Chess(parts.join(' '));
      return hypothetical.moves({ square, verbose: true }).map((m) => m.to as Square);
    } catch {
      return [];
    }
  }, [chess, fen, myColor, myTurn]);

  const isPromotion = useCallback((from: Square, to: Square) => {
    const piece = chess.get(from);
    if (!piece || piece.type !== 'p') return false;
    return (piece.color === 'w' && to[1] === '8') || (piece.color === 'b' && to[1] === '1');
  }, [chess]);

  const finish = useCallback((from: Square, to: Square, promotion: Promo | undefined, viaDrag: boolean) => {
    setSelected(null);
    setLegal([]);
    setPromo(null);
    if (myTurn) {
      if (viaDrag) skipSlide.current = to;
      const result = onMove({ from, to, promotion });
      if (result === false) skipSlide.current = null;
    } else {
      onPremove?.({ from, to, promotion });
    }
  }, [myTurn, onMove, onPremove]);

  const attempt = useCallback((from: Square, to: Square, viaDrag: boolean) => {
    if (isPromotion(from, to)) {
      setPromo({ from, to });
      setSelected(null);
      setLegal([]);
      return;
    }
    finish(from, to, undefined, viaDrag);
  }, [finish, isPromotion]);

  const wasSelected = useRef(false);
  const moved = useRef(false);
  const live = useRef({ selected, legal, dragFrom, promo, interactive, myColor, premove });
  live.current = { selected, legal, dragFrom, promo, interactive, myColor, premove };

  const onDown = useCallback((x: number, y: number) => {
    const s = live.current;
    if (!s.interactive || !s.myColor || s.promo) return;
    const square = fromXY(x, y);
    moved.current = false;
    wasSelected.current = false;
    // Second tap of a tap-to-move.
    if (s.selected && s.legal.includes(square)) {
      attempt(s.selected, square, false);
      return;
    }
    const piece = chess.get(square);
    if (piece && piece.color === s.myColor) {
      wasSelected.current = s.selected === square;
      setSelected(square);
      setLegal(targetsFor(square));
      setDragFrom(square);
      ghostX.value = x;
      ghostY.value = y;
      return;
    }
    // Tapping elsewhere clears a pending pre-move or the selection.
    if (s.premove) onPremove?.(null);
    setSelected(null);
    setLegal([]);
  }, [attempt, chess, fromXY, ghostX, ghostY, onPremove, targetsFor]);

  const onDrag = useCallback((x: number, y: number) => {
    if (!live.current.dragFrom) return;
    moved.current = true;
    ghostX.value = x;
    ghostY.value = y;
    ghostOn.value = 1;
  }, [ghostOn, ghostX, ghostY]);

  const onUp = useCallback((x: number, y: number) => {
    const s = live.current;
    ghostOn.value = 0;
    if (!s.dragFrom) return;
    const from = s.dragFrom;
    setDragFrom(null);
    if (!moved.current) {
      // A plain tap: tapping the already-selected piece deselects it.
      if (wasSelected.current) { setSelected(null); setLegal([]); }
      return;
    }
    const target = fromXY(x, y);
    if (target !== from && s.legal.includes(target)) {
      attempt(from, target, true);
    } else {
      // Dropped on an illegal square: keep the piece selected so a tap can follow.
      setSelected(from);
    }
  }, [attempt, fromXY, ghostOn]);

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .minDistance(0)
        .onBegin((e) => onDown(e.x, e.y))
        .onUpdate((e) => onDrag(e.x, e.y))
        .onFinalize((e) => onUp(e.x, e.y)),
    [onDown, onDrag, onUp],
  );

  // ── what to draw ─────────────────────────────────────────────────────
  const checkSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (p && p.type === 'k' && p.color === turn) return `${FILES[f]}${8 - r}`;
    }
    return null;
  }, [board, chess]);

  // The piece that just moved slides in; for castling the rook slides too.
  const slides = useMemo(() => {
    const out: Record<string, { x: number; y: number }> = {};
    if (!lastMove || !slideLastMove || skipSlide.current === lastMove.to) return out;
    out[lastMove.to] = toXY(lastMove.from);
    const p = chess.get(lastMove.to as Square);
    if (p && p.type === 'k' && Math.abs(FILES.indexOf(lastMove.to[0]) - FILES.indexOf(lastMove.from[0])) === 2) {
      const kingside = lastMove.to[0] > lastMove.from[0];
      const rank = lastMove.to[1];
      out[`${kingside ? 'f' : 'd'}${rank}`] = toXY(`${kingside ? 'h' : 'a'}${rank}`);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, lastMove?.from, lastMove?.to, slideLastMove, toXY, chess]);

  useEffect(() => { skipSlide.current = null; }, [lastMove?.from, lastMove?.to]);

  const squares: React.ReactElement[] = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const light = (row + col) % 2 === 0;
      const file = orientation === 'w' ? col : 7 - col;
      const rank = orientation === 'w' ? 7 - row : row;
      const name = `${FILES[file]}${rank + 1}`;
      const labelColor = light ? theme.dark : theme.light;
      squares.push(
        <View
          key={name}
          pointerEvents="none"
          style={{ position: 'absolute', left: col * sq, top: row * sq, width: sq, height: sq, backgroundColor: light ? theme.light : theme.dark }}
        >
          {col === 0 && (
            <Text style={{ position: 'absolute', left: sq * 0.06, top: sq * 0.03, fontSize: Math.max(9, sq * 0.2), fontWeight: '700', color: labelColor }}>{rank + 1}</Text>
          )}
          {row === 7 && (
            <Text style={{ position: 'absolute', right: sq * 0.06, bottom: sq * 0.02, fontSize: Math.max(9, sq * 0.2), fontWeight: '700', color: labelColor }}>{FILES[file]}</Text>
          )}
        </View>,
      );
    }
  }

  const highlight = (square: string, color: string, key: string) => {
    const { x, y } = toXY(square);
    return <View key={key} pointerEvents="none" style={{ position: 'absolute', left: x, top: y, width: sq, height: sq, backgroundColor: color }} />;
  };

  const pieces: React.ReactElement[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p) continue;
      const name = `${FILES[f]}${8 - r}`;
      const { x, y } = toXY(name);
      pieces.push(
        <PieceView
          key={`${name}${p.color}${p.type}`}
          code={`${p.color}${p.type}`}
          x={x}
          y={y}
          size={sq}
          from={slides[name] ?? null}
          dim={dragFrom === name}
        />,
      );
    }
  }

  const dragged = dragFrom ? chess.get(dragFrom) : null;

  // Promotion picker: a column of four pieces dropping from the promotion square.
  const promoButtons = promo
    ? (() => {
        const white = (chess.get(promo.from)?.color ?? 'w') === 'w';
        const { x, y } = toXY(promo.to);
        const down = y < size / 2; // extend toward the centre of the board
        const order: Promo[] = ['q', 'n', 'r', 'b'];
        return order.map((t, i) => (
          <TouchableOpacity
            key={t}
            activeOpacity={0.8}
            onPress={() => finish(promo.from, promo.to, t, false)}
            style={{
              position: 'absolute', left: x, top: down ? y + i * sq : y - i * sq,
              width: sq, height: sq, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
              borderBottomWidth: 1, borderColor: '#d9d9d9', zIndex: 20,
            }}
          >
            <Image source={PIECE_IMAGES[`${white ? 'w' : 'b'}${t}`]} style={{ width: sq * 0.95, height: sq * 0.95 }} resizeMode="contain" />
          </TouchableOpacity>
        ));
      })()
    : null;

  return (
    <View style={{ width: size, height: size }}>
      <GestureDetector gesture={gesture}>
        <View style={{ width: size, height: size, overflow: 'hidden', borderRadius: 4 }}>
          {squares}
          {lastMove && highlight(lastMove.from, theme.lastMove, 'lm-from')}
          {lastMove && highlight(lastMove.to, theme.lastMove, 'lm-to')}
          {selected && highlight(selected, 'rgba(255, 255, 70, 0.5)', 'sel')}
          {premove && highlight(premove.from, 'rgba(220, 38, 38, 0.45)', 'pm-from')}
          {premove && highlight(premove.to, 'rgba(220, 38, 38, 0.45)', 'pm-to')}
          {hint && highlight(hint.from, 'rgba(59, 130, 246, 0.6)', 'hint-from')}
          {hint && highlight(hint.to, 'rgba(59, 130, 246, 0.6)', 'hint-to')}
          {checkSquare && (() => {
            const { x, y } = toXY(checkSquare);
            return (
              <View key="check" pointerEvents="none" style={{ position: 'absolute', left: x, top: y, width: sq, height: sq, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: sq * 1.05, height: sq * 1.05, borderRadius: sq, backgroundColor: 'rgba(235, 50, 50, 0.28)', alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: sq * 0.72, height: sq * 0.72, borderRadius: sq, backgroundColor: 'rgba(235, 50, 50, 0.5)' }} />
                </View>
              </View>
            );
          })()}
          {legal.map((t) => {
            const { x, y } = toXY(t);
            const capture = !!chess.get(t) || (chess.get(selected as Square)?.type === 'p' && t[0] !== selected?.[0]);
            return (
              <View key={`dot-${t}`} pointerEvents="none" style={{ position: 'absolute', left: x, top: y, width: sq, height: sq, alignItems: 'center', justifyContent: 'center' }}>
                {capture ? (
                  <View style={{ width: sq * 0.92, height: sq * 0.92, borderRadius: sq, borderWidth: sq * 0.09, borderColor: 'rgba(0,0,0,0.2)' }} />
                ) : (
                  <View style={{ width: sq * 0.3, height: sq * 0.3, borderRadius: sq, backgroundColor: 'rgba(0,0,0,0.2)' }} />
                )}
              </View>
            );
          })}
          {pieces}
          {dragged && (
            <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: sq * 1.2, height: sq * 1.2, zIndex: 30 }, ghostStyle]}>
              <Image source={PIECE_IMAGES[`${dragged.color}${dragged.type}`]} style={{ width: sq * 1.2, height: sq * 1.2 }} resizeMode="contain" />
            </Animated.View>
          )}
        </View>
      </GestureDetector>
      {promo && (
        <>
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setPromo(null)}
            style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, backgroundColor: 'rgba(0,0,0,0.45)', zIndex: 10 }}
          />
          {promoButtons}
        </>
      )}
    </View>
  );
}

export default memo(ChessBoard);
