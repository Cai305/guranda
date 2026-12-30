import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import {
  LudoAction, LudoVariant, finishSteps, globalSquareOf, pathBetween, trackLength,
} from '@mxit2/types';
import { computeLudoLayout, LudoLayout, Point } from '../config/ludoLayout';
import BoardArt from './ludo/BoardArt';
import Pawn, { PAWN_FOOT, PAWN_RATIO } from './ludo/Pawn';
import { NATIVE_DRIVER, SEAT_TONES } from './ludo/ludoStyle';

/** How long a pawn takes over each square. */
export const STEP_MS = 135;
const CAPTURE_MS = 420;
const SLIDE_MS = 300;

interface Props {
  /** Width and height in points. */
  size: number;
  corners: number;
  variant: LudoVariant;
  tokens: number[][];
  currentSeat: number;
  /** Token indices of the current seat that the player may tap. */
  selectable: number[];
  hiddenSeats: number[];
  action: LudoAction | null;
  /** Quarter turns clockwise, so the player's own yard sits bottom-left. */
  rotation: number;
  onSelectToken: (tokenIndex: number) => void;
  onHop: (kind: 'hop' | 'arrow') => void;
}

function turnPoint(p: Point, size: number, quarters: number): Point {
  let { x, y } = p;
  for (let i = 0; i < ((quarters % 4) + 4) % 4; i++) [x, y] = [size - y, x];
  return { x, y };
}

/** Where a seat's finished tokens rest: inside its own home triangle. */
function homePoint(layout: LudoLayout, seat: number): Point {
  if (layout.grid) {
    const pts = layout.grid.centerTriangles[seat].split(' ').map((p) => p.split(',').map(Number));
    return {
      x: pts.reduce((s, p) => s + p[0], 0) / pts.length,
      y: pts.reduce((s, p) => s + p[1], 0) / pts.length,
    };
  }
  // Star boards: the last step of the run is inside the seat's wedge of the hub.
  return layout.homeStretch[seat][layout.homeStretch[seat].length - 1];
}

interface Placed extends Point {
  scale: number;
}

function Sprite({
  seat, index, steps, target, pointOf, cell, corners, action, selectable, onPress, onHop,
}: {
  seat: number;
  index: number;
  steps: number;
  target: Placed;
  pointOf: (step: number) => Point;
  cell: number;
  corners: number;
  action: LudoAction | null;
  selectable: boolean;
  onPress: () => void;
  onHop: (kind: 'hop' | 'arrow') => void;
}) {
  const pos = useRef(new Animated.ValueXY({ x: target.x, y: target.y })).current;
  const scale = useRef(new Animated.Value(target.scale)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const before = useRef({ steps, cell });
  const sounds = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const prev = before.current;
    before.current = { steps, cell };
    const glide = (to: Point, duration: number) =>
      Animated.timing(pos, { toValue: to, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER });
    const settle = () => [
      Animated.spring(pos, { toValue: { x: target.x, y: target.y }, speed: 20, bounciness: 5, useNativeDriver: NATIVE_DRIVER }),
      Animated.timing(scale, { toValue: target.scale, duration: 160, useNativeDriver: NATIVE_DRIVER }),
    ];

    // The board was resized: just be in the right place.
    if (prev.cell !== cell) {
      pos.setValue({ x: target.x, y: target.y });
      scale.setValue(target.scale);
      return;
    }

    let run: Animated.CompositeAnimation;
    const walking =
      prev.steps !== steps && action?.type === 'move' && action.seat === seat &&
      action.tokenIndex === index && action.from === prev.steps && action.to === steps;

    if (walking) {
      const path = pathBetween(prev.steps, action!.arrowFrom ?? steps, corners);
      const moves: Animated.CompositeAnimation[] = path.map((step) =>
        Animated.parallel([
          glide(pointOf(step), STEP_MS),
          Animated.sequence([
            Animated.timing(lift, { toValue: -cell * 0.55, duration: STEP_MS / 2, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
            Animated.timing(lift, { toValue: 0, duration: STEP_MS / 2, easing: Easing.in(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
          ]),
        ]),
      );
      path.forEach((_, i) => sounds.current.push(setTimeout(() => onHop('hop'), i * STEP_MS + 40)));
      if (action!.arrowFrom !== undefined) {
        sounds.current.push(setTimeout(() => onHop('arrow'), path.length * STEP_MS));
        moves.push(glide(pointOf(steps), SLIDE_MS));
      }
      run = Animated.sequence([...moves, Animated.parallel(settle())]);
    } else if (steps === -1 && prev.steps >= 0 && action?.type === 'move') {
      // Captured: wait for the attacker to arrive, then fly back to the yard.
      const wait = pathBetween(action.from!, action.arrowFrom ?? action.to!, corners).length * STEP_MS;
      run = Animated.sequence([Animated.delay(wait), glide(target, CAPTURE_MS), Animated.parallel(settle())]);
    } else {
      run = Animated.parallel(settle());
    }
    run.start();
    return () => {
      run.stop();
      sounds.current.forEach(clearTimeout);
      sounds.current = [];
    };
  }, [steps, target.x, target.y, target.scale, cell]);

  useEffect(() => {
    if (!selectable) { pulse.setValue(0); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 380, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(pulse, { toValue: 0, duration: 380, useNativeDriver: NATIVE_DRIVER }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [selectable]);

  const width = cell * 1.18;
  const height = width * PAWN_RATIO;
  const ring = cell * 1.12;

  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: -width / 2,
        top: -height * PAWN_FOOT,
        width,
        height,
        zIndex: (selectable ? 2000 : 0) + Math.round(target.y),
        pointerEvents: selectable ? 'auto' : 'none',
        transform: [{ translateX: pos.x }, { translateY: pos.y }],
      }}
    >
      {selectable && (
        <Animated.View
          style={{
            position: 'absolute',
            left: (width - ring) / 2,
            top: height * PAWN_FOOT - ring / 2,
            width: ring,
            height: ring,
            borderRadius: ring / 2,
            borderWidth: 3,
            borderColor: '#2B1360',
            backgroundColor: `${SEAT_TONES[seat].base}77`,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.25] }) }],
          }}
        />
      )}
      <Animated.View
        style={{
          transform: [
            { translateY: Animated.add(lift, pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -cell * 0.18] })) },
            { scale },
          ],
        }}
      >
        <Pressable
          onPress={onPress}
          disabled={!selectable}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={selectable ? `Move token ${index + 1}` : undefined}
        >
          <Pawn seat={seat} width={width} />
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

