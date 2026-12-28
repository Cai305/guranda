/**
 * A small, fast chess engine for the practice bots.
 *
 * chess.js is the rules authority for the game screen; this module exists only to
 * *choose moves*, and it has to be quick on a phone, so it uses its own 0x88 board
 * with make/unmake instead of chess.js's object-heavy move generation.
 *
 *   - legal moves via pseudo-legal generation + king-safety check
 *   - iterative-deepening negamax with alpha-beta, PVS, late-move reductions,
 *     null-move pruning, check extensions and a transposition table
 *   - quiescence search on captures, tapered piece-square evaluation with pawn
 *     structure, bishop pair, open files and a mop-up term for won endgames
 *   - repetition and 50-move awareness (the bot dodges draws when it is ahead)
 *
 * The module keeps one position in module state (searches are synchronous and one
 * at a time); callers set the position, then search. No imports on purpose, so it
 * can also be exercised straight from Node in tests.
 */

export const MATE = 30000;
const MATE_BOUND = MATE - 1000;
const INF = 32000;

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const FILES = 'abcdefgh';
const PROMO_LETTER = ['', '', 'n', 'b', 'r', 'q'];

export function sqName(sq: number): string { return FILES[sq & 7] + ((sq >> 4) + 1); }
export function sqIndex(name: string): number { return (name.charCodeAt(1) - 49) * 16 + (name.charCodeAt(0) - 97); }

// ── Zobrist keys (deterministic) ────────────────────────────────────────────
let seed = 0x2545f491;
function rnd(): number {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  return seed | 0;
}
const ZP_A = new Int32Array(16 * 128), ZP_B = new Int32Array(16 * 128);
const ZC_A = new Int32Array(16), ZC_B = new Int32Array(16);
const ZE_A = new Int32Array(128), ZE_B = new Int32Array(128);
for (let i = 0; i < ZP_A.length; i++) { ZP_A[i] = rnd(); ZP_B[i] = rnd(); }
for (let i = 0; i < 16; i++) { ZC_A[i] = rnd(); ZC_B[i] = rnd(); }
for (let i = 0; i < 128; i++) { ZE_A[i] = rnd(); ZE_B[i] = rnd(); }
const ZS_A = rnd(), ZS_B = rnd();

// ── position state ─────────────────────────────────────────────────────────
const board = new Int8Array(128);   // 0 empty; white 1..6, black 9..14 (colour bit = 8)
let side = 0;                        // 0 white, 1 black
let castle = 0;                      // 1 WK, 2 WQ, 4 BK, 8 BQ
let ep = -1;
let half = 0;
let hA = 0, hB = 0;
const kingSq = [0, 0];

const MAXSTACK = 2048;
let sp = 0;
const uMove = new Int32Array(MAXSTACK);
const uCap = new Int8Array(MAXSTACK);
const uCastle = new Int8Array(MAXSTACK);
const uEp = new Int16Array(MAXSTACK);
const uHalf = new Int16Array(MAXSTACK);
const hashA = new Int32Array(MAXSTACK);
const hashB = new Int32Array(MAXSTACK);

const CM = new Int8Array(128).fill(15);
CM[4] = 15 & ~3; CM[7] = 15 & ~1; CM[0] = 15 & ~2;
CM[116] = 15 & ~12; CM[119] = 15 & ~4; CM[112] = 15 & ~8;

const KN = [31, 33, 14, 18, -31, -33, -14, -18];
const KG = [1, -1, 16, -16, 17, 15, -17, -15];
const BD = [17, 15, -17, -15];
const RD = [1, -1, 16, -16];

function recomputeHash() {
  hA = 0; hB = 0;
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) continue;
    const p = board[sq];
    if (p) { hA ^= ZP_A[p * 128 + sq]; hB ^= ZP_B[p * 128 + sq]; }
  }
  if (side) { hA ^= ZS_A; hB ^= ZS_B; }
  hA ^= ZC_A[castle]; hB ^= ZC_B[castle];
  if (ep >= 0) { hA ^= ZE_A[ep]; hB ^= ZE_B[ep]; }
}

const PIECE_FROM_CHAR: Record<string, number> = {
  p: P, n: N, b: B, r: R, q: Q, k: K,
};

