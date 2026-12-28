import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Socket } from 'socket.io-client';
import type { ChessCategory, ChessGameDto, ChessRatingDto } from '@mxit2/types';
import { useAuth } from '../../context/AuthContext';
import { fetchApi } from '../../utils/api';
import Sheet from '../../components/Sheet';
import SessionHeaderActions from '../../components/SessionHeaderActions';
import { CC } from '../../components/chess/GameParts';
import Board from '../../components/chess/Board';
import { BOARD_THEMES, CATEGORY_META, categoryOf, connectChessSocket, controlLabel, loadBoardThemeId } from '../../components/chess/chessKit';

interface Control { base: number; inc: number }
const GROUPS: { cat: ChessCategory; items: Control[] }[] = [
  { cat: 'bullet', items: [{ base: 60, inc: 0 }, { base: 60, inc: 1 }, { base: 120, inc: 1 }] },
  { cat: 'blitz', items: [{ base: 180, inc: 0 }, { base: 180, inc: 2 }, { base: 300, inc: 0 }] },
  { cat: 'rapid', items: [{ base: 600, inc: 0 }, { base: 900, inc: 10 }, { base: 1800, inc: 0 }] },
];
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function Stepper({ label, value, onChange, min, max, step = 1, suffix }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; suffix: string }) {
  const btn = (icon: string, delta: number, disabled: boolean) => (
    <TouchableOpacity
      disabled={disabled}
      onPress={() => onChange(Math.min(max, Math.max(min, value + delta)))}
      accessibilityLabel={`${label} ${delta > 0 ? 'more' : 'less'}`}
      style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: '#4B4845', alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
    >
      <Ionicons name={icon as any} size={22} color="#fff" />
    </TouchableOpacity>
  );
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 8 }}>
      <Text style={{ color: CC.muted, fontWeight: '700', fontSize: 12 }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {btn('remove', -step, value <= min)}
        <Text style={{ color: CC.text, fontWeight: '900', fontSize: 22, minWidth: 64, textAlign: 'center' }}>{value}{suffix}</Text>
        {btn('add', step, value >= max)}
      </View>
    </View>
  );
}

