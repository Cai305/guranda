#!/usr/bin/env node
/**
 * Generates src/data/chessPuzzles.json from self-play.
 *
 *   node scripts/generate-chess-puzzles.mjs [targetCount=400] [maxMinutes=12]
 *
 * Needs Node >= 22.18 (runs the TypeScript engine directly). How it works:
 *  1. weak, noisy engine games are played so that real blunders happen;
 *  2. after each move we ask: does the side to move now have ONE clearly best move
 *     that wins material or mates, when the move before was not already losing?
 *  3. the whole solution line is walked (best reply each time) and every step must
 *     be unique by a wide margin, so the player can't be marked wrong for an
 *     equally good alternative;
 *  4. difficulty is estimated from how deep a fresh search has to look to find the
 *     first move.
 * Output format follows the Lichess convention: `fen` is the position BEFORE the
 * opponent's last move and `moves[0]` is that move; the player solves from there.
 */
import { fork } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as E from '../src/components/chess/engine.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '../src/data/chessPuzzles.json');
const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900 };
const BIG = 1e9;

function material(fen) {
  let s = 0;
  for (const ch of fen.split(' ')[0]) {
    const l = ch.toLowerCase();
    if (VAL[l]) s += (ch === l ? -1 : 1) * VAL[l];
  }
  return s;
}
const isMateScore = (s) => Math.abs(s) > E.MATE - 1000;

function scoreAll(depth) {
  const r = E.search({ maxDepth: depth, timeMs: BIG, exact: true, analyse: true });
  return r.all; // sorted best-first
}
function best(depth) {
  return E.search({ maxDepth: depth, timeMs: BIG, analyse: true });
}