export function setFen(fen: string): boolean {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 2) return false;
  board.fill(0);
  const rows = parts[0].split('/');
  if (rows.length !== 8) return false;
  for (let r = 0; r < 8; r++) {
    const rank = 7 - r;
    let f = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') { f += Number(ch); continue; }
      const t = PIECE_FROM_CHAR[ch.toLowerCase()];
      if (!t || f > 7) return false;
      const colour = ch === ch.toLowerCase() ? 1 : 0;
      const sq = rank * 16 + f;
      board[sq] = t | (colour << 3);
      if (t === K) kingSq[colour] = sq;
      f++;
    }
    if (f !== 8) return false;
  }
  side = parts[1] === 'b' ? 1 : 0;
  castle = 0;
  const c = parts[2] ?? '-';
  if (c.includes('K')) castle |= 1;
  if (c.includes('Q')) castle |= 2;
  if (c.includes('k')) castle |= 4;
  if (c.includes('q')) castle |= 8;
  ep = parts[3] && parts[3] !== '-' ? sqIndex(parts[3]) : -1;
  half = Number(parts[4] ?? 0) || 0;
  sp = 0;
  recomputeHash();
  hashA[0] = hA; hashB[0] = hB;
  return true;
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ── attacks ────────────────────────────────────────────────────────────────
function attacked(sq: number, by: number): boolean {
  if (by === 0) {
    let s = sq - 15; if (!(s & 0x88) && board[s] === P) return true;
    s = sq - 17; if (!(s & 0x88) && board[s] === P) return true;
  } else {
    let s = sq + 15; if (!(s & 0x88) && board[s] === (P | 8)) return true;
    s = sq + 17; if (!(s & 0x88) && board[s] === (P | 8)) return true;
  }
  const hi = by << 3;
  for (let i = 0; i < 8; i++) {
    const s = sq + KN[i];
    if (!(s & 0x88) && board[s] === (N | hi)) return true;
  }
  for (let i = 0; i < 8; i++) {
    const s = sq + KG[i];
    if (!(s & 0x88) && board[s] === (K | hi)) return true;
  }
  for (let i = 0; i < 4; i++) {
    const d = BD[i];
    let s = sq + d;
    while (!(s & 0x88)) {
      const p = board[s];
      if (p) { if (p === (B | hi) || p === (Q | hi)) return true; break; }
      s += d;
    }
  }
  for (let i = 0; i < 4; i++) {
    const d = RD[i];
    let s = sq + d;
    while (!(s & 0x88)) {
      const p = board[s];
      if (p) { if (p === (R | hi) || p === (Q | hi)) return true; break; }
      s += d;
    }
  }
  return false;
}