/** A soft glow that breathes over the yard of whoever's turn it is. */
function TurnGlow({ left, top, width, seat, radius }: { left: number; top: number; width: number; seat: number; radius: number }) {
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 650, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(glow, { toValue: 0, duration: 650, useNativeDriver: NATIVE_DRIVER }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, []);
  return (
    <Animated.View
      key={seat}
      style={{
        position: 'absolute', left, top, width, height: width, borderRadius: radius,
        borderWidth: 4, borderColor: '#FFFFFF', opacity: glow, pointerEvents: 'none',
      }}
    />
  );
}

export default function LudoBoard({
  size, corners, variant, tokens, currentSeat, selectable, hiddenSeats, action, rotation, onSelectToken, onHop,
}: Props) {
  const layout = useMemo(() => computeLudoLayout(corners), [corners]);
  const unit = size / layout.size;
  const quarters = layout.grid ? rotation : 0;
  const cell = (layout.grid ? layout.grid.cell : 15) * unit;
  const len = trackLength(corners);
  const finish = finishSteps(corners);

  const pointOf = (seat: number, index: number, step: number): Point => {
    let p: Point;
    if (step < 0) p = layout.homeBase[seat][index];
    else if (step < len) p = layout.ringSquares[globalSquareOf(seat, step, corners)!];
    else if (step >= finish) p = homePoint(layout, seat);
    else p = layout.homeStretch[seat][step - len] ?? homePoint(layout, seat);
    const turned = turnPoint(p, layout.size, quarters);
    return { x: turned.x * unit, y: turned.y * unit };
  };

  // Tokens sharing a square are made smaller and fanned out so all can be seen.
  const groups = new Map<string, string[]>();
  const keyOf = (seat: number, index: number, step: number) =>
    step < 0 ? `yard-${seat}-${index}`
    : step >= finish ? `home-${seat}`
    : step < len ? `ring-${globalSquareOf(seat, step, corners)}`
    : `run-${seat}-${step}`;
  tokens.forEach((list, seat) => {
    if (hiddenSeats.includes(seat)) return;
    list.forEach((step, index) => {
      const key = keyOf(seat, index, step);
      groups.set(key, [...(groups.get(key) ?? []), `${seat}-${index}`]);
    });
  });
  const FAN = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1.5], [0, 1.5], [-1.5, 0], [1.5, 0]];

  const yard = (() => {
    const g = layout.grid;
    if (!g) {
      const c = layout.yardCenter[currentSeat];
      const r = layout.yardRadius ?? 0;
      return c && { left: (c.x - r) * unit, top: (c.y - r) * unit, width: r * 2 * unit, radius: r * unit };
    }
    const [col, row] = g.yardOrigins[currentSeat];
    const centre = turnPoint({ x: g.pad + (col + 3) * g.cell, y: g.pad + (row + 3) * g.cell }, layout.size, quarters);
    const w = g.cell * 6 - 2;
    return { left: (centre.x - w / 2) * unit, top: (centre.y - w / 2) * unit, width: w * unit, radius: g.cell * 0.7 * unit };
  })();

  return (
    <View style={[styles.board, { width: size, height: size }]}>
      <BoardArt layout={layout} corners={corners} variant={variant} rotation={quarters} />
      {yard && <TurnGlow {...yard} seat={currentSeat} />}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'box-none' }]}>
        {tokens.map((list, seat) =>
          hiddenSeats.includes(seat) ? null : list.map((steps, index) => {
            const mates = groups.get(keyOf(seat, index, steps))!;
            const at = mates.indexOf(`${seat}-${index}`);
            const point = pointOf(seat, index, steps);
            const spread = mates.length > 1 ? cell * 0.27 : 0;
            const target: Placed = {
              x: point.x + FAN[at % FAN.length][0] * spread,
              y: point.y + FAN[at % FAN.length][1] * spread,
              scale: mates.length > 1 ? 0.8 : 1,
            };
            return (
              <Sprite
                key={`${seat}-${index}`}
                seat={seat}
                index={index}
                steps={steps}
                target={target}
                pointOf={(step) => pointOf(seat, index, step)}
                cell={cell}
                corners={corners}
                action={action}
                selectable={seat === currentSeat && selectable.includes(index)}
                onPress={() => onSelectToken(index)}
                onHop={onHop}
              />
            );
          }),
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  board: {
    borderRadius: 20,
    boxShadow: '0px 10px 30px rgba(5,0,40,0.55)',
  },
});
