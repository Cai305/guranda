import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet,
  Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Socket } from 'socket.io-client';
import {
  LUDO_EMOJIS, LUDO_MODES, LUDO_QUICK_CHAT, LUDO_VARIANTS, LudoAction, LudoGameDto, finishSteps,
  getLegalMoves, pathBetween,
} from '@mxit2/types';
import { gameSocket } from '../../services/gameSocket';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { fetchApi } from '../../utils/api';
import LudoBoard, { STEP_MS } from '../../components/LudoBoard';
import Backdrop from '../../components/ludo/Backdrop';
import Die, { ROLL_MS } from '../../components/ludo/Die';
import PlayerPlate, { Bubble } from '../../components/ludo/PlayerPlate';
import ResultOverlay from '../../components/ludo/ResultOverlay';
import WaitingRoom from '../../components/ludo/WaitingRoom';
import { useLudoSounds } from '../../components/ludo/useLudoSounds';
import { Avatar, Coin, GlossyButton, RoundButton, Sheet } from '../../components/ludo/ui';
import { FONT, LUDO, NATIVE_DRIVER, SEAT_TONES, useLudoFonts } from '../../components/ludo/ludoStyle';
import GiftButton from '../../components/gifts/GiftButton';
import SessionHeaderActions from '../../components/SessionHeaderActions';
import ChatInput from '../../components/chat/ChatInput';

// The classic board's yards clockwise from the top-left: blue, red, green, yellow.
const CORNER_ORDER = [3, 0, 1, 2];

interface ChatLine {
  id: number;
  userId: string;
  displayName: string;
  text: string;
}

/** A banner that pops over the board: "Roll again!", "No moves"… */
function Toast({ toast }: { toast: { key: number; text: string; color: string } }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    anim.setValue(0);
    Animated.sequence([
      Animated.spring(anim, { toValue: 1, speed: 22, bounciness: 12, useNativeDriver: NATIVE_DRIVER }),
      Animated.delay(950),
      Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
  }, [toast.key]);
  return (
    <Animated.View style={[styles.toast, { backgroundColor: toast.color, opacity: anim, transform: [{ scale: anim }] }]}>
      <Text style={styles.toastText}>{toast.text}</Text>
    </Animated.View>
  );
}