// ── move generation ────────────────────────────────────────────────────────
// move = from | to<<8 | promo<<16 | flags<<20 ; flags: 1 capture, 2 en passant, 4 castle, 8 double push
function gen(buf: Int32Array, capturesOnly: boolean): number {
  let n = 0;
  const us = side;
  const dir = us === 0 ? 16 : -16;
  const startRank = us === 0 ? 1 : 6;
  const promoRank = us === 0 ? 6 : 1;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = r * 16 + f;
      const p = board[sq];
      if (!p || (p >> 3) !== us) continue;
      const t = p & 7;
      if (t === P) {
        const one = sq + dir;
        if (board[one] === 0) {
          if (r === promoRank) {
            buf[n++] = sq | (one << 8) | (Q << 16);
            if (!capturesOnly) {
              buf[n++] = sq | (one << 8) | (R << 16);
              buf[n++] = sq | (one << 8) | (B << 16);
              buf[n++] = sq | (one << 8) | (N << 16);
            }
          } else if (!capturesOnly) {
            buf[n++] = sq | (one << 8);
            if (r === startRank && board[one + dir] === 0) buf[n++] = sq | ((one + dir) << 8) | (8 << 20);
          }
        }
        for (let k = -1; k <= 1; k += 2) {
          const to = sq + dir + k;
          if (to & 0x88) continue;
          const c = board[to];
          if (c && (c >> 3) !== us) {
            if (r === promoRank) {
              buf[n++] = sq | (to << 8) | (Q << 16) | (1 << 20);
              buf[n++] = sq | (to << 8) | (R << 16) | (1 << 20);
              buf[n++] = sq | (to << 8) | (B << 16) | (1 << 20);
              buf[n++] = sq | (to << 8) | (N << 16) | (1 << 20);
            } else {
              buf[n++] = sq | (to << 8) | (1 << 20);
            }
          } else if (!c && to === ep) {
            buf[n++] = sq | (to << 8) | (3 << 20);
          }
        }
      } else if (t === N || t === K) {
        const offs = t === N ? KN : KG;
        for (let i = 0; i < 8; i++) {
          const to = sq + offs[i];
          if (to & 0x88) continue;
          const c = board[to];
          if (c === 0) { if (!capturesOnly) buf[n++] = sq | (to << 8); }
          else if ((c >> 3) !== us) buf[n++] = sq | (to << 8) | (1 << 20);
        }
      } else {
        const dirs = t === B ? BD : t === R ? RD : KG;
        for (let i = 0; i < dirs.length; i++) {
          const d = dirs[i];
          let to = sq + d;
          while (!(to & 0x88)) {
            const c = board[to];
            if (c === 0) { if (!capturesOnly) buf[n++] = sq | (to << 8); }
            else {
              if ((c >> 3) !== us) buf[n++] = sq | (to << 8) | (1 << 20);
              break;
            }
            to += d;
          }
        }
      }
    }
  }
  if (!capturesOnly) {
    if (us === 0) {
      if ((castle & 1) && board[5] === 0 && board[6] === 0 && !attacked(4, 1) && !attacked(5, 1) && !attacked(6, 1))
        buf[n++] = 4 | (6 << 8) | (4 << 20);
      if ((castle & 2) && board[3] === 0 && board[2] === 0 && board[1] === 0 && !attacked(4, 1) && !attacked(3, 1) && !attacked(2, 1))
        buf[n++] = 4 | (2 << 8) | (4 << 20);
    } else {
      if ((castle & 4) && board[117] === 0 && board[118] === 0 && !attacked(116, 0) && !attacked(117, 0) && !attacked(118, 0))
        buf[n++] = 116 | (118 << 8) | (4 << 20);
      if ((castle & 8) && board[115] === 0 && board[114] === 0 && board[113] === 0 && !attacked(116, 0) && !attacked(115, 0) && !attacked(114, 0))
        buf[n++] = 116 | (114 << 8) | (4 << 20);
    }
  }
  return n;
}

// ── make / unmake ──────────────────────────────────────────────────────────
function make(m: number): boolean {
  const from = m & 0xff, to = (m >> 8) & 0xff, promo = (m >> 16) & 15, fl = (m >> 20) & 15;
  const p = board[from];
  let cap = board[to];
  uMove[sp] = m; uCastle[sp] = castle; uEp[sp] = ep; uHalf[sp] = half;
  if (ep >= 0) { hA ^= ZE_A[ep]; hB ^= ZE_B[ep]; }
  hA ^= ZC_A[castle]; hB ^= ZC_B[castle];
  hA ^= ZP_A[p * 128 + from]; hB ^= ZP_B[p * 128 + from];
  board[from] = 0;
  if (fl & 2) {
    const cs = to + (side === 0 ? -16 : 16);
    cap = board[cs];
    hA ^= ZP_A[cap * 128 + cs]; hB ^= ZP_B[cap * 128 + cs];
    board[cs] = 0;
  } else if (cap) {
    hA ^= ZP_A[cap * 128 + to]; hB ^= ZP_B[cap * 128 + to];
  }
  uCap[sp] = cap;
  const placed = promo ? (promo | (side << 3)) : p;
  board[to] = placed;
  hA ^= ZP_A[placed * 128 + to]; hB ^= ZP_B[placed * 128 + to];
  if (fl & 4) {
    const rf = to > from ? to + 1 : to - 2;
    const rt = to > from ? to - 1 : to + 1;
    const rk = board[rf];
    board[rf] = 0; board[rt] = rk;
    hA ^= ZP_A[rk * 128 + rf] ^ ZP_A[rk * 128 + rt];
    hB ^= ZP_B[rk * 128 + rf] ^ ZP_B[rk * 128 + rt];
  }
  if ((p & 7) === K) kingSq[side] = to;
  castle &= CM[from] & CM[to];
  ep = fl & 8 ? (from + to) >> 1 : -1;
  if (ep >= 0) { hA ^= ZE_A[ep]; hB ^= ZE_B[ep]; }
  hA ^= ZC_A[castle]; hB ^= ZC_B[castle];
  half = (p & 7) === P || cap ? 0 : half + 1;
  side ^= 1;
  hA ^= ZS_A; hB ^= ZS_B;
  sp++;
  hashA[sp] = hA; hashB[sp] = hB;
  if (attacked(kingSq[side ^ 1], side)) { unmake(); return false; }
  return true;
}

