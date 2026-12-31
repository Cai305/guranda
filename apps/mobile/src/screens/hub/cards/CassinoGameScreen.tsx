import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import type { Socket } from 'socket.io-client';
import { gameSocket } from '../../../services/gameSocket';
import CassinoCard, { cardName } from '../../../components/cards/cassino/CassinoCard';
import Seat from '../../../components/cards/cassino/Seat';
import HandFan from '../../../components/cards/cassino/HandFan';
import TossOverlay from '../../../components/cards/cassino/TossOverlay';
import ResultSheet from '../../../components/cards/cassino/ResultSheet';
import { Appear, useReducedMotion } from '../../../components/cards/cassino/motion';
import { useTheme } from '../../../context/ThemeContext';
import { useAuth } from '../../../context/AuthContext';
import {
  Card,
  CassinoState,
  CassinoMove,
  CassinoGroupResult,
  CassinoLastMove,
  newMatch,
  loserSeat,
  legalMoves,
  capture as cassinoCapture,
  build as cassinoBuild,
  extendOrTakeOverBuild as cassinoExtendOrTakeOverBuild,
  trail as cassinoTrail,
} from '../../../games/cards/engine';
import { playCassinoAITurn } from '../../../games/cards/ai';

const BOT_NAMES = ['Bot Thabo', 'Bot Lerato', 'Bot Sipho'];

function cardKey(c: Card): string {
  return `${c.suit}${c.rank}`;
}

/** A practice table on this device: the player and bots. */
function practiceState(userId: string, name: string, params: any, starterSeat?: number): CassinoState {
  const teams = !!params.teams;
  const players = teams ? 4 : (params.players ?? 2);
  const difficulty = params.difficulty ?? 'medium';
  const bots = players === 2 ? ['Guranda Bot'] : BOT_NAMES.slice(0, players - 1);
  return newMatch(
    [
      { userId, isAI: false, displayName: name },
      ...bots.map((displayName) => ({ userId: null, isAI: true, displayName, difficulty })),
    ],
    teams ? 'TWO_V_TWO' : players === 2 ? 'ONE_V_ONE' : 'FFA',
    params.targetScore ?? 0,
    { starterSeat },
  );
}