export default function LudoGameScreen({ route, navigation }: any) {
  const { gameId } = route.params;
  const { user } = useAuth();
  const { theme } = useTheme();
  const fontsReady = useLudoFonts();
  const { play, soundOn, toggle } = useLudoSounds();

  const [game, setGame] = useState<LudoGameDto | null>(null);
  const [dice, setDice] = useState<Record<number, { value: number; rollKey?: number }>>({});
  const [settledSeq, setSettledSeq] = useState(0);
  const [toast, setToast] = useState<{ key: number; text: string; color: string } | null>(null);
  const [bubbles, setBubbles] = useState<Record<string, Bubble>>({});
  const [panel, setPanel] = useState<'emoji' | 'quick' | 'chat' | 'leave' | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState('');
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [rematch, setRematch] = useState<{ votes: string[]; needed: number } | null>(null);
  const [missing, setMissing] = useState(false);

  const socket = useRef<Socket | null>(null);
  const seq = useRef(-1);
  const offset = useRef(0);
  const counter = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const panelRef = useRef(panel);
  panelRef.current = panel;

  const later = (ms: number, work: () => void) => timers.current.push(setTimeout(work, ms));
  const announce = (text: string, color: string) => setToast({ key: ++counter.current, text, color });

  /** Sounds, die faces and banners for whatever just happened. */
  const react = (next: LudoGameDto, action: LudoAction) => {
    const seat = next.seats[action.seat];
    const who = seat?.userId === user?.userId ? 'You' : seat?.displayName || 'Player';
    const tone = SEAT_TONES[action.seat].base;
    const corners = LUDO_MODES[next.mode].corners;

    if (action.type === 'roll' && action.dice) {
      setDice((d) => ({ ...d, [action.seat]: { value: action.dice!, rollKey: action.seq } }));
      play('dice');
      later(ROLL_MS, () => {
        setSettledSeq(action.seq);
        if (action.passed === 'three_sixes') announce('Three sixes! Turn lost', LUDO.danger);
        else if (action.passed === 'no_moves') announce(`${action.dice} — no moves`, '#4B3A99');
        else if (action.dice === 6) announce('Six!', tone);
      });
      return;
    }
    setSettledSeq(action.seq);
    if (action.type === 'move') {
      const walk = pathBetween(action.from!, action.arrowFrom ?? action.to!, corners).length * STEP_MS;
      const arrive = walk + (action.arrowFrom !== undefined ? 300 : 0);
      if (action.captured?.length) {
        later(arrive, () => { play('capture'); announce(`${who} captured!`, LUDO.danger); });
      } else if (action.to === finishSteps(corners)) {
        later(arrive, () => { play('home'); announce('Home!', tone); });
      } else if (action.extraTurn === 'six') {
        later(arrive, () => announce(`${who === 'You' ? 'Roll again!' : `${who} rolls again`}`, tone));
      }
    }
    if (action.type === 'left') announce(`${seat?.displayName || 'A player'} left the game`, '#4B3A99');
  };

  const apply = (next: LudoGameDto) => {
    if (next.id !== gameId || next.seq < seq.current) return;
    const first = seq.current < 0;
    const fresh = next.seq > seq.current;
    seq.current = next.seq;
    if (next.serverNow) offset.current = next.serverNow - Date.now();
    setGame(next);
    if (first) {
      // Joining part-way: show the pending roll without replaying anything.
      if (next.diceValue !== null) setDice((d) => ({ ...d, [next.currentSeat]: { value: next.diceValue! } }));
      setSettledSeq(next.seq);
    } else if (fresh && next.lastAction?.seq === next.seq) {
      react(next, next.lastAction);
    }
  };

  useEffect(() => {
    seq.current = -1;
    setGame(null);
    setDice({});
    setRematch(null);
    setChat([]);
    setBubbles({});
    setMissing(false);

    const sock = gameSocket('ludo');
    socket.current = sock;
    // Every (re)connect asks for the current state, so a dropped signal heals itself.
    sock.on('connect', () => sock.emit('join_game', { gameId }));
    sock.on('game_updated', apply);
    sock.on('ludo_error', ({ message }: { message: string }) => announce(message, LUDO.danger));
    sock.on('rematch_state', setRematch);
    sock.on('rematch_ready', ({ gameId: next }: { gameId: string }) => navigation.replace('LudoGame', { gameId: next }));
    sock.on('emoji_received', ({ userId, emoji }: { userId: string; emoji: string }) => {
      setBubbles((b) => ({ ...b, [userId]: { key: ++counter.current, text: emoji, emoji: true } }));
    });
    sock.on('chat_received', (line: { userId: string; displayName: string; text: string }) => {
      const id = ++counter.current;
      setChat((c) => [...c.slice(-80), { ...line, id }]);
      setBubbles((b) => ({ ...b, [line.userId]: { key: id, text: line.text, emoji: false } }));
      if (line.userId !== user?.userId && panelRef.current !== 'chat') setUnread((n) => n + 1);
    });
    fetchApi(`/ludo/${gameId}`, { headers: { 'Cache-Control': 'no-cache' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => (data?.id ? seq.current < 0 && apply(data) : setMissing(true)))
      .catch(() => {});

    return () => {
      sock.disconnect();
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  }, [gameId]);

  const mySeat = game?.seats.find((s) => s.userId === user?.userId && !s.forfeited)?.seatIndex ?? null;
  const myTurn = !!game && game.status === 'active' && mySeat === game.currentSeat;
  const settled = !!game && (game.lastAction?.seq !== game.seq || settledSeq >= game.seq);
  const canRoll = myTurn && game!.diceValue === null;

  const selectable = useMemo(() => {
    if (!game || !myTurn || game.diceValue === null || !settled) return [];
    const mode = LUDO_MODES[game.mode];
    return getLegalMoves(game.tokens, game.currentSeat, mode.corners, game.diceValue, mode.teams, {
      variant: game.variant,
      captures: game.captures,
    }).map((m) => m.tokenIndex);
  }, [game, myTurn, settled]);

  // A chime when the turn comes round to you, and a fanfare or sigh at the end.
  useEffect(() => { if (canRoll) later(350, () => play('turn')); }, [canRoll, game?.currentSeat]);
  const wasActive = useRef(false);
  useEffect(() => {
    if (game?.status === 'active') wasActive.current = true;
    if (game?.status === 'finished' && wasActive.current) {
      wasActive.current = false;
      play(game.rewards?.[user?.userId ?? '']?.place === 1 ? 'win' : 'lose');
    }
  }, [game?.status]);

  const emit = (event: string, extra: object = {}) => socket.current?.emit(event, { gameId, ...extra });
  const toLobby = () => navigation.navigate('LudoLobby');
  const leave = () => {
    emit('leave_game');
    setPanel(null);
    // Give the message a moment to go out before the screen closes.
    setTimeout(toLobby, 150);
  };

  const session = {
    id: 'ludo',
    label: 'Ludo',
    icon: 'dice',
    gradient: theme.GRADIENTS.sunset,
    route: { name: 'Main', params: { screen: 'Life', params: { screen: 'LudoGame', params: { gameId } } } },
  };

  if (!game || !fontsReady) {
    return (
      <View style={styles.root}>
        <Backdrop quiet />
        <View style={styles.centered}>
          {missing ? (
            <>
              <Text style={styles.loading}>That game no longer exists.</Text>
              <GlossyButton tone="violet" label="Ludo lobby" onPress={toLobby} />
            </>
          ) : (
            <>
              <ActivityIndicator size="large" color={LUDO.gold} />
              <Text style={styles.loading}>Setting up the board…</Text>
            </>
          )}
        </View>
      </View>
    );
  }

  const mode = LUDO_MODES[game.mode];
  const classic = mode.corners === 4;
  const playing = game.status === 'active';
  const pot = game.entryFee * game.seats.filter((s) => s.userId).length;

  const header = (
    <View style={styles.header}>
      <View style={styles.sessionPill}>
        <SessionHeaderActions navigation={navigation} session={session} />
      </View>
      <View style={styles.titlePill}>
        <Text style={styles.title} numberOfLines={1}>
          {mode.label} · {LUDO_VARIANTS[game.variant].label}
        </Text>
        {pot > 0 && (
          <View style={styles.pot}>
            <Coin size={13} />
            <Text style={styles.potText}>{pot}</Text>
          </View>
        )}
      </View>
      <RoundButton icon={soundOn ? 'volume-high' : 'volume-mute'} label={soundOn ? 'Mute sounds' : 'Turn sounds on'} onPress={toggle} />
    </View>
  );

  if (game.status === 'waiting') {
    return (
      <View style={styles.root}>
        <Backdrop />
        <SafeAreaView style={{ flex: 1 }}>
          {header}
          <WaitingRoom game={game} myUserId={user?.userId ?? ''} onStart={() => emit('start_room')} onLeave={leave} />
          {toast && <View style={styles.toastHolder}><Toast toast={toast} /></View>}
        </SafeAreaView>
      </View>
    );
  }

  // Turn the board so the player's own yard is bottom-left.
  const quarters = classic && mySeat !== null ? (3 - CORNER_ORDER.indexOf(mySeat) + 4) % 4 : 0;
  const atCorner = (corner: number) => game.seats[CORNER_ORDER[(corner - quarters + 4) % 4]];
  const empty = game.seats.filter((s) => !s.userId && !s.isAI).map((s) => s.seatIndex);
  const deadline = playing && game.turnDeadline && !game.seats[game.currentSeat].isAI
    ? new Date(game.turnDeadline).getTime() - offset.current
    : null;
  const placeOf = (seat: number) => {
    const at = game.ranking.indexOf(mode.teams.findIndex((t) => t.includes(seat)));
    return at >= 0 && playing ? at + 1 : undefined;
  };
  const nameOf = (seat: number) => (seat === mySeat ? 'You' : game.seats[seat].displayName || 'Player');
  const homeOf = (seat: number) => game.tokens[seat].filter((t) => t === finishSteps(mode.corners)).length;
  const roll = () => { play('tap'); emit('roll_dice'); };

  const plate = (corner: number) => {
    const seat = atCorner(corner);
    if (empty.includes(seat.seatIndex)) return <View style={{ flex: 1 }} />;
    const i = seat.seatIndex;
    const isTurn = playing && game.currentSeat === i;
    return (
      <PlayerPlate
        key={i}
        seat={seat}
        name={nameOf(i)}
        isMe={i === mySeat}
        isTurn={isTurn}
        deadline={isTurn ? deadline : null}
        homeCount={homeOf(i)}
        place={placeOf(i)}
        die={dice[i]}
        canRoll={canRoll && i === mySeat}
        onRoll={roll}
        onLowTime={() => play('tick')}
        bubble={seat.userId ? bubbles[seat.userId] : undefined}
        side={corner === 0 || corner === 3 ? 'left' : 'right'}
        below={corner >= 2}
      />
    );
  };

  // The board takes what is left once the players above and below have their room.
  const around = classic ? 212 : 190;
  const boardSize = Math.floor(Math.max(0, Math.min(area.width - 16, area.height - around, 620)));
  const opponent = game.seats.find((s) => !s.isAI && s.userId && s.seatIndex !== mySeat);
  const current = game.seats[game.currentSeat];

  return (
    <View style={styles.root}>
      <Backdrop quiet />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        {header}

        <View
          style={styles.table}
          onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        >
          {classic ? (
            <View style={styles.plates}>
              {plate(0)}
              {plate(1)}
            </View>
          ) : (
            <View style={styles.chips}>
              {game.seats.filter((s) => !empty.includes(s.seatIndex)).map((s) => {
                const turn = playing && game.currentSeat === s.seatIndex;
                return (
                  <View key={s.seatIndex} style={[styles.chip, { borderColor: turn ? '#FFF' : SEAT_TONES[s.seatIndex].base }, turn && { backgroundColor: SEAT_TONES[s.seatIndex].dark }]}>
                    <Avatar uri={s.avatarUrl} name={nameOf(s.seatIndex)} size={26} tone={SEAT_TONES[s.seatIndex]} />
                    <Text style={styles.chipName} numberOfLines={1}>{nameOf(s.seatIndex)}</Text>
                    <Text style={styles.chipHome}>{homeOf(s.seatIndex)}/4</Text>
                  </View>
                );
              })}
            </View>
          )}

          <View style={[styles.boardArea, { height: boardSize }]}>
            {boardSize > 0 && (
              <LudoBoard
                size={boardSize}
                corners={mode.corners}
                variant={game.variant}
                tokens={game.tokens}
                currentSeat={game.currentSeat}
                selectable={selectable}
                hiddenSeats={empty}
                action={game.lastAction}
                rotation={quarters}
                onSelectToken={(tokenIndex) => emit('move_token', { tokenIndex })}
                onHop={play}
              />
            )}
            {toast && <View style={styles.toastHolder}><Toast toast={toast} /></View>}
          </View>

          {classic ? (
            <View style={styles.plates}>
              {plate(3)}
              {plate(2)}
            </View>
          ) : (
            <Pressable style={styles.bigDie} onPress={roll} disabled={!canRoll} accessibilityRole="button" accessibilityLabel="Roll the dice">
              <Die value={dice[game.currentSeat]?.value ?? null} rollKey={dice[game.currentSeat]?.rollKey} skin={current.diceSkin} size={62} />
              <Text style={styles.bigDieText}>
                {canRoll ? 'Tap to roll' : myTurn ? 'Pick a token' : `${nameOf(game.currentSeat)} is playing`}
              </Text>
            </Pressable>
          )}
        </View>

        {mySeat !== null && playing && (
          <View style={styles.bar}>
            <RoundButton icon="happy" label="Send a reaction" onPress={() => setPanel(panel === 'emoji' ? null : 'emoji')} />
            <RoundButton icon="flash" label="Quick chat" onPress={() => setPanel(panel === 'quick' ? null : 'quick')} />
            <RoundButton
              icon="chatbubbles"
              label="Table chat"
              badge={unread || undefined}
              onPress={() => { setPanel('chat'); setUnread(0); }}
            />
            {opponent && (
              <View style={styles.gift}>
                <GiftButton recipientId={opponent.userId!} recipientName={opponent.displayName || 'Player'} context="game" contextId={gameId} size={22} />
              </View>
            )}
            <RoundButton icon="exit" label="Leave game" onPress={() => setPanel('leave')} />
          </View>
        )}
        {mySeat === null && playing && <Text style={styles.watching}>Watching</Text>}

        {(panel === 'emoji' || panel === 'quick') && (
          <View style={styles.tray}>
            {(panel === 'emoji' ? LUDO_EMOJIS : LUDO_QUICK_CHAT).map((item) => (
              <Pressable
                key={item}
                style={({ pressed }) => [panel === 'emoji' ? styles.emoji : styles.quick, pressed && { transform: [{ scale: 0.9 }] }]}
                onPress={() => {
                  if (panel === 'emoji') emit('send_emoji', { emoji: item });
                  else emit('send_chat', { text: item });
                  setPanel(null);
                }}
              >
                <Text style={panel === 'emoji' ? styles.emojiText : styles.quickText}>{item}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </SafeAreaView>

      <Sheet visible={panel === 'leave'} title="Leave the game?" onClose={() => setPanel(null)}>
        <Text style={styles.sheetText}>
          The computer will finish your tokens
          {game.entryFee ? ` and you will lose your ${game.entryFee} coin entry` : ''}.
        </Text>
        <GlossyButton tone="green" label="Keep playing" onPress={() => setPanel(null)} />
        <GlossyButton tone="red" label="Leave game" onPress={leave} />
      </Sheet>

      <Modal visible={panel === 'chat'} transparent animationType="slide" onRequestClose={() => setPanel(null)}>
        <KeyboardAvoidingView style={styles.chatRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={{ flex: 1 }} onPress={() => setPanel(null)} accessibilityLabel="Close chat" />
          <View style={styles.chatSheet}>
            <Text style={styles.chatTitle}>Table chat</Text>
            <FlatList
              data={chat}
              keyExtractor={(m) => String(m.id)}
              style={{ maxHeight: 260 }}
              contentContainerStyle={{ gap: 6, paddingVertical: 8 }}
              ListEmptyComponent={<Text style={styles.sheetText}>Say hi 👋</Text>}
              renderItem={({ item }) => {
                const mine = item.userId === user?.userId;
                return (
                  <View style={[styles.line, mine && styles.lineMine]}>
                    {!mine && <Text style={styles.lineName}>{item.displayName}</Text>}
                    <Text style={styles.lineText}>{item.text}</Text>
                  </View>
                );
              }}
            />
            <View style={styles.inputRow}>
              <ChatInput onSend={() => { if (draft.trim()) { emit('send_chat', { text: draft.trim() }); setDraft(''); } }} returnSends
                style={styles.input}
                value={draft}
                onChangeText={setDraft}
                placeholder="Message…"
                placeholderTextColor="rgba(255,255,255,0.5)"
                maxLength={200}
              />
              <RoundButton
                icon="send"
                label="Send message"
                onPress={() => { if (draft.trim()) { emit('send_chat', { text: draft.trim() }); setDraft(''); } }}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {(game.status === 'finished' || game.status === 'cancelled') && (
        <ResultOverlay
          game={game}
          myUserId={user?.userId ?? ''}
          rematch={rematch}
          onRematch={() => emit('rematch')}
          onLobby={toLobby}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: LUDO.skyBottom },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  loading: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 6, gap: 8 },
  sessionPill: { backgroundColor: 'rgba(8,4,40,0.6)', borderRadius: 20, paddingHorizontal: 4 },
  titlePill: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(8,4,40,0.45)', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1.5, borderColor: 'rgba(255,210,63,0.6)' },
  title: { color: '#FFF', fontFamily: FONT.heavy, fontSize: 12.5, flexShrink: 1 },
  pot: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  potText: { color: LUDO.gold, fontFamily: FONT.black, fontSize: 12.5 },
  table: { flex: 1, paddingHorizontal: 8, gap: 12, justifyContent: 'center' },
  plates: { flexDirection: 'row', gap: 10, justifyContent: 'space-between', width: '100%', maxWidth: 620, alignSelf: 'center', zIndex: 5 },
  boardArea: { alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 2, borderRadius: 18, paddingRight: 9, paddingLeft: 3, paddingVertical: 3, backgroundColor: 'rgba(8,4,40,0.45)' },
  chipName: { color: '#FFF', fontFamily: FONT.bold, fontSize: 11, maxWidth: 70 },
  chipHome: { color: LUDO.gold, fontFamily: FONT.heavy, fontSize: 10 },
  bigDie: { alignSelf: 'center', alignItems: 'center', gap: 10, paddingVertical: 6 },
  bigDieText: { color: '#FFF', fontFamily: FONT.bold, fontSize: 12.5 },
  bar: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 18, paddingVertical: 8 },
  gift: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(8,4,40,0.4)', borderWidth: 1.5, borderColor: LUDO.panelLine },
  watching: { color: LUDO.textSoft, fontFamily: FONT.bold, textAlign: 'center', paddingVertical: 10 },
  tray: { position: 'absolute', bottom: 66, left: 12, right: 12, maxWidth: 420, alignSelf: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, padding: 12, borderRadius: 22, backgroundColor: '#2A1478', borderWidth: 2, borderColor: LUDO.gold, zIndex: 50 },
  emoji: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: LUDO.panelSoft },
  emojiText: { fontSize: 27 },
  quick: { backgroundColor: '#FFF', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  quickText: { color: LUDO.ink, fontFamily: FONT.bold, fontSize: 12.5 },
  toastHolder: { position: 'absolute', left: 0, right: 0, top: '42%', alignItems: 'center', pointerEvents: 'none', zIndex: 3000 },
  toast: { paddingHorizontal: 22, paddingVertical: 10, borderRadius: 24, borderWidth: 3, borderColor: '#FFF', boxShadow: '0px 6px 18px rgba(0,0,0,0.4)', maxWidth: '90%' },
  toastText: { color: '#FFF', fontFamily: FONT.black, fontSize: 18, textAlign: 'center' },
  sheetText: { color: LUDO.textSoft, fontFamily: FONT.semi, textAlign: 'center', fontSize: 14 },
  chatRoot: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,2,30,0.4)' },
  chatSheet: { backgroundColor: '#2A1478', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 3, borderColor: LUDO.gold, padding: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  chatTitle: { color: '#FFF', fontFamily: FONT.black, fontSize: 16 },
  line: { alignSelf: 'flex-start', maxWidth: '82%', backgroundColor: LUDO.panelSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7 },
  lineMine: { alignSelf: 'flex-end', backgroundColor: '#1C86F2' },
  lineName: { color: LUDO.gold, fontFamily: FONT.bold, fontSize: 10.5 },
  lineText: { color: '#FFF', fontSize: 14 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  input: { flex: 1, color: '#FFF', backgroundColor: 'rgba(0,0,0,0.3)', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14 },
});