function unmake() {
  sp--;
  const m = uMove[sp];
  const from = m & 0xff, to = (m >> 8) & 0xff, promo = (m >> 16) & 15, fl = (m >> 20) & 15;
  side ^= 1;
  const placed = board[to];
  const p = promo ? (P | (side << 3)) : placed;
  board[from] = p;
  if (fl & 2) {
    board[to] = 0;
    board[to + (side === 0 ? -16 : 16)] = uCap[sp];
  } else {
    board[to] = uCap[sp];
  }
  if (fl & 4) {
    const rf = to > from ? to + 1 : to - 2;
    const rt = to > from ? to - 1 : to + 1;
    board[rf] = board[rt]; board[rt] = 0;
  }
  if ((p & 7) === K) kingSq[side] = from;
  castle = uCastle[sp]; ep = uEp[sp]; half = uHalf[sp];
  hA = hashA[sp]; hB = hashB[sp];
}

function makeNull() {
  uMove[sp] = 0; uEp[sp] = ep; uHalf[sp] = half; uCastle[sp] = castle;
  if (ep >= 0) { hA ^= ZE_A[ep]; hB ^= ZE_B[ep]; }
  ep = -1; half = 0; side ^= 1;
  hA ^= ZS_A; hB ^= ZS_B;
  sp++;
  hashA[sp] = hA; hashB[sp] = hB;
}
function unmakeNull() {
  sp--;
  side ^= 1;
  ep = uEp[sp]; half = uHalf[sp];
  hA = hashA[sp]; hB = hashB[sp];
}

function isRepetition(): boolean {
  const lim = Math.max(0, sp - half);
  for (let i = sp - 2; i >= lim; i -= 2) {
    if (hashA[i] === hA && hashB[i] === hB) return true;
  }
  return false;
}

// ── evaluation ─────────────────────────────────────────────────────────────
const VAL = [0, 100, 320, 330, 500, 900, 0];
const PST_P = [
  0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
  0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0,
];
const PST_N = [
  -50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
  -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50,
];
const PST_B = [
  -20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
  -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20,
];
const PST_R = [
  0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0,
];
const PST_Q = [
  -20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20,
];
const PST_KM = [
  -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20,
];
const PST_KE = [
  -50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50,
];
const PST = [[], PST_P, PST_N, PST_B, PST_R, PST_Q];
const PASSED = [0, 5, 10, 20, 35, 60, 100, 0];

const pawnCnt = [new Int8Array(8), new Int8Array(8)];
const pawnFront = [new Int8Array(8), new Int8Array(8)]; // white: max rank, black: min rank
const pawnList = [new Int16Array(16), new Int16Array(16)];
const rookList = [new Int16Array(10), new Int16Array(10)];

