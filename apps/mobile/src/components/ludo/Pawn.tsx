import React, { useId } from 'react';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, Stop } from 'react-native-svg';
import { SEAT_TONES } from './ludoStyle';

/** The height of a pawn relative to its width, and where its base sits inside it. */
export const PAWN_RATIO = 1.3;
export const PAWN_FOOT = 0.82;

/** A glossy standing peg. */
export default function Pawn({ seat, width }: { seat: number; width: number }) {
  const tone = SEAT_TONES[seat % SEAT_TONES.length];
  const id = `pawn${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <Svg width={width} height={width * PAWN_RATIO} viewBox="0 0 40 52">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={tone.light} />
          <Stop offset="0.45" stopColor={tone.base} />
          <Stop offset="1" stopColor={tone.dark} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={20} cy={45} rx={16} ry={6} fill="rgba(20,8,60,0.35)" />
      <Ellipse cx={20} cy={42.5} rx={14} ry={6.5} fill={tone.dark} stroke="#FFFFFF" strokeWidth={2} />
      <Path d="M10 42 C11 35 15.5 30 15.5 23 L24.500 23 C24.500 30 29 35 30 42 C25 46 15 46 10 42 Z" fill={`url(#${id})`} stroke="#FFFFFF" strokeWidth={2} strokeLinejoin="round" />
      <Circle cx={20} cy={16} r={12} fill={`url(#${id})`} stroke="#FFFFFF" strokeWidth={2.2} />
      <Ellipse cx={15.800} cy={11.500} rx={4} ry={3} fill="rgba(255,255,255,0.7)" />
    </Svg>
  );
}
