// The board itself: everything that doesn't move.
import React from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, Polygon, Rect, Stop } from 'react-native-svg';
import { arrowSquares, LudoVariant } from '@mxit2/types';
import { centerWedgePoints, entrySquareIndices, starSquareIndices, LudoLayout } from '../../config/ludoLayout';
import { LUDO, SEAT_TONES } from './ludoStyle';

const LINE = '#C9BDEB';

/** An 8-point star: it looks the same however the board is turned. */
function starPoints(x: number, y: number, outer: number) {
  return Array.from({ length: 16 }, (_, i) => {
    const r = i % 2 ? outer * 0.48 : outer;
    const a = (i / 16) * Math.PI * 2;
    return `${x + r * Math.cos(a)},${y + r * Math.sin(a)}`;
  }).join(' ');
}

/** An arrow of width `s` centred on (x, y), pointing along `angle` degrees. */
function Arrow({ x, y, s, angle, fill }: { x: number; y: number; s: number; angle: number; fill: string }) {
  const h = s / 2;
  return (
    <Path
      d={`M${-h} ${-h * 0.35} H0 V${-h * 0.8} L${h} 0 L0 ${h * 0.8} V${h * 0.35} H${-h} Z`}
      fill={fill}
      transform={`translate(${x} ${y}) rotate(${angle})`}
    />
  );
}