function evaluate(): number {
  let score = 0, kmg = 0, keg = 0, phase = 0, matW = 0, matB = 0;
  let bishopsW = 0, bishopsB = 0, np0 = 0, np1 = 0, nr0 = 0, nr1 = 0;
  pawnCnt[0].fill(0); pawnCnt[1].fill(0);
  pawnFront[0].fill(-1); pawnFront[1].fill(8);
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = r * 16 + f;
      const p = board[sq];
      if (!p) continue;
      const t = p & 7;
      const black = p >> 3;
      if (t === K) {
        const ix = black ? r * 8 + f : (7 - r) * 8 + f;
        if (black) { kmg -= PST_KM[ix]; keg -= PST_KE[ix]; } else { kmg += PST_KM[ix]; keg += PST_KE[ix]; }
        continue;
      }
      const v = VAL[t];
      const ix = black ? r * 8 + f : (7 - r) * 8 + f;
      const s = v + PST[t][ix];
      if (black) { score -= s; matB += v; } else { score += s; matW += v; }
      if (t === P) {
        pawnCnt[black][f]++;
        if (black) { if (r < pawnFront[1][f]) pawnFront[1][f] = r; pawnList[1][np1++] = sq; }
        else { if (r > pawnFront[0][f]) pawnFront[0][f] = r; pawnList[0][np0++] = sq; }
      } else if (t === N) phase += 1;
      else if (t === B) { phase += 1; if (black) bishopsB++; else bishopsW++; }
      else if (t === R) { phase += 2; if (black) rookList[1][nr1++] = sq; else rookList[0][nr0++] = sq; }
      else if (t === Q) phase += 4;
    }
  }
  if (bishopsW >= 2) score += 30;
  if (bishopsB >= 2) score -= 30;

  // pawn structure
  for (let i = 0; i < np0; i++) {
    const sq = pawnList[0][i], f = sq & 7, r = sq >> 4;
    if (pawnCnt[0][f] > 1) score -= 8;
    const l = f > 0 ? pawnCnt[0][f - 1] : 0, rr = f < 7 ? pawnCnt[0][f + 1] : 0;
    if (!l && !rr) score -= 10;
    // passed: no black pawn on f-1..f+1 with rank > r
    let passed = true;
    for (let g = f - 1; g <= f + 1 && passed; g++) {
      if (g < 0 || g > 7) continue;
      if (pawnFront[1][g] < 8 && pawnCnt[1][g] > 0) {
        // black's *highest* pawn matters; pawnFront[1] stores the lowest rank, so scan
        for (let rk = r + 1; rk < 8; rk++) { if (board[rk * 16 + g] === (P | 8)) { passed = false; break; } }
      }
    }
    if (passed) score += PASSED[r];
  }
  for (let i = 0; i < np1; i++) {
    const sq = pawnList[1][i], f = sq & 7, r = sq >> 4;
    if (pawnCnt[1][f] > 1) score += 8;
    const l = f > 0 ? pawnCnt[1][f - 1] : 0, rr = f < 7 ? pawnCnt[1][f + 1] : 0;
    if (!l && !rr) score += 10;
    let passed = true;
    for (let g = f - 1; g <= f + 1 && passed; g++) {
      if (g < 0 || g > 7) continue;
      if (pawnCnt[0][g] > 0) {
        for (let rk = r - 1; rk >= 0; rk--) { if (board[rk * 16 + g] === P) { passed = false; break; } }
      }
    }
    if (passed) score -= PASSED[7 - r];
  }
  // rooks on open / half-open files
  for (let i = 0; i < nr0; i++) {
    const f = rookList[0][i] & 7;
    if (!pawnCnt[0][f]) score += pawnCnt[1][f] ? 10 : 20;
  }
  for (let i = 0; i < nr1; i++) {
    const f = rookList[1][i] & 7;
    if (!pawnCnt[1][f]) score -= pawnCnt[0][f] ? 10 : 20;
  }

  const ph = phase > 24 ? 24 : phase;
  score += Math.trunc((kmg * ph + keg * (24 - ph)) / 24);

  // mop-up: drive the lone king to the edge when clearly winning in an ending
  if (ph <= 10) {
    const diff = matW - matB;
    if (diff >= 250 || diff <= -250) {
      const win = diff > 0 ? 0 : 1;
      const wk = kingSq[win], lk = kingSq[win ^ 1];
      const lf = lk & 7, lr = lk >> 4;
      const centre = Math.max(3 - lf, lf - 4) + Math.max(3 - lr, lr - 4);
      const dist = Math.abs((wk & 7) - lf) + Math.abs((wk >> 4) - lr);
      const bonus = centre * 12 + (14 - dist) * 5;
      score += win === 0 ? bonus : -bonus;
    }
  }
  score += side === 0 ? 8 : -8; // tempo
  return side === 0 ? score : -score;
}

// ── search ─────────────────────────────────────────────────────────────────
const MAXP = 64;
let nodes = 0, nodeLimit = 0, stopFlag = false, deadline = 0;
const killers = new Int32Array(MAXP * 2);
const history = new Int32Array(2 * 128 * 128);
const moveBufs: Int32Array[] = [];
const scoreBufs: Int32Array[] = [];
for (let i = 0; i < MAXP + 4; i++) { moveBufs.push(new Int32Array(256)); scoreBufs.push(new Int32Array(256)); }