export default function ChessLobbyScreen({ navigation, route }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [control, setControl] = useState<Control>({ base: 600, inc: 0 });
  const [rated, setRated] = useState(true);
  const [searching, setSearching] = useState(false);
  const [waited, setWaited] = useState(0);
  const [ratings, setRatings] = useState<Record<string, ChessRatingDto> | null>(null);
  const [active, setActive] = useState<ChessGameDto[]>([]);
  const [sheet, setSheet] = useState<null | 'custom' | 'friends'>(null);
  const [customMin, setCustomMin] = useState(5);
  const [customInc, setCustomInc] = useState(3);
  const [friends, setFriends] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [boardTheme, setBoardTheme] = useState(BOARD_THEMES[0]);
  const socketRef = useRef<Socket | null>(null);
  const userId = user?.userId;

  const untimed = control.base === 0;
  const category = categoryOf(control.base, control.inc);
  const ratedAllowed = !untimed;
  const effectiveRated = rated && ratedAllowed;

  const load = useCallback(() => {
    fetchApi('/chess/ratings/me', { headers: { 'Cache-Control': 'no-cache' } }).then((r) => (r.ok ? r.json() : null)).then((j) => j && setRatings(j)).catch(() => {});
    fetchApi('/chess/active', { headers: { 'Cache-Control': 'no-cache' } }).then((r) => (r.ok ? r.json() : [])).then((j) => Array.isArray(j) && setActive(j)).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { load(); loadBoardThemeId().then((id) => setBoardTheme(BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0])); }, [load]));

  const startSearch = useCallback((c: Control, isRated: boolean) => {
    const s = socketRef.current;
    if (!s) return;
    setError('');
    setSearching(true);
    setWaited(0);
    s.emit('find_match', { timeControl: c.base, increment: c.inc, rated: isRated && c.base > 0 });
  }, []);

  useEffect(() => {
    let dead = false;
    let socket: Socket | null = null;
    (async () => {
      socket = await connectChessSocket();
      if (dead) { socket.disconnect(); return; }
      socketRef.current = socket;
      socket.on('match_found', (d: { gameId: string; whiteId: string; blackId: string }) => {
        if (d.whiteId !== userId && d.blackId !== userId) return;
        setSearching(false);
        navigation.navigate('ChessGame', { gameId: d.gameId });
      });
      socket.on('chess_error', (e: { message?: string }) => { setSearching(false); setError(e?.message || 'Could not start a search'); });
      // "New opponent" from a finished game arrives with the same settings.
      const auto = route?.params?.autoStart;
      if (auto) {
        const c = { base: auto.timeControl ?? 600, inc: auto.increment ?? 0 };
        setControl(c);
        setRated(!!auto.rated);
        const go = () => startSearch(c, !!auto.rated);
        if (socket.connected) go(); else socket.once('connect', go);
      }
    })();
    return () => {
      dead = true;
      socket?.emit('cancel_search');
      socket?.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (!searching) return;
    const id = setInterval(() => setWaited((w) => w + 1), 1000);
    return () => clearInterval(id);
  }, [searching]);

  const cancel = () => { socketRef.current?.emit('cancel_search'); setSearching(false); };

  const openFriends = () => {
    setSheet('friends');
    if (friends) return;
    fetchApi('/friends').then((r) => (r.ok ? r.json() : [])).then((j) => setFriends(Array.isArray(j) ? j : [])).catch(() => setFriends([]));
  };

  const challenge = async (opponentId: string) => {
    setSheet(null);
    setError('');
    try {
      const res = await fetchApi('/chess/challenge', {
        method: 'POST',
        body: JSON.stringify({ opponentId, timeControl: control.base, increment: control.inc, rated: effectiveRated, color: 'random' }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.message || 'Could not send the challenge');
      navigation.navigate('ChessGame', { gameId: j.id });
    } catch (e: any) {
      setError(e?.message || 'Could not send the challenge');
    }
  };

  const mm = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const myRating = !untimed && ratings ? ratings[category] : null;

  const chip = (c: Control) => {
    const on = control.base === c.base && control.inc === c.inc;
    return (
      <TouchableOpacity
        key={`${c.base}-${c.inc}`}
        disabled={searching}
        onPress={() => setControl(c)}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        style={{ flex: 1, paddingVertical: 13, borderRadius: 8, alignItems: 'center', backgroundColor: on ? '#4A5F33' : '#3A3835', borderWidth: 2, borderColor: on ? CC.green : 'transparent', opacity: searching && !on ? 0.5 : 1 }}
      >
        <Text style={{ color: CC.text, fontWeight: '800', fontSize: 15 }}>{controlLabel(c.base, c.inc)}</Text>
      </TouchableOpacity>
    );
  };

  const customApplied = !GROUPS.some((g) => g.items.some((i) => i.base === control.base && i.inc === control.inc)) && control.base > 0;

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top }}>
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 }}>
        <SessionHeaderActions
          navigation={navigation}
          session={{
            id: 'chess', label: 'Chess', icon: 'grid', gradient: ['#81B64C', '#5D8C37'] as any,
            route: { name: 'Main', params: { screen: 'Life', params: { screen: 'ChessLobby' } } },
          }}
        />
        <Text style={{ color: CC.text, fontWeight: '900', fontSize: 18 }}>Play Chess</Text>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <TouchableOpacity onPress={() => navigation.navigate('ChessLeaderboard')} accessibilityLabel="Leaderboard" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="trophy-outline" size={22} color={CC.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('ChessHistory')} accessibilityLabel="My games" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="time-outline" size={22} color={CC.text} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
        {/* ratings */}
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, marginTop: 4 }}>
          {(['bullet', 'blitz', 'rapid'] as const).map((cat) => {
            const r = ratings?.[cat];
            return (
              <View key={cat} style={{ flex: 1, backgroundColor: CC.panel, borderRadius: 8, paddingVertical: 10, alignItems: 'center', borderWidth: 2, borderColor: !untimed && category === cat ? CC.green : 'transparent' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name={CATEGORY_META[cat].icon as any} size={14} color={CATEGORY_META[cat].color} />
                  <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '700' }}>{CATEGORY_META[cat].label}</Text>
                </View>
                <Text style={{ color: CC.text, fontWeight: '900', fontSize: 20, marginTop: 2 }}>{r ? r.rating : '—'}{r?.provisional ? '?' : ''}</Text>
              </View>
            );
          })}
        </View>

        {/* board preview */}
        <View style={{ alignItems: 'center', marginTop: 14 }}>
          <View pointerEvents="none">
            <Board fen={START_FEN} size={240} orientation="w" myColor={null} interactive={false} theme={boardTheme} onMove={() => false} />
          </View>
        </View>

        {/* time control */}
        <View style={{ paddingHorizontal: 12, marginTop: 16, gap: 10 }}>
          {GROUPS.map((g) => (
            <View key={g.cat} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name={CATEGORY_META[g.cat].icon as any} size={14} color={CATEGORY_META[g.cat].color} />
                <Text style={{ color: CC.muted, fontWeight: '800', fontSize: 12, letterSpacing: 0.5 }}>{CATEGORY_META[g.cat].label.toUpperCase()}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>{g.items.map((c) => chip(c))}</View>
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              disabled={searching}
              onPress={() => setSheet('custom')}
              style={{ flex: 1, paddingVertical: 13, borderRadius: 8, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6, backgroundColor: customApplied ? '#4A5F33' : '#3A3835', borderWidth: 2, borderColor: customApplied ? CC.green : 'transparent' }}
            >
              <Ionicons name="options-outline" size={16} color="#fff" />
              <Text style={{ color: CC.text, fontWeight: '800' }}>{customApplied ? controlLabel(control.base, control.inc) : 'Custom'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={searching}
              onPress={() => setControl({ base: 0, inc: 0 })}
              style={{ flex: 1, paddingVertical: 13, borderRadius: 8, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6, backgroundColor: untimed ? '#4A5F33' : '#3A3835', borderWidth: 2, borderColor: untimed ? CC.green : 'transparent' }}
            >
              <Ionicons name="infinite" size={18} color="#fff" />
              <Text style={{ color: CC.text, fontWeight: '800' }}>No clock</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* rated / casual */}
        <View style={{ flexDirection: 'row', marginHorizontal: 12, marginTop: 16, backgroundColor: CC.panel, borderRadius: 8, padding: 4 }}>
          {[{ k: true, label: 'Rated' }, { k: false, label: 'Casual' }].map((o) => {
            const on = o.k ? effectiveRated : !effectiveRated;
            return (
              <TouchableOpacity
                key={o.label}
                disabled={searching || (o.k && !ratedAllowed)}
                onPress={() => setRated(o.k)}
                style={{ flex: 1, paddingVertical: 10, borderRadius: 6, alignItems: 'center', backgroundColor: on ? '#4B4845' : 'transparent', opacity: o.k && !ratedAllowed ? 0.4 : 1 }}
              >
                <Text style={{ color: on ? CC.text : CC.muted, fontWeight: '800' }}>{o.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={{ color: CC.muted, fontSize: 12, marginHorizontal: 14, marginTop: 6 }}>
          {untimed
            ? 'Games without a clock are always casual.'
            : effectiveRated
              ? `Rated ${CATEGORY_META[category].label}${myRating ? ` · you are ${myRating.rating}${myRating.provisional ? ' (provisional)' : ''}` : ''}`
              : 'Casual games do not change your rating.'}
        </Text>

        {/* games in progress */}
        {active.length > 0 && (
          <View style={{ marginTop: 22, paddingHorizontal: 12 }}>
            <Text style={{ color: CC.muted, fontWeight: '800', fontSize: 12, letterSpacing: 0.5, marginBottom: 8 }}>YOUR GAMES IN PROGRESS</Text>
            {active.map((g) => {
              const mine = g.whiteId === userId ? 'w' : 'b';
              const opp = mine === 'w' ? g.blackPlayer : g.whitePlayer;
              const myTurn = g.turn === mine;
              const meta = CATEGORY_META[g.category];
              return (
                <TouchableOpacity
                  key={g.id}
                  onPress={() => navigation.navigate('ChessGame', { gameId: g.id })}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: CC.panel, borderRadius: 10, marginBottom: 8, borderLeftWidth: 4, borderLeftColor: myTurn ? CC.green : '#4B4845' }}
                >
                  <Ionicons name={meta.icon as any} size={20} color={meta.color} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: CC.text, fontWeight: '800' }}>vs {opp?.displayName || 'Opponent'}</Text>
                    <Text style={{ color: CC.muted, fontSize: 12 }}>{controlLabel(g.timeControl, g.increment)} · {g.rated ? 'Rated' : 'Casual'} · move {Math.floor(g.moves.length / 2) + 1}</Text>
                  </View>
                  <Text style={{ color: myTurn ? CC.green : CC.muted, fontWeight: '800', fontSize: 12 }}>{myTurn ? 'Your turn' : 'Waiting'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* play */}
      <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: insets.bottom + 10, gap: 8, backgroundColor: CC.bg, borderTopWidth: 1, borderTopColor: CC.line }}>
        {searching ? (
          <>
            <View style={{ minHeight: 62, borderRadius: 10, backgroundColor: CC.panel, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 }}>
              <ActivityIndicator color={CC.green} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: CC.text, fontWeight: '800', fontSize: 16 }}>Finding an opponent…</Text>
                <Text style={{ color: CC.muted, fontSize: 12 }}>
                  {controlLabel(control.base, control.inc)} · {effectiveRated ? 'Rated' : 'Casual'} · {mm(waited)}
                  {waited > 15 ? ' · widening the search' : ''}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={cancel} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 10, backgroundColor: '#4B4845', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>Cancel</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity
            onPress={() => startSearch(control, rated)}
            accessibilityRole="button"
            accessibilityLabel="Play"
            style={{ minHeight: 64, borderRadius: 10, backgroundColor: CC.green, borderBottomWidth: 5, borderBottomColor: CC.greenDark, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: '#fff', fontWeight: '900', fontSize: 24 }}>Play</Text>
            <Text style={{ color: 'rgba(255,255,255,0.85)', fontWeight: '700', fontSize: 12 }}>{controlLabel(control.base, control.inc)} · {effectiveRated ? 'Rated' : 'Casual'}</Text>
          </TouchableOpacity>
        )}
        {!!error && <Text style={{ color: '#F0877F', fontWeight: '600' }}>{error}</Text>}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TouchableOpacity
            disabled={searching}
            onPress={openFriends}
            accessibilityRole="button"
            style={{ flex: 1, minHeight: 52, borderRadius: 10, backgroundColor: '#3A3835', borderBottomWidth: 4, borderBottomColor: '#2C2A28', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: searching ? 0.5 : 1 }}
          >
            <Ionicons name="people" size={20} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>Play a friend</Text>
          </TouchableOpacity>
          <TouchableOpacity
            disabled={searching}
            onPress={() => navigation.navigate('ChessBots')}
            accessibilityRole="button"
            style={{ flex: 1, minHeight: 52, borderRadius: 10, backgroundColor: '#3A3835', borderBottomWidth: 4, borderBottomColor: '#2C2A28', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: searching ? 0.5 : 1 }}
          >
            <Ionicons name="hardware-chip" size={20} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>Play a bot</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          disabled={searching}
          onPress={() => navigation.navigate('ChessPuzzles')}
          accessibilityRole="button"
          style={{ marginTop: 10, minHeight: 46, borderRadius: 10, backgroundColor: '#3A3835', borderBottomWidth: 4, borderBottomColor: '#2C2A28', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: searching ? 0.5 : 1 }}
        >
          <Ionicons name="extension-puzzle" size={20} color={CC.green} />
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>Puzzles</Text>
        </TouchableOpacity>
      </View>



      {/* custom time control */}
      <Sheet visible={sheet === 'custom'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 20, gap: 18 }}>
          <Text style={{ color: CC.text, fontSize: 20, fontWeight: '800' }}>Custom time control</Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Stepper label="MINUTES" value={customMin} onChange={setCustomMin} min={1} max={60} suffix="" />
            <Stepper label="INCREMENT (SEC)" value={customInc} onChange={setCustomInc} min={0} max={60} suffix="" />
          </View>
          <Text style={{ color: CC.muted, textAlign: 'center' }}>
            {customMin} min{customInc ? ` + ${customInc}s` : ''} · {CATEGORY_META[categoryOf(customMin * 60, customInc)].label}
          </Text>
          <TouchableOpacity
            onPress={() => { setControl({ base: customMin * 60, inc: customInc }); setSheet(null); }}
            style={{ minHeight: 52, borderRadius: 8, backgroundColor: CC.green, borderBottomWidth: 4, borderBottomColor: CC.greenDark, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: '#fff', fontWeight: '900', fontSize: 17 }}>Use this</Text>
          </TouchableOpacity>
        </View>
      </Sheet>

      {/* friend picker */}
      <Sheet visible={sheet === 'friends'} onClose={() => setSheet(null)} style={{ backgroundColor: CC.panel }}>
        <View style={{ padding: 20 }}>
          <Text style={{ color: CC.text, fontSize: 20, fontWeight: '800' }}>Challenge a friend</Text>
          <Text style={{ color: CC.muted, marginTop: 4, marginBottom: 12 }}>
            {controlLabel(control.base, control.inc)} · {effectiveRated ? 'Rated' : 'Casual'}. Colours are random.
          </Text>
          {friends === null ? (
            <ActivityIndicator color={CC.green} style={{ marginVertical: 24 }} />
          ) : friends.length === 0 ? (
            <Text style={{ color: CC.muted, paddingVertical: 20 }}>You have no friends added yet. Add some from the Friends screen.</Text>
          ) : (
            <ScrollView style={{ maxHeight: 320 }}>
              {friends.map((f) => {
                const u = f.user;
                if (!u) return null;
                return (
                  <TouchableOpacity key={u.id} onPress={() => challenge(u.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
                    <View style={{ width: 40, height: 40, borderRadius: 4, backgroundColor: '#4B4845', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                      {u.profile?.avatarUrl ? <Image source={{ uri: u.profile.avatarUrl }} style={{ width: 40, height: 40 }} /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{(u.profile?.displayName || u.username || '?').slice(0, 1).toUpperCase()}</Text>}
                    </View>
                    <Text style={{ flex: 1, color: CC.text, fontWeight: '700', fontSize: 16 }}>{u.profile?.displayName || u.username}</Text>
                    <Ionicons name="chevron-forward" size={18} color={CC.muted} />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>
      </Sheet>
    </View>
  );
}
