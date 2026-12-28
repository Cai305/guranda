// Generates the chess sound effects as small 16-bit mono WAV files.
// Run: node scripts/make-chess-sounds.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 22050;
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'chess', 'sounds');
fs.mkdirSync(out, { recursive: true });

let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;

// A wooden "knock": a short noise burst through a resonant low-pass plus a
// quickly decaying low sine body.
function knock({ freq = 190, noise = 0.55, decay = 0.045, len = 0.12, gain = 0.9, start = 0, into }) {
  const n = Math.floor(len * RATE);
  const s0 = Math.floor(start * RATE);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const env = Math.exp(-t / decay);
    lp += (rnd() - lp) * 0.28;
    const body = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / (decay * 1.4));
    const click = i < 90 ? (rnd() * (1 - i / 90)) * 0.5 : 0;
    const v = (lp * noise + body * 0.75) * env * gain + click;
    into[s0 + i] = (into[s0 + i] || 0) + v;
  }
}
function tone({ freq, len = 0.18, decay = 0.09, gain = 0.5, start = 0, into }) {
  const n = Math.floor(len * RATE);
  const s0 = Math.floor(start * RATE);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / 0.004) * Math.exp(-t / decay);
    const v = (Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(2 * Math.PI * freq * 2 * t)) * env * gain;
    into[s0 + i] = (into[s0 + i] || 0) + v;
  }
}
function write(name, samples) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v || 0));
  const scale = peak > 0 ? 0.85 / peak : 1;
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, (samples[i] || 0) * scale)) * 32767), 44 + i * 2);
  fs.writeFileSync(path.join(out, name + '.wav'), buf);
  console.log(name, buf.length, 'bytes');
}
const buf = (sec) => new Float32Array(Math.floor(sec * RATE));

{ const b = buf(0.14); knock({ into: b }); write('move', b); }
{ const b = buf(0.2); knock({ freq: 150, noise: 0.9, decay: 0.07, len: 0.18, gain: 1, into: b }); knock({ freq: 260, noise: 0.5, decay: 0.03, len: 0.1, gain: 0.6, start: 0.012, into: b }); write('capture', b); }
{ const b = buf(0.3); knock({ into: b }); knock({ freq: 230, start: 0.11, gain: 0.8, into: b }); write('castle', b); }
{ const b = buf(0.34); knock({ into: b }); tone({ freq: 880, len: 0.2, decay: 0.07, gain: 0.35, start: 0.07, into: b }); tone({ freq: 1175, len: 0.2, decay: 0.07, gain: 0.3, start: 0.13, into: b }); write('check', b); }
{ const b = buf(0.9); [523.25, 659.25, 783.99].forEach((f, i) => tone({ freq: f, len: 0.5, decay: 0.22, gain: 0.4, start: i * 0.12, into: b })); write('start', b); }
{ const b = buf(1.1); [783.99, 659.25, 523.25, 392].forEach((f, i) => tone({ freq: f, len: 0.55, decay: 0.2, gain: 0.4, start: i * 0.14, into: b })); write('end', b); }
{ const b = buf(0.12); tone({ freq: 1500, len: 0.1, decay: 0.03, gain: 0.5, into: b }); write('lowtime', b); }