const TT_BITS = 17;
const TT_MASK = (1 << TT_BITS) - 1;
const ttKey = new Int32Array(1 << TT_BITS);
const ttMove = new Int32Array(1 << TT_BITS);
const ttScore = new Int16Array(1 << TT_BITS);
const ttDepth = new Int8Array(1 << TT_BITS).fill(-1);
const ttFlag = new Int8Array(1 << TT_BITS);

export function clearMemory() {
  ttDepth.fill(-1);
  killers.fill(0);
  history.fill(0);
}

function nonPawnMaterial(colour: number): boolean {
  const hi = colour << 3;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r * 16 + f];
      if (p && (p & 8) === hi) { const t = p & 7; if (t !== P && t !== K) return true; }
    }
  }
  return false;
}

function orderMoves(buf: Int32Array, sc: Int32Array, n: number, ttm: number, pl: number) {
  for (let i = 0; i < n; i++) {
    const m = buf[i];
    if (m === ttm) { sc[i] = 1_000_000; continue; }
    const fl = (m >> 20) & 15, promo = (m >> 16) & 15;
    if (fl & 1) {
      const victim = fl & 2 ? P : board[(m >> 8) & 0xff] & 7;
      const attacker = board[m & 0xff] & 7;
      sc[i] = 100_000 + VAL[victim] * 10 - attacker + (promo ? 5000 : 0);
    } else if (promo) {
      sc[i] = 90_000 + promo;
    } else if (m === killers[pl * 2]) sc[i] = 80_000;
    else if (m === killers[pl * 2 + 1]) sc[i] = 70_000;
    else sc[i] = history[(side * 128 + (m & 0xff)) * 128 + ((m >> 8) & 0xff)];
  }
}

function pickNext(buf: Int32Array, sc: Int32Array, i: number, n: number) {
  let best = i;
  for (let j = i + 1; j < n; j++) if (sc[j] > sc[best]) best = j;
  if (best !== i) {
    const m = buf[i]; buf[i] = buf[best]; buf[best] = m;
    const s = sc[i]; sc[i] = sc[best]; sc[best] = s;
  }
}

function tick() {
  if ((nodes & 1023) === 0 && (Date.now() > deadline || (nodeLimit > 0 && nodes > nodeLimit))) stopFlag = true;
}