function Gradients({ corners }: { corners: number }) {
  return (
    <Defs>
      <LinearGradient id="lbRim" x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor="#FFF0A8" />
        <Stop offset="0.5" stopColor="#FFC21C" />
        <Stop offset="1" stopColor="#B86E00" />
      </LinearGradient>
      {SEAT_TONES.slice(0, corners).map((t, i) => (
        <LinearGradient key={i} id={`lbSeat${i}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={t.light} />
          <Stop offset="0.4" stopColor={t.base} />
          <Stop offset="1" stopColor={t.dark} />
        </LinearGradient>
      ))}
    </Defs>
  );
}

function BoardArt({ layout, corners, variant, rotation }: {
  layout: LudoLayout;
  corners: number;
  variant: LudoVariant;
  /** Quarter turns clockwise (classic board only). */
  rotation: number;
}) {
  const size = layout.size;
  const track = layout.trackLength;
  const stars = starSquareIndices(corners, track);
  const entries = entrySquareIndices(corners, track);
  const arrows = variant === 'arrow' ? arrowSquares(corners) : [];
  const heading = (i: number) => {
    const a = layout.ringSquares[i];
    const b = layout.ringSquares[(i + 1) % track];
    return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  };

  const marks = (cell: number) => (
    <>
      {stars.map((i) => {
        const p = layout.ringSquares[i];
        return <Polygon key={`star${i}`} points={starPoints(p.x, p.y, cell * 0.4)} fill={LUDO.gold} stroke="#B86E00" strokeWidth={0.9} />;
      })}
      {entries.map((i, seat) => {
        const p = layout.ringSquares[i];
        return (
          <G key={`entry${seat}`}>
            <Rect x={p.x - cell / 2 + 0.6} y={p.y - cell / 2 + 0.6} width={cell - 1.2} height={cell - 1.2} rx={cell * 0.18} fill={`url(#lbSeat${seat})`} />
            <Arrow x={p.x} y={p.y} s={cell * 0.66} angle={heading(i)} fill="#FFFFFF" />
          </G>
        );
      })}
      {arrows.map((i) => {
        const p = layout.ringSquares[i];
        return (
          <G key={`arrow${i}`}>
            <Circle cx={p.x} cy={p.y} r={cell * 0.43} fill="#7C3AED" />
            <Arrow x={p.x} y={p.y} s={cell * 0.6} angle={heading(i)} fill="#FFF27A" />
          </G>
        );
      })}
    </>
  );

  const g = layout.grid;
  if (g) {
    const { cell, pad } = g;
    const mid = size / 2;
    const tile = (c: number, r: number) => ({ x: pad + c * cell + 0.6, y: pad + r * cell + 0.6, width: cell - 1.2, height: cell - 1.2, rx: cell * 0.18 });
    return (
      <Svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`}>
        <Gradients corners={corners} />
        <Rect x={0} y={0} width={size} height={size} rx={22} fill="url(#lbRim)" />
        <Rect x={pad * 0.62} y={pad * 0.62} width={size - pad * 1.24} height={size - pad * 1.24} rx={12} fill="#2B1360" />
        <G transform={`rotate(${rotation * 90} ${mid} ${mid})`}>
          <Rect x={pad} y={pad} width={cell * 15} height={cell * 15} rx={6} fill="#EDE7FF" />
          {g.yardOrigins.map(([c, r], seat) => {
            const x = pad + c * cell, y = pad + r * cell, w = cell * 6;
            return (
              <G key={`yard${seat}`}>
                <Rect x={x + 1} y={y + 1} width={w - 2} height={w - 2} rx={cell * 0.7} fill={`url(#lbSeat${seat})`} />
                <Rect x={x + cell * 0.85} y={y + cell * 0.95} width={w - cell * 1.7} height={w - cell * 1.7} rx={cell * 0.9} fill="rgba(0,0,0,0.22)" />
                <Rect x={x + cell * 0.85} y={y + cell * 0.82} width={w - cell * 1.7} height={w - cell * 1.7} rx={cell * 0.9} fill="#FFFFFF" />
              </G>
            );
          })}
          {layout.homeBase.map((slots, seat) =>
            slots.map((p, i) => (
              <G key={`slot${seat}${i}`}>
                <Circle cx={p.x} cy={p.y} r={cell * 0.6} fill={SEAT_TONES[seat].base} opacity={0.22} />
                <Circle cx={p.x} cy={p.y} r={cell * 0.6} fill="none" stroke={SEAT_TONES[seat].base} strokeWidth={1.6} />
              </G>
            )),
          )}
          {g.ringCells.map(([c, r], i) => (
            <Rect key={`ring${i}`} {...tile(c, r)} fill="#FFFFFF" stroke={LINE} strokeWidth={0.9} />
          ))}
          {g.stretchCells.map((cells, seat) =>
            cells.map(([c, r], i) => <Rect key={`run${seat}${i}`} {...tile(c, r)} fill={`url(#lbSeat${seat})`} />),
          )}
          {g.centerTriangles.map((points, seat) => (
            <Polygon key={`home${seat}`} points={points} fill={`url(#lbSeat${seat})`} stroke="#FFFFFF" strokeWidth={1.4} strokeLinejoin="round" />
          ))}
          <Circle cx={mid} cy={mid} r={cell * 0.52} fill="url(#lbRim)" stroke="#FFFFFF" strokeWidth={1.4} />
          <Polygon points={starPoints(mid, mid, cell * 0.33)} fill="#FFFFFF" />
          {marks(cell)}
        </G>
      </Svg>
    );
  }

  // Six and eight player boards: the track runs round the edge, and each
  // seat's home run leads from it to a shared hub.
  const hub = size * 0.075;
  const CELL = layout.cellSize!;
  const radius = layout.yardRadius!;
  const c = layout.center;
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`}>
      <Gradients corners={corners} />
      <Rect x={1} y={1} width={size - 2} height={size - 2} rx={24} fill="url(#lbRim)" />
      <Rect x={6} y={6} width={size - 12} height={size - 12} rx={18} fill="#EDE7FF" />
      {Array.from({ length: corners }, (_, seat) => (
        <Polygon key={`wedge${seat}`} points={centerWedgePoints(layout, seat, hub)} fill={`url(#lbSeat${seat})`} stroke="#FFF" strokeWidth={0.8} />
      ))}
      <Circle cx={c.x} cy={c.y} r={hub * 0.3} fill="url(#lbRim)" />
      {layout.homeStretch.map((cells, seat) => {
        // A soft lane from the track to the hub ties the home squares together.
        const reach = (cells.length + 1) / cells.length;
        const x = c.x + (cells[0].x - c.x) * reach, y = c.y + (cells[0].y - c.y) * reach;
        return <Path key={`lane${seat}`} d={`M${x} ${y} L${c.x + (x - c.x) * 0.16} ${c.y + (y - c.y) * 0.16}`} stroke={SEAT_TONES[seat].base} strokeWidth={CELL} strokeOpacity={0.28} />;
      })}
      {layout.homeStretch.map((cells, seat) =>
        // The last step is the hub itself, so it isn't drawn as a square.
        cells.slice(0, -1).map((p, i) => (
          <Rect key={`run${seat}${i}`} x={p.x - CELL / 2} y={p.y - CELL / 2} width={CELL} height={CELL} rx={3} fill={`url(#lbSeat${seat})`} />
        )),
      )}
      {layout.ringSquares.map((p, i) => (
        <Rect key={`ring${i}`} x={p.x - CELL / 2} y={p.y - CELL / 2} width={CELL} height={CELL} rx={3} fill="#FFFFFF" stroke={LINE} strokeWidth={0.8} />
      ))}
      {layout.yardCenter.map((yc, seat) => (
        <G key={`yard${seat}`}>
          <Circle cx={yc.x} cy={yc.y} r={radius} fill={`url(#lbSeat${seat})`} />
          <Circle cx={yc.x} cy={yc.y} r={radius * 0.82} fill="#FFFFFF" />
          {layout.homeBase[seat].map((slot, i) => (
            <Circle key={i} cx={slot.x} cy={slot.y} r={radius * 0.27} fill={SEAT_TONES[seat].base} fillOpacity={0.2} stroke={SEAT_TONES[seat].base} strokeWidth={1.4} />
          ))}
        </G>
      ))}
      {marks(CELL)}
    </Svg>
  );
}

export default React.memo(BoardArt);