function playGame() {
  E.newGame();
  E.setPosition([]);
  const moves = [];
  const fens = [E.getFen()];
  const randomPlies = 4 + Math.floor(Math.random() * 6);
  while (moves.length < 130) {
    const legal = E.legalMovesUci();
    if (!legal.length) break;
    let uci;
    if (moves.length < randomPlies || Math.random() < 0.04) {
      uci = legal[Math.floor(Math.random() * legal.length)];
    } else {
      const all = E.search({ maxDepth: 2, timeMs: BIG, exact: true, analyse: true }).all;
      let pick = all[0], pv = -Infinity;
      for (const c of all) {
        const v = Math.abs(c.score) > E.MATE - 1000 ? c.score : c.score + gauss() * 130;
        if (v > pv) { pv = v; pick = c; }
      }
      uci = pick.move;
    }
    E.playUci(uci);
    moves.push(uci);
    fens.push(E.getFen());
  }
  return { moves, fens };
}
function gauss() {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Try to turn the position after `moves[n-1]` into a puzzle. */
function tryPuzzle(fens, moves, n) {
  const before = fens[n - 1], start = fens[n], oppMove = moves[n - 1];

  // quick filter: the side to move must have something big
  E.setFen(start);
  const quick = best(3);
  if (!quick.move || (quick.score < 250 && !isMateScore(quick.score))) return null;
  if (quick.score < 0) return null;

  // the player who just moved must not already have been losing
  E.setFen(before);
  const sb = best(4).score;
  if (sb < -150) return null;

  // unique best move at the start
  E.setFen(start);
  const first = scoreAll(5);
  if (first.length < 2) return null;
  const s1 = first[0].score, s2 = first[1].score;
  if (s1 < 250 && !isMateScore(s1)) return null;
  if (s1 - s2 < 200) return null;

  // walk the solution
  const startMat = material(start);
  const userIsWhite = start.split(' ')[1] === 'w';
  const gain = (fen) => (userIsWhite ? 1 : -1) * (material(fen) - startMat);
  const line = [];
  let userMoves = 0, mate = false, ok = false;
  E.setFen(start);
  for (let k = 0; k < 3; k++) {
    const cands = k === 0 ? first : scoreAll(5);
    if (cands.length < 2 && k > 0) return null;
    if (k > 0 && cands[0].score - (cands[1]?.score ?? -E.MATE) < 150) return null;
    const u = cands[0].move;
    if (!E.playUci(u)) return null;
    line.push(u);
    userMoves++;
    if (E.legalMovesUci().length === 0) {
      if (E.isInCheck()) { mate = true; ok = true; }
      break; // stalemate => reject below
    }
    const reply = best(6);
    if (!reply.move || !E.playUci(reply.move)) return null;
    if (E.legalMovesUci().length === 0) return null; // opponent stalemated or got mated oddly
    if (!mate && gain(E.getFen()) >= 250) { line.push(reply.move); ok = true; break; }
    line.push(reply.move);
  }
  if (!ok) return null;
  if (!mate) line.pop(); // a material puzzle ends on the player's move
  if (mate && line.length % 2 === 0) line.pop();
  if (line.length % 2 === 0) return null;

  // how deep must a fresh search look to find the first move?
  let found = 0;
  for (let d = 1; d <= 7 && !found; d++) {
    E.newGame();
    E.setFen(start);
    const r = best(d);
    if (r.move === line[0] && (r.score >= 200 || isMateScore(r.score))) found = d;
  }
  if (!found) return null;
  // a free capture that depth 1 already sees is not worth a puzzle
  if (!mate && line.length === 1 && found < 2) return null;

  const userCount = (line.length + 1) / 2;
  const theme = mate ? `mate${userCount}` : 'material';
  const rating = Math.min(2300, Math.max(600, 650 + 130 * (found - 1) + 90 * (userCount - 1) + (mate ? 40 : 0)));
  return { fen: before, moves: [oppMove, ...line], rating, theme, depth: found };
}

// ── worker ─────────────────────────────────────────────────────────────────
if (process.argv[2] === 'worker') {
  const deadline = Date.now() + Number(process.argv[3]) * 60_000;
  const seen = new Set();
  let games = 0;
  while (Date.now() < deadline) {
    const { moves, fens } = playGame();
    games++;
    for (let n = 12; n < moves.length - 2; n++) {
      if (Date.now() > deadline) break;
      if (seen.has(fens[n])) continue;
      seen.add(fens[n]);
      let p = null;
      try { p = tryPuzzle(fens, moves, n); } catch { p = null; }
      if (p) process.send?.({ type: 'puzzle', puzzle: p });
    }
  }
  process.send?.({ type: 'done', games });
  process.exit(0);
}

// ── coordinator ────────────────────────────────────────────────────────────
const target = Number(process.argv[2] || 400);
const minutes = Number(process.argv[3] || 12);
const workers = Math.max(1, Math.min(8, os.cpus().length - 1));
const found = [];
const seenFen = new Set();
let alive = workers, totalGames = 0;
console.log(`generating up to ${target} puzzles with ${workers} workers for ${minutes} min…`);

function finish() {
  // keep a balanced set: cap each theme at 40% and each 200-point rating band at 30% of the target
  const themeCap = Math.ceil(target * 0.4), bandCap = Math.ceil(target * 0.3);
  const themeN = {}, bandN = {};
  let picked = [];
  for (const p of found.sort(() => Math.random() - 0.5)) {
    const band = Math.floor(p.rating / 200);
    if ((themeN[p.theme] || 0) >= themeCap || (bandN[band] || 0) >= bandCap) continue;
    themeN[p.theme] = (themeN[p.theme] || 0) + 1;
    bandN[band] = (bandN[band] || 0) + 1;
    picked.push(p);
  }
  picked = picked.slice(0, target).sort((a, b) => a.rating - b.rating);
  picked.forEach((p, i) => { p.id = `g${String(i + 1).padStart(3, '0')}`; delete p.depth; });
  writeFileSync(OUT, JSON.stringify(picked));
  const themes = picked.reduce((m, p) => ((m[p.theme] = (m[p.theme] || 0) + 1), m), {});
  console.log(`wrote ${picked.length} puzzles (${totalGames} games)`, themes,
    'rating range', picked[0]?.rating, '-', picked[picked.length - 1]?.rating);
  process.exit(0);
}

for (let i = 0; i < workers; i++) {
  const w = fork(fileURLToPath(import.meta.url), ['worker', String(minutes)], { execArgv: [] });
  w.on('message', (m) => {
    if (m.type === 'puzzle') {
      if (seenFen.has(m.puzzle.fen)) return;
      seenFen.add(m.puzzle.fen);
      found.push(m.puzzle);
      if (found.length % 25 === 0) console.log(`  ${found.length} candidates…`);
    } else if (m.type === 'done') {
      totalGames += m.games;
    }
  });
  w.on('exit', () => { if (--alive === 0) finish(); });
}