function quiesce(alpha: number, beta: number, pl: number): number {
  nodes++;
  tick();
  if (stopFlag) return 0;
  if (pl >= MAXP - 1) return evaluate();
  const stand = evaluate();
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  const buf = moveBufs[pl], sc = scoreBufs[pl];
  const n = gen(buf, true);
  orderMoves(buf, sc, n, 0, pl);
  for (let i = 0; i < n; i++) {
    pickNext(buf, sc, i, n);
    const m = buf[i];
    const fl = (m >> 20) & 15, promo = (m >> 16) & 15;
    if (!promo) {
      const victim = fl & 2 ? P : board[(m >> 8) & 0xff] & 7;
      if (stand + VAL[victim] + 200 < alpha) continue; // delta pruning
    }
    if (!make(m)) continue;
    const score = -quiesce(-beta, -alpha, pl + 1);
    unmake();
    if (stopFlag) return 0;
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(depth: number, alpha: number, beta: number, pl: number, allowNull: boolean): number {
  nodes++;
  tick();
  if (stopFlag) return 0;
  if (half >= 100 || isRepetition()) return 0;
  if (pl >= MAXP - 1) return evaluate();
  const inCheck = attacked(kingSq[side], side ^ 1);
  if (inCheck) depth++;
  if (depth <= 0) return quiesce(alpha, beta, pl);

  // mate-distance pruning
  const mating = MATE - pl;
  if (mating < beta) { beta = mating; if (alpha >= beta) return beta; }

  const alpha0 = alpha;
  const idx = hA & TT_MASK;
  let ttm = 0;
  if (ttDepth[idx] >= 0 && ttKey[idx] === hB) {
    ttm = ttMove[idx];
    if (ttDepth[idx] >= depth) {
      let s = ttScore[idx];
      if (s > MATE_BOUND) s -= pl; else if (s < -MATE_BOUND) s += pl;
      const fl = ttFlag[idx];
      if (fl === 1) return s;
      if (fl === 2 && s >= beta) return s;
      if (fl === 3 && s <= alpha) return s;
    }
  }

  // null-move pruning
  if (allowNull && !inCheck && depth >= 3 && beta < MATE_BOUND && nonPawnMaterial(side) && evaluate() >= beta) {
    makeNull();
    const s = -negamax(depth - 3, -beta, -beta + 1, pl + 1, false);
    unmakeNull();
    if (stopFlag) return 0;
    if (s >= beta) return s < MATE_BOUND ? s : beta;
  }

  const buf = moveBufs[pl], sc = scoreBufs[pl];
  const n = gen(buf, false);
  orderMoves(buf, sc, n, ttm, pl);
  let best = -INF, bestMove = 0, legal = 0;
  for (let i = 0; i < n; i++) {
    pickNext(buf, sc, i, n);
    const m = buf[i];
    const mover = side;
    if (!make(m)) continue;
    legal++;
    const quiet = !((m >> 20) & 1) && !((m >> 16) & 15);
    let score: number;
    if (legal === 1) {
      score = -negamax(depth - 1, -beta, -alpha, pl + 1, true);
    } else {
      let red = 0;
      if (depth >= 3 && legal >= 4 && quiet && !inCheck) red = legal >= 8 && depth >= 5 ? 2 : 1;
      score = -negamax(depth - 1 - red, -alpha - 1, -alpha, pl + 1, true);
      if (score > alpha && red > 0) score = -negamax(depth - 1, -alpha - 1, -alpha, pl + 1, true);
      if (score > alpha && score < beta) score = -negamax(depth - 1, -beta, -alpha, pl + 1, true);
    }
    unmake();
    if (stopFlag) return 0;
    if (score > best) {
      best = score; bestMove = m;
      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          if (quiet) {
            if (killers[pl * 2] !== m) { killers[pl * 2 + 1] = killers[pl * 2]; killers[pl * 2] = m; }
            const h = (mover * 128 + (m & 0xff)) * 128 + ((m >> 8) & 0xff);
            history[h] += depth * depth;
            if (history[h] > 60_000) for (let k = 0; k < history.length; k++) history[k] >>= 1;
          }
          break;
        }
      }
    }
  }
  if (legal === 0) return inCheck ? -MATE + pl : 0;

  let store = best;
  if (store > MATE_BOUND) store += pl; else if (store < -MATE_BOUND) store -= pl;
  ttKey[idx] = hB; ttMove[idx] = bestMove; ttScore[idx] = store; ttDepth[idx] = depth > 100 ? 100 : depth;
  ttFlag[idx] = best <= alpha0 ? 3 : best >= beta ? 2 : 1;
  return best;
}

// ── public API ─────────────────────────────────────────────────────────────
export interface SearchOptions {
  maxDepth: number;
  timeMs: number;
  /** Score every root move with a full window (needed to add human-like noise). */
  exact?: boolean;
  maxNodes?: number;
  /** Search even when there is only one legal move (for analysis, which needs a real score). */
  analyse?: boolean;
}
export interface SearchResult {
  move: string | null;
  score: number;
  depth: number;
  nodes: number;
  all: { move: string; score: number }[];
}

function moveToUci(m: number): string {
  const promo = (m >> 16) & 15;
  return sqName(m & 0xff) + sqName((m >> 8) & 0xff) + (promo ? PROMO_LETTER[promo] : '');
}

function legalRootMoves(): number[] {
  const buf = new Int32Array(256);
  const n = gen(buf, false);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (make(buf[i])) { unmake(); out.push(buf[i]); }
  }
  return out;
}

export function legalMovesUci(): string[] {
  return legalRootMoves().map(moveToUci);
}

export function playUci(uci: string): boolean {
  const from = sqIndex(uci.slice(0, 2)), to = sqIndex(uci.slice(2, 4));
  const promo = uci[4] ? PROMO_LETTER.indexOf(uci[4]) : 0;
  const buf = new Int32Array(256);
  const n = gen(buf, false);
  for (let i = 0; i < n; i++) {
    const m = buf[i];
    if ((m & 0xff) === from && ((m >> 8) & 0xff) === to && ((m >> 16) & 15) === promo) return make(m);
  }
  return false;
}

