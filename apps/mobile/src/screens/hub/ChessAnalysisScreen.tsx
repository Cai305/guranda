import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chess } from 'chess.js';
import Board from '../../components/chess/Board';
import { CC } from '../../components/chess/GameParts';
import { useChessSounds } from '../../components/chess/useChessSounds';
import { BOARD_THEMES, loadBoardThemeId, loadSoundOn } from '../../components/chess/chessKit';
import { Analysis, AnalysedMove, CLASS_META, MoveClass, analyseGame, formatEval, winPct } from '../../components/chess/analysis';
import { loadCachedAnalysis, saveCachedAnalysis } from '../../components/chess/analysisCache';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const ROW_CLASSES: MoveClass[] = ['best', 'good', 'inaccuracy', 'mistake', 'blunder', 'book'];
const KEY_CLASSES: MoveClass[] = ['mistake', 'blunder'];

function soundFor(san: string) {
  if (san.includes('#') || san.includes('+')) return 'check' as const;
  if (san.includes('x')) return 'capture' as const;
  if (san.startsWith('O-O')) return 'castle' as const;
  return 'move' as const;
}

function Dot({ cls, size = 10 }: { cls: MoveClass; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: CLASS_META[cls].color }} />;
}

export default function ChessAnalysisScreen({ route, navigation }: any) {
  const p = route.params ?? {};
  // on web a reload turns the array into a comma-joined string
  const sans: string[] = useMemo(() => (Array.isArray(p.sans) ? p.sans : typeof p.sans === 'string' && p.sans ? p.sans.split(',') : []), [p.sans]);
  const white: string = p.white ?? 'White';
  const black: string = p.black ?? 'Black';
  const orientation: 'w' | 'b' = p.orientation === 'b' ? 'b' : 'w';
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const sounds = useChessSounds();

  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: sans.length + 1 });
  const [failed, setFailed] = useState(false);
  const [ply, setPly] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [themeId, setThemeId] = useState('green');
  const cancelled = useRef(false);

  useEffect(() => {
    loadBoardThemeId().then(setThemeId);
    loadSoundOn().then((on) => sounds.setEnabled(on));
    cancelled.current = false;
    (async () => {
      const cached = await loadCachedAnalysis(sans);
      if (cached) { if (!cancelled.current) setAnalysis(cached); return; }
      const a = await analyseGame(sans, {
        onProgress: (done, total) => { if (!cancelled.current) setProgress({ done, total }); },
        shouldCancel: () => cancelled.current,
      });
      if (cancelled.current) return;
      if (!a) { setFailed(true); return; }
      setAnalysis(a);
      saveCachedAnalysis(sans, a);
    })();
    return () => { cancelled.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fens = useMemo(() => {
    const c = new Chess();
    const out = [c.fen()];
    for (const s of sans as string[]) { try { c.move(s); } catch { break; } out.push(c.fen()); }
    return out;
  }, [sans]);

  const theme = BOARD_THEMES.find((t) => t.id === themeId) ?? BOARD_THEMES[0];
  const boardSize = Math.floor(width - 24);
  const total = analysis?.moves.length ?? sans.length;
  const orient: 'w' | 'b' = flipped ? (orientation === 'w' ? 'b' : 'w') : orientation;

  const go = (p: number) => {
    const clamped = Math.max(0, Math.min(total, p));
    if (clamped !== ply && analysis && clamped > 0) sounds.play(soundFor(analysis.moves[clamped - 1].san));
    setPly(clamped);
  };

  // key moments: mistakes and blunders, or inaccuracies when the game had none
  const keyMoments = useMemo(() => {
    if (!analysis) return [] as number[];
    const pick = (cls: MoveClass[]) => analysis.moves.map((m, i) => (cls.includes(m.cls) ? i + 1 : -1)).filter((i) => i > 0);
    const hard = pick(KEY_CLASSES);
    return hard.length ? hard : pick(['inaccuracy']);
  }, [analysis]);

  const jumpKey = (dir: 1 | -1) => {
    const idx = keyMoments;
    if (!idx.length) return;
    const target = dir === 1 ? idx.find((i) => i > ply) ?? idx[0] : [...idx].reverse().find((i) => i < ply) ?? idx[idx.length - 1];
    go(target);
  };

  const header = (
    <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12 }}>
      <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="chevron-back" size={26} color={CC.text} />
      </TouchableOpacity>
      <Text style={{ color: CC.text, fontWeight: '900', fontSize: 20, flex: 1 }}>Game analysis</Text>
      {analysis && (
        <TouchableOpacity onPress={() => setFlipped((f) => !f)} accessibilityLabel="Flip board" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="swap-vertical" size={22} color={CC.text} />
        </TouchableOpacity>
      )}
    </View>
  );

  // ── working / failed ───────────────────────────────────────────────────
  if (!analysis) {
    const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
      <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top }}>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30, gap: 14 }}>
          {failed ? (
            <>
              <Ionicons name="alert-circle-outline" size={44} color={CC.muted} />
              <Text style={{ color: CC.text, fontSize: 18, fontWeight: '800', textAlign: 'center' }}>This game could not be analysed</Text>
              <Text style={{ color: CC.muted, textAlign: 'center' }}>Its moves did not replay cleanly.</Text>
            </>
          ) : (
            <>
              <ActivityIndicator size="large" color={CC.green} />
              <Text style={{ color: CC.text, fontSize: 18, fontWeight: '800' }}>Analysing your game…</Text>
              <Text style={{ color: CC.muted }}>Position {Math.min(progress.done + 1, progress.total)} of {progress.total}</Text>
              <View style={{ alignSelf: 'stretch', height: 8, borderRadius: 4, backgroundColor: CC.panel, overflow: 'hidden' }}>
                <View style={{ width: `${pct}%`, height: 8, backgroundColor: CC.green }} />
              </View>
              <Text style={{ color: CC.muted, fontSize: 12, textAlign: 'center' }}>
                The engine checks every position. This runs on your phone and is saved afterwards.
              </Text>
            </>
          )}
        </View>
      </View>
    );
  }

  // ── analysed ───────────────────────────────────────────────────────────
  const cur: AnalysedMove | null = ply > 0 ? analysis.moves[ply - 1] : null;
  const evalCp = cur ? cur.cp : analysis.startCp;
  const evalMate = cur ? cur.mate : null;
  const whiteShare = evalMate != null ? (evalMate > 0 || (evalMate === 0 && cur?.color === 'w') ? 100 : 0) : winPct(evalCp);
  const showBest = !!cur && cur.best && ['inaccuracy', 'mistake', 'blunder'].includes(cur.cls);
  const hint = showBest && cur!.best ? { from: cur!.best.slice(0, 2), to: cur!.best.slice(2, 4) } : null;
  const moveNo = (p: number) => Math.floor((p - 1) / 2) + 1;

  const summary = (side: 'w' | 'b') => (
    <View style={{ flex: 1, backgroundColor: CC.panel, borderRadius: 10, padding: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 14, height: 14, borderRadius: 3, backgroundColor: side === 'w' ? '#fff' : '#000', borderWidth: 1.5, borderColor: '#777' }} />
        <Text numberOfLines={1} style={{ color: CC.muted, fontWeight: '700', flex: 1 }}>{side === 'w' ? white : black}</Text>
      </View>
      <Text style={{ color: CC.text, fontWeight: '900', fontSize: 30, marginTop: 4 }}>{analysis.accuracy[side]}<Text style={{ fontSize: 16 }}>%</Text></Text>
      <Text style={{ color: CC.muted, fontSize: 12 }}>accuracy</Text>
    </View>
  );

  const cell = (p: number, m?: AnalysedMove) => {
    if (!m) return <View style={{ flex: 1 }} />;
    const sel = ply === p;
    const mark = CLASS_META[m.cls].mark;
    return (
      <TouchableOpacity
        onPress={() => go(p)}
        accessibilityLabel={`Move ${p}: ${m.san}, ${CLASS_META[m.cls].label}`}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 4, backgroundColor: sel ? '#4A4743' : 'transparent' }}
      >
        <Dot cls={m.cls} size={9} />
        <Text style={{ color: CC.text, fontWeight: '700', fontSize: 15 }}>{m.san}</Text>
        {!!mark && <Text style={{ color: CLASS_META[m.cls].color, fontWeight: '900' }}>{mark}</Text>}
      </TouchableOpacity>
    );
  };
  const rows: number[] = [];
  for (let i = 0; i < analysis.moves.length; i += 2) rows.push(i);

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top }}>
      {header}
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 12, marginBottom: 12 }}>
          {summary('w')}
          {summary('b')}
        </View>

        {/* evaluation bar */}
        <View style={{ marginHorizontal: 12, marginBottom: 8 }}>
          <View style={{ height: 18, borderRadius: 4, backgroundColor: '#1F1D1A', overflow: 'hidden', justifyContent: 'center' }}>
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${whiteShare}%`, backgroundColor: '#F2F2F2' }} />
            <Text style={{ alignSelf: whiteShare >= 50 ? 'flex-start' : 'flex-end', marginHorizontal: 6, fontSize: 11, fontWeight: '900', color: whiteShare >= 50 ? '#222' : '#eee' }}>
              {formatEval(evalCp, evalMate)}
            </Text>
          </View>
        </View>

        <View style={{ alignSelf: 'center' }}>
          <Board
            fen={fens[Math.min(ply, fens.length - 1)] ?? START_FEN}
            size={boardSize}
            orientation={orient}
            myColor={null}
            interactive={false}
            lastMove={cur ? { from: cur.from, to: cur.to } : null}
            theme={theme}
            onMove={() => false}
            hint={hint}
          />
        </View>

        {/* what happened on this move */}
        <View style={{ marginHorizontal: 12, marginTop: 12, backgroundColor: CC.panel, borderRadius: 10, padding: 12, minHeight: 66, justifyContent: 'center' }}>
          {cur ? (
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: CC.text, fontWeight: '900', fontSize: 18 }}>
                  {moveNo(ply)}{cur.color === 'w' ? '.' : '...'} {cur.san}{CLASS_META[cur.cls].mark}
                </Text>
                <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: CLASS_META[cur.cls].color }}>
                  <Text style={{ color: '#111', fontWeight: '900', fontSize: 12 }}>{CLASS_META[cur.cls].label}</Text>
                </View>
                <Text style={{ marginLeft: 'auto', color: CC.muted, fontWeight: '800' }}>{formatEval(cur.cp, cur.mate)}</Text>
              </View>
              <Text style={{ color: CC.muted, fontSize: 14 }}>
                {showBest && cur.bestSan
                  ? `Better was ${cur.bestSan} (${cur.loss.toFixed(0)} points of winning chances lost)`
                  : cur.cls === 'best' ? 'The engine\'s first choice.'
                  : cur.cls === 'book' ? 'A well-known opening move.'
                  : 'A solid move.'}
              </Text>
            </View>
          ) : (
            <Text style={{ color: CC.muted, fontSize: 15 }}>Starting position. Step through the game with the arrows or tap a move.</Text>
          )}
        </View>

        {/* controls */}
        <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 12, marginTop: 10 }}>
          {[
            { icon: 'play-skip-back', label: 'Start', on: () => go(0), dis: ply === 0 },
            { icon: 'chevron-back', label: 'Previous move', on: () => go(ply - 1), dis: ply === 0 },
            { icon: 'chevron-forward', label: 'Next move', on: () => go(ply + 1), dis: ply >= total },
            { icon: 'play-skip-forward', label: 'End', on: () => go(total), dis: ply >= total },
          ].map((b) => (
            <TouchableOpacity
              key={b.label}
              onPress={b.on}
              disabled={b.dis}
              accessibilityLabel={b.label}
              style={{ flex: 1, height: 48, borderRadius: 8, backgroundColor: '#4B4845', alignItems: 'center', justifyContent: 'center', opacity: b.dis ? 0.4 : 1 }}
            >
              <Ionicons name={b.icon as any} size={22} color="#fff" />
            </TouchableOpacity>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 12, marginTop: 8 }}>
          <TouchableOpacity onPress={() => jumpKey(-1)} disabled={!keyMoments.length} style={{ flex: 1, minHeight: 44, borderRadius: 8, backgroundColor: CC.panel, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: keyMoments.length ? 1 : 0.4 }}>
            <Ionicons name="arrow-back" size={16} color={CC.text} />
            <Text style={{ color: CC.text, fontWeight: '800' }}>Previous key move</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => jumpKey(1)} disabled={!keyMoments.length} style={{ flex: 1, minHeight: 44, borderRadius: 8, backgroundColor: CC.panel, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: keyMoments.length ? 1 : 0.4 }}>
            <Text style={{ color: CC.text, fontWeight: '800' }}>Next key move</Text>
            <Ionicons name="arrow-forward" size={16} color={CC.text} />
          </TouchableOpacity>
        </View>

        {/* evaluation graph */}
        <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginHorizontal: 14, marginTop: 18, marginBottom: 6 }}>EVALUATION</Text>
        <View style={{ marginHorizontal: 12, height: 84, borderRadius: 6, overflow: 'hidden', backgroundColor: '#1F1D1A', flexDirection: 'row' }}>
          {analysis.moves.map((m, i) => {
            const share = m.mate != null ? (m.mate > 0 || (m.mate === 0 && m.color === 'w') ? 100 : 0) : winPct(m.cp);
            const sel = ply === i + 1;
            return (
              <TouchableOpacity key={i} activeOpacity={0.7} onPress={() => go(i + 1)} accessibilityLabel={`Go to move ${i + 1}`} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: sel ? 'rgba(129,182,76,0.35)' : 'transparent' }}>
                <View style={{ height: `${share}%`, backgroundColor: '#F2F2F2' }} />
              </TouchableOpacity>
            );
          })}
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} />
        </View>
        <View style={{ marginHorizontal: 12, height: 12, flexDirection: 'row', alignItems: 'center' }}>
          {analysis.moves.map((m, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center' }}>
              {['inaccuracy', 'mistake', 'blunder'].includes(m.cls) && <Dot cls={m.cls} size={5} />}
            </View>
          ))}
        </View>

        {/* summary table */}
        <View style={{ marginHorizontal: 12, marginTop: 14, backgroundColor: CC.panel, borderRadius: 10, paddingVertical: 6 }}>
          {ROW_CLASSES.map((c) => {
            const w = analysis.counts.w[c], b = analysis.counts.b[c];
            if (c === 'book' && !w && !b) return null;
            return (
              <View key={c} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 7 }}>
                <Text style={{ width: 40, color: w ? CC.text : CC.muted, fontWeight: '800', fontSize: 16 }}>{w}</Text>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                  <Dot cls={c} size={11} />
                  <Text style={{ color: CC.muted, fontWeight: '700' }}>{CLASS_META[c].label}</Text>
                </View>
                <Text style={{ width: 40, textAlign: 'right', color: b ? CC.text : CC.muted, fontWeight: '800', fontSize: 16 }}>{b}</Text>
              </View>
            );
          })}
        </View>

        {/* move list */}
        <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginHorizontal: 14, marginTop: 18, marginBottom: 6 }}>MOVES</Text>
        <View style={{ marginHorizontal: 12, backgroundColor: CC.panel, borderRadius: 10, paddingVertical: 4 }}>
          {rows.map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ width: 34, textAlign: 'center', color: CC.muted, fontSize: 13 }}>{i / 2 + 1}</Text>
              {cell(i + 1, analysis.moves[i])}
              {cell(i + 2, analysis.moves[i + 1])}
            </View>
          ))}
        </View>
        <Text style={{ color: CC.muted, fontSize: 12, textAlign: 'center', paddingHorizontal: 24, marginTop: 14 }}>
          Analysed on this device with the same engine as the bots, about {analysis.msPerPosition} ms per position. Deeper analysis could rate some moves differently.
        </Text>
      </ScrollView>
    </View>
  );
}