export default function CassinoGameScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const params = route.params ?? {};
  const { gameId, offline, participants } = params;
  // Lobby roster carried over from CardRoomScreen (userId -> avatarUrl):
  // cosmetic only, the saved game has no avatar field.
  const avatarByUserId: Record<string, string> = {};
  (participants ?? []).forEach((p: any) => { if (p.avatarUrl) avatarByUserId[p.userId] = p.avatarUrl; });
  const displayName = user?.displayName || user?.username || 'Player';
  const reduced = useReducedMotion();
  const { theme } = useTheme();
  const { COLORS } = theme;

  const [socket, setSocket] = useState<Socket | null>(null);
  const [game, setGame] = useState<any>(null);
  const [mySeat, setMySeat] = useState<number | null>(null);
  const [armedCard, setArmedCard] = useState<Card | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [announced, setAnnounced] = useState<number>(0);
  const [rematchId, setRematchId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const clearSelection = () => {
    setArmedCard(null);
    setPicked([]);
  };

  // ---- Offline practice ----
  useEffect(() => {
    if (!offline || !user) return;
    setGame({ mode: 'CASSINO', state: practiceState(user.userId, displayName, params) });
    setMySeat(0);
  }, [offline]);

  const state: CassinoState | null = game?.state ?? null;
  const gameRound = state?.round ?? 0;
  // Shown while a game is still at its opening: full hands and nothing taken yet.
  const tossShowing = !!state && state.status === 'active' && !!state.starterReason && announced !== gameRound
    && (state.deal ?? 1) === 1
    && state.seats.every((s) => s.capturedPile.length === 0 && s.hand.length >= state.handSize - 1);

  useEffect(() => {
    if (!offline || !state || state.status !== 'active' || tossShowing) return;
    const seat = state.seats[state.currentSeat];
    if (!seat.isAI) return;
    const timer = setTimeout(() => {
      setGame((g: any) => ({ ...g, state: playCassinoAITurn(g.state, seat.seatIndex, seat.difficulty ?? 'medium') }));
    }, 1100);
    return () => clearTimeout(timer);
  }, [offline, state?.currentSeat, state?.moveNumber, gameRound, state?.status, tossShowing]);

  // ---- Online ----
  useEffect(() => {
    if (offline || !user) return;
    const sock = gameSocket('cards');
    setSocket(sock);
    sock.on('connect', () => sock.emit('join_game', { gameId, userId: user.userId }));
    sock.on('game_updated', (payload: any) => {
      setGame(payload);
      const seatIndex = (payload.seats as any[]).findIndex((s) => s.userId === user.userId);
      setMySeat(seatIndex === -1 ? null : seatIndex);
      clearSelection();
    });
    sock.on('rematch_started', (data: { gameId: string }) => navigation.replace('CassinoGame', { gameId: data.gameId, participants }));
    sock.on('rematch_ready', (data: { gameId: string }) => setRematchId(data.gameId));
    sock.on('invalid_action', (data: { reason: string }) => setNotice(data.reason));
    return () => { sock.disconnect(); };
  }, [offline, gameId]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  const finished = !!state && (state.status === 'finished' || game?.status === 'finished');
  // A beat before the score sheet, so the last card can be seen landing.
  const [showResult, setShowResult] = useState(false);
  useEffect(() => {
    if (!finished) return setShowResult(false);
    const timer = setTimeout(() => setShowResult(true), 1200);
    return () => clearTimeout(timer);
  }, [finished]);
  const isMyTurn = !!state && !finished && !tossShowing && mySeat !== null && state.currentSeat === mySeat;
  const myHand: Card[] = (mySeat !== null && state?.seats[mySeat]?.hand) || [];
  const armedKey = armedCard ? cardKey(armedCard) : null;

  const armedMoves: CassinoMove[] = useMemo(() => {
    if (!state || mySeat === null || !isMyTurn || !armedKey) return [];
    return legalMoves(state, mySeat).filter((m) => cardKey(m.card) === armedKey);
  }, [state, mySeat, isMyTurn, armedKey]);

  // Tapping cards on the table narrows the choices to moves that use them.
  const choices = armedMoves.filter((m) => picked.every((id) => m.targetIds.includes(id)));
  const targets = new Set(choices.flatMap((m) => m.targetIds));

  const runMove = (move: CassinoMove) => {
    if (mySeat === null) return;
    if (offline) {
      setGame((g: any) => {
        const result =
          move.kind === 'capture' ? cassinoCapture(g.state, mySeat, move.card, move.targetIds)
          : move.kind === 'build' ? cassinoBuild(g.state, mySeat, move.card, move.targetIds, move.buildValue ?? 0)
          : move.kind === 'trail' ? cassinoTrail(g.state, mySeat, move.card)
          : cassinoExtendOrTakeOverBuild(g.state, mySeat, move.buildId!, move.card, move.buildValue ?? 0);
        return result.error ? g : { ...g, state: result.state };
      });
    } else if (user) {
      socket?.emit('cassino_play', {
        gameId,
        userId: user.userId,
        card: move.card,
        action: move.kind,
        targetIds: move.targetIds,
        buildValue: move.buildValue,
      });
    }
    clearSelection();
  };

  const tapTarget = (id: string) => {
    if (!isMyTurn) return;
    if (!armedCard) return setNotice('Pick a card from your hand first');
    if (picked.includes(id)) return setPicked(picked.filter((t) => t !== id));
    if (!targets.has(id)) return setNotice(`${cardName(armedCard)} cannot use that with what you picked`);
    setPicked([...picked, id]);
  };

  const playAgain = () => {
    if (offline) {
      if (!state || !user) return;
      clearSelection();
      setAnnounced(0);
      const next = practiceState(user.userId, displayName, params, loserSeat(state));
      // Each practice game is new, so keep the counter moving for the toss card.
      setGame({ mode: 'CASSINO', state: { ...next, round: state.round + 1 } });
    } else if (rematchId) {
      navigation.replace('CassinoGame', { gameId: rematchId, participants });
    } else if (user) {
      socket?.emit('cassino_rematch', { gameId, userId: user.userId });
    }
  };

  if (!state) {
    return (
      <View style={[styles.loading, { backgroundColor: COLORS.background }]}>
        <Text style={{ color: COLORS.textMuted }}>Dealing…</Text>
      </View>
    );
  }

  const me = mySeat ?? 0;
  const players = state.seats.length;
  const myTeam = state.seats[me].team;
  const nameOf = (seatIndex: number) => (seatIndex === mySeat ? 'You' : state.seats[seatIndex].displayName);
  const buildName = (id: string) => {
    const found = state.builds.find((b) => b.id === id);
    return found ? `build of ${found.value}` : '';
  };
  const pileTop = (seatIndex: number): Card | undefined => {
    const pile = state.seats[seatIndex].capturedPile;
    return pile[pile.length - 1];
  };
  const targetNames = (move: CassinoMove) =>
    move.targetIds
      .map((id) => {
        if (id.startsWith('pile:')) {
          const owner = Number(id.slice(5));
          return `${state.seats[owner].displayName.replace(/^Bot /, '')}'s ${cardName(pileTop(owner)!)}`;
        }
        const loose = state.table.find((c) => cardKey(c) === id);
        return loose ? cardName(loose) : buildName(id);
      })
      .join(' + ');
  const moveLabel = (move: CassinoMove) => {
    if (move.kind === 'capture') return `Take ${targetNames(move)}`;
    if (move.kind === 'build') return `Build ${move.buildValue} with ${targetNames(move)}`;
    if (move.kind === 'extendBuild') return `Raise your build to ${move.buildValue}`;
    if (move.kind === 'takeOverBuild') return `Take over: make it ${move.buildValue}`;
    return `Throw ${cardName(move.card)}`;
  };
  const describe = (last: CassinoLastMove) => {
    const who = nameOf(last.seat);
    const played = cardName(last.card);
    if (last.kind === 'trail') return `${who} threw ${played}`;
    if (last.kind === 'capture') {
      const owners = (last.stolenFrom ?? []).map((i) => (i === mySeat ? 'your' : `${state.seats[i].displayName}'s`));
      const from = owners.length ? ` (from ${owners.join(' and ')} pile)` : '';
      return `${who} took ${last.taken.map(cardName).join(' ')}${from} with ${played}`;
    }
    return `${who} built ${last.buildValue} with ${played}`;
  };

  // Seats in playing order, starting with the player after you.
  const others = Array.from({ length: players - 1 }, (_, i) => (me + i + 1) % players);
  const top = players === 2 ? others[0] : players === 4 ? others[1] : undefined;
  const left = players === 2 ? undefined : others[0];
  const right = players === 3 ? others[1] : players === 4 ? others[2] : undefined;
  const renderSeat = (seatIndex: number | undefined) => {
    if (seatIndex === undefined) return null;
    const seat = state.seats[seatIndex];
    return (
      <Seat
        seatIndex={seatIndex}
        name={seat.displayName}
        avatarUrl={seat.userId ? avatarByUserId[seat.userId] : undefined}
        cardsInHand={seat.hand?.length ?? 0}
        cardsTaken={seat.capturedPile.length}
        active={!finished && state.currentSeat === seatIndex}
        partner={myTeam !== undefined && seat.team === myTeam}
        pileTop={pileTop(seatIndex)}
        pileGlow={picked.includes(`pile:${seatIndex}`) ? 'picked' : targets.has(`pile:${seatIndex}`) ? 'target' : undefined}
        onPressPile={myTeam !== undefined && seat.team === myTeam ? undefined : () => tapTarget(`pile:${seatIndex}`)}
      />
    );
  };

  const results: CassinoGroupResult[] = state.lastResult ?? [];
  const draw = state.winnerSeat === null && state.winnerTeam === null;
  const iWon = !draw && (state.winnerSeat === mySeat || (myTeam !== undefined && state.winnerTeam === myTeam));
  const resultTitle = draw
    ? "It's a draw"
    : iWon
      ? myTeam !== undefined ? 'Your team wins' : 'You win'
      : state.winnerSeat !== null ? `${state.seats[state.winnerSeat].displayName} wins` : 'The other team wins';
  const groupName = (r: CassinoGroupResult) => {
    if (mySeat !== null && r.seatIndexes.includes(mySeat)) return r.seatIndexes.length > 1 ? 'Your team' : 'You';
    return r.seatIndexes.map((i) => state.seats[i].displayName.replace(/^Bot /, '')).join(' & ');
  };

  const mode = state.mode === 'TWO_V_TWO' ? '2 vs 2' : players === 2 ? '1 vs 1' : `${players} players`;
  const deal = (state.deals ?? 1) > 1 ? ` · Deal ${state.deal} of ${state.deals}` : '';
  const stuckOnBuild = !!armedCard && choices.length === 0 && state.builds.some((b) => b.ownerSeat === mySeat);
  const turnText = finished
    ? 'Game over'
    : isMyTurn
      ? stuckOnBuild
        ? 'You have a build: play a card that uses it or captures'
        : armedCard ? (picked.length ? 'Choose a move' : 'Choose a move, or tap table cards') : 'Your turn: pick a card'
      : state.currentSeat === mySeat
        ? 'You lead'
        : `${nameOf(state.currentSeat)} is playing…`;
  const myTaken = state.seats
    .filter((s) => s.seatIndex === me || (myTeam !== undefined && s.team === myTeam))
    .reduce((sum, s) => sum + s.capturedPile.length, 0);

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: COLORS.background }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Leave game">
          <Ionicons name="chevron-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <View style={styles.titles}>
          <Text style={[styles.title, { color: COLORS.text }]}>Cassino</Text>
          <Text style={[styles.subtitle, { color: COLORS.textMuted }]}>{mode}{deal}</Text>
        </View>
        <View style={styles.tally}>
          <Text style={[styles.tallyValue, { color: COLORS.text }]}>
            {state.targetScore > 0 ? `${state.seats[me].matchScore}/${state.targetScore}` : myTaken}
          </Text>
          <Text style={[styles.subtitle, { color: COLORS.textMuted }]}>
            {state.targetScore > 0 ? 'points' : myTeam !== undefined ? 'team took' : 'you took'}
          </Text>
        </View>
      </View>

      <View style={styles.rim}>
        <LinearGradient colors={['#17734F', '#0A3B2B'] as const} style={styles.felt}>
          <View style={styles.topSeat}>{renderSeat(top)}</View>
          <View style={styles.middle}>
            <View style={styles.side}>{renderSeat(left)}</View>
            <ScrollView style={styles.tableScroll} contentContainerStyle={styles.table}>
              {state.builds.map((b) => (
                <Appear key={b.id} reduced={reduced}>
                  <TouchableOpacity
                    style={[styles.build, targets.has(b.id) && styles.buildTarget, picked.includes(b.id) && styles.buildPicked]}
                    onPress={() => tapTarget(b.id)}
                    accessibilityLabel={`${nameOf(b.ownerSeat)}: build of ${b.value}`}
                  >
                    <View style={styles.buildCards}>
                      {b.cards.map((c, i) => (
                        <View key={cardKey(c)} style={i ? styles.stacked : undefined}>
                          <CassinoCard card={c} />
                        </View>
                      ))}
                    </View>
                    <View style={styles.badge}><Text style={styles.badgeText}>{b.value}</Text></View>
                    <Text style={styles.owner} numberOfLines={1}>{nameOf(b.ownerSeat)}</Text>
                  </TouchableOpacity>
                </Appear>
              ))}
              {state.table.map((c) => (
                <Appear key={cardKey(c)} reduced={reduced}>
                  <TouchableOpacity onPress={() => tapTarget(cardKey(c))} activeOpacity={0.85} accessibilityLabel={`Table card ${cardName(c)}`}>
                    <CassinoCard card={c} glow={picked.includes(cardKey(c)) ? 'picked' : targets.has(cardKey(c)) ? 'target' : undefined} />
                  </TouchableOpacity>
                </Appear>
              ))}
              {state.table.length === 0 && state.builds.length === 0 && <Text style={styles.empty}>The table is clear</Text>}
            </ScrollView>
            <View style={styles.side}>{renderSeat(right)}</View>
          </View>
          <Text style={styles.lastMove} numberOfLines={2} accessibilityLiveRegion="polite">
            {notice ?? (state.lastMove ? describe(state.lastMove) : ' ')}
          </Text>

          {tossShowing && (
            <TossOverlay
              key={gameRound}
              reason={state.starterReason!}
              starter={nameOf(state.starterSeat ?? state.currentSeat)}
              onDone={() => setAnnounced(gameRound)}
              reduced={reduced}
            />
          )}
        </LinearGradient>
      </View>

      <View style={styles.turnRow}>
        {pileTop(me) && (
          <View style={styles.myPile} accessibilityLabel={`Top of your pile: ${cardName(pileTop(me)!)}`}>
            <CassinoCard card={pileTop(me)} size="mini" />
            <Text style={[styles.subtitle, { color: COLORS.textMuted }]}>Your top</Text>
          </View>
        )}
        <View style={[styles.turn, isMyTurn && styles.turnMine]}>
          <Text style={[styles.turnText, { color: isMyTurn ? '#3B2604' : COLORS.textMuted }]} numberOfLines={2}>{turnText}</Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.moves} contentContainerStyle={styles.movesContent}>
        {choices.filter((m) => m.kind !== 'trail' || picked.length === 0).map((m) => (
          <TouchableOpacity
            key={`${m.kind}-${m.targetIds.join()}-${m.buildValue ?? ''}`}
            style={[
              styles.move,
              m.kind === 'capture' ? styles.moveTake : m.kind === 'trail' ? { borderColor: COLORS.glassBorder, backgroundColor: COLORS.surfaceElevated } : styles.moveBuild,
            ]}
            onPress={() => runMove(m)}
            accessibilityRole="button"
          >
            <Text style={[styles.moveText, m.kind === 'trail' && { color: COLORS.text }]}>{moveLabel(m)}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <HandFan
        cards={myHand}
        selectedKey={armedKey}
        reduced={reduced}
        onSelect={isMyTurn ? (card) => { setArmedCard(armedKey === cardKey(card) ? null : card); setPicked([]); } : undefined}
      />

      <ResultSheet
        visible={showResult}
        title={resultTitle}
        subtitle={rematchId ? 'The others want another game' : draw ? 'Level on points' : 'Final score'}
        results={results}
        groupName={groupName}
        matchTotal={state.targetScore > 0 ? (r) => state.seats[r.seatIndexes[0]].matchScore : undefined}
        againLabel={rematchId ? 'Join the next game' : draw ? 'Play again (toss)' : 'Play again (loser starts)'}
        onAgain={game?.tournamentMatchId || mySeat === null ? undefined : playAgain}
        onLeave={() => navigation.goBack()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titles: { flex: 1, alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '900' },
  subtitle: { fontSize: 11, fontWeight: '600' },
  tally: { width: 60, alignItems: 'center' },
  tallyValue: { fontSize: 17, fontWeight: '900', fontVariant: ['tabular-nums'] },
  rim: { flex: 1, marginHorizontal: 8, padding: 7, borderRadius: 34, backgroundColor: '#6B4226' },
  felt: { flex: 1, borderRadius: 28, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(244,201,93,0.35)' },
  topSeat: { alignItems: 'center', paddingTop: 8, minHeight: 12 },
  middle: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  side: { minWidth: 8, paddingHorizontal: 2 },
  tableScroll: { flex: 1, alignSelf: 'stretch' },
  table: { flexGrow: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', alignContent: 'center', justifyContent: 'center', padding: 8 },
  empty: { color: 'rgba(255,255,255,0.55)', fontSize: 13, fontWeight: '600' },
  build: { alignItems: 'center', padding: 4, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.18)' },
  buildTarget: { borderColor: '#F4C95D' },
  buildPicked: { borderColor: '#A78BFA', backgroundColor: 'rgba(167,139,250,0.25)' },
  buildCards: { flexDirection: 'row' },
  stacked: { marginLeft: -30 },
  badge: { position: 'absolute', top: -9, right: -9, width: 26, height: 26, borderRadius: 13, backgroundColor: '#F4C95D', alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#3B2604', fontWeight: '900', fontSize: 13 },
  owner: { color: 'rgba(255,255,255,0.75)', fontSize: 9, fontWeight: '700', maxWidth: 80 },
  lastMove: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '600', textAlign: 'center', paddingHorizontal: 16, paddingBottom: 10, minHeight: 28 },
  turnRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 6, minHeight: 40, paddingHorizontal: 12 },
  myPile: { alignItems: 'center' },
  turn: { flexShrink: 1, paddingHorizontal: 16, paddingVertical: 5, borderRadius: 999 },
  turnMine: { backgroundColor: '#F4C95D' },
  turnText: { fontSize: 12, fontWeight: '800' },
  moves: { flexGrow: 0, height: 52 },
  movesContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  move: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, borderWidth: 1 },
  moveTake: { backgroundColor: '#15803D', borderColor: '#4ADE80' },
  moveBuild: { backgroundColor: '#6D28D9', borderColor: '#A78BFA' },
  moveText: { color: '#fff', fontWeight: '800', fontSize: 13 },
});