/** Set up a game from the starting position (or `fen`) followed by `movesUci`. */
export function setPosition(movesUci: string[], fen: string = START_FEN): boolean {
  if (!setFen(fen)) return false;
  for (const m of movesUci) if (!playUci(m)) return false;
  return true;
}

/** The current position as a FEN string (the move counter is not tracked). */
export function getFen(): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = board[r * 16 + f];
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      const ch = 'pnbrqk'[(p & 7) - 1];
      row += p & 8 ? ch : ch.toUpperCase();
    }
    if (empty) row += empty;
    rows.push(row);
  }
  const cs = (castle & 1 ? 'K' : '') + (castle & 2 ? 'Q' : '') + (castle & 4 ? 'k' : '') + (castle & 8 ? 'q' : '');
  return rows.join('/') + ' ' + (side === 0 ? 'w' : 'b') + ' ' + (cs || '-') + ' ' + (ep >= 0 ? sqName(ep) : '-') + ' ' + half + ' 1';
}

export function isInCheck(): boolean { return attacked(kingSq[side], side ^ 1); }
export function sideToMove(): 'w' | 'b' { return side === 0 ? 'w' : 'b'; }
export function staticEval(): number { return evaluate(); }

export function perft(depth: number, pl = 0): number {
  if (depth === 0) return 1;
  const buf = moveBufs[pl];
  const n = gen(buf, false);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const m = buf[i];
    if (!make(m)) continue;
    total += perft(depth - 1, pl + 1);
    unmake();
  }
  return total;
}

export function search(opts: SearchOptions): SearchResult {
  const started = Date.now();
  deadline = started + Math.max(20, opts.timeMs);
  nodeLimit = opts.maxNodes ?? 0;
  nodes = 0;
  stopFlag = false;
  killers.fill(0);

  const roots = legalRootMoves();
  if (roots.length === 0) return { move: null, score: isInCheck() ? -MATE : 0, depth: 0, nodes: 0, all: [] };
  let order = roots.slice();
  let rootScores = new Array<number>(roots.length).fill(0);
  let bestMove = order[0], bestScore = 0, doneDepth = 0;
  let all: { move: string; score: number }[] = order.map((m) => ({ move: moveToUci(m), score: 0 }));
  if (roots.length === 1 && !opts.exact && !opts.analyse) {
    return { move: moveToUci(roots[0]), score: 0, depth: 0, nodes: 0, all };
  }

  for (let d = 1; d <= opts.maxDepth; d++) {
    let alpha = -INF;
    const beta = INF;
    const scores: number[] = [];
    let completed = true;
    for (let i = 0; i < order.length; i++) {
      const m = order[i];
      if (!make(m)) { scores.push(-INF); continue; }
      let s: number;
      if (opts.exact) {
        s = -negamax(d - 1, -INF, INF, 1, true);
      } else if (i === 0) {
        s = -negamax(d - 1, -beta, -alpha, 1, true);
      } else {
        s = -negamax(d - 1, -alpha - 1, -alpha, 1, true);
        if (s > alpha && s < beta && !stopFlag) s = -negamax(d - 1, -beta, -alpha, 1, true);
      }
      unmake();
      if (stopFlag) { completed = false; break; }
      scores.push(s);
      if (s > alpha) alpha = s;
    }
    if (!completed) break;
    // reorder by score for the next iteration
    const idxs = order.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
    order = idxs.map((i) => order[i]);
    rootScores = idxs.map((i) => scores[i]);
    bestMove = order[0]; bestScore = rootScores[0]; doneDepth = d;
    all = order.map((m, i) => ({ move: moveToUci(m), score: rootScores[i] }));
    if (bestScore > MATE_BOUND && !opts.exact) break; // found a forced mate
    if (Date.now() - started > opts.timeMs * 0.5) break; // the next ply will not finish
  }
  return { move: moveToUci(bestMove), score: bestScore, depth: doneDepth, nodes, all };
}

export function newGame() { clearMemory(); }
