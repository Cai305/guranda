import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { Socket } from 'socket.io-client';
import {
  LUDO_DICE_SKINS, LUDO_ENTRY_FEES, LUDO_MODES, LUDO_VARIANTS, LudoGameDto, LudoLeaderRow, LudoMode,
  LudoProfileDto, LudoVariant, ludoLevelForXp, ludoXpForLevel,
} from '@mxit2/types';
import { gameSocket } from '../../services/gameSocket';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { fetchApi } from '../../utils/api';
import Backdrop from '../../components/ludo/Backdrop';
import Die from '../../components/ludo/Die';
import Pawn from '../../components/ludo/Pawn';
import { useLudoSounds } from '../../components/ludo/useLudoSounds';
import { Avatar, BUTTON_TONES, ButtonTone, Coin, CoinPill, GlossyButton, RoundButton, Sheet } from '../../components/ludo/ui';
import { FONT, LUDO, NATIVE_DRIVER, SEAT_TONES, useLudoFonts } from '../../components/ludo/ludoStyle';
import SessionHeaderActions from '../../components/SessionHeaderActions';

type Play = 'online' | 'friends' | 'computer';
const PLAY_TITLES: Record<Play, string> = { online: 'Play online', friends: 'With friends', computer: 'Vs computer' };
const MAIN_MODES: { mode: LudoMode; title: string; sub: string }[] = [
  { mode: '1v1', title: '2 Players', sub: 'Head to head' },
  { mode: 'ffa4', title: '4 Players', sub: 'Everyone for themselves' },
  { mode: '2v2', title: 'Team Up', sub: 'Two against two' },
];
const BIG_MODES: LudoMode[] = ['2v2v2', '4v4', '1v5'];
const NO_CACHE = { headers: { 'Cache-Control': 'no-cache' } };

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetchApi(url, NO_CACHE);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** The game's name in four coloured tiles, with a die turning over beside it. */
function Logo() {
  const [roll, setRoll] = useState(0);
  const [face, setFace] = useState(6);
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const timer = setInterval(() => {
      setFace(1 + Math.floor(Math.random() * 6));
      setRoll((r) => r + 1);
    }, 3200);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1400, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(bob, { toValue: 0, duration: 1400, useNativeDriver: NATIVE_DRIVER }),
      ]),
    );
    loop.start();
    return () => { clearInterval(timer); loop.stop(); };
  }, []);
  const lift = (from: number, to: number) => bob.interpolate({ inputRange: [0, 1], outputRange: [from, to] });

  return (
    <View style={styles.logo} accessibilityRole="header" accessibilityLabel="Guranda Ludo">
      <View style={styles.pieces}>
        <Animated.View style={{ transform: [{ translateY: lift(0, -8) }] }}><Pawn seat={0} width={34} /></Animated.View>
        <Animated.View style={{ transform: [{ translateY: lift(-6, 2) }] }}><Pawn seat={3} width={34} /></Animated.View>
        <Animated.View style={{ marginHorizontal: 8, transform: [{ translateY: lift(-4, 4) }] }}>
          <Die value={face} rollKey={roll} size={54} />
        </Animated.View>
        <Animated.View style={{ transform: [{ translateY: lift(2, -6) }] }}><Pawn seat={2} width={34} /></Animated.View>
        <Animated.View style={{ transform: [{ translateY: lift(-8, 0) }] }}><Pawn seat={1} width={34} /></Animated.View>
      </View>
      <View style={styles.letters}>
        {['L', 'U', 'D', 'O'].map((letter, i) => (
          <Animated.View key={letter + i} style={{ transform: [{ translateY: lift(i % 2 ? -3 : 3, i % 2 ? 3 : -3) }, { rotate: `${[-7, 4, -4, 7][i]}deg` }] }}>
            <LinearGradient colors={[SEAT_TONES[[0, 2, 1, 3][i]].light, SEAT_TONES[[0, 2, 1, 3][i]].base]} style={[styles.letter, { borderColor: SEAT_TONES[[0, 2, 1, 3][i]].dark }]}>
              <Text style={styles.letterText}>{letter}</Text>
            </LinearGradient>
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

/** One of the three big ways to play. */
function PlayTile({ tone, icon, title, sub, onPress }: {
  tone: ButtonTone;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <GlossyButton tone={tone} big onPress={onPress} accessibilityLabel={title}>
      <View style={styles.tile}>
        <View style={styles.tileIcon}>
          <Ionicons name={icon} size={30} color={BUTTON_TONES[tone].lip} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.tileTitle}>{title}</Text>
          <Text style={styles.tileSub}>{sub}</Text>
        </View>
        <Ionicons name="chevron-forward" size={24} color="#FFF" />
      </View>
    </GlossyButton>
  );
}

export default function LudoLobbyScreen({ navigation, route }: any) {
  const { user } = useAuth();
  const { theme } = useTheme();
  const fontsReady = useLudoFonts();
  const { play, soundOn, toggle } = useLudoSounds();

  const [profile, setProfile] = useState<LudoProfileDto | null>(null);
  const [active, setActive] = useState<LudoGameDto | null>(null);
  const [sheet, setSheet] = useState<Play | 'board' | 'dice' | null>(null);
  const [mode, setMode] = useState<LudoMode>('1v1');
  const [variant, setVariant] = useState<LudoVariant>('classic');
  const [fee, setFee] = useState(0);
  const [code, setCode] = useState('');
  const [searching, setSearching] = useState<number | null>(null); // seconds spent looking
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [leaders, setLeaders] = useState<{ top: LudoLeaderRow[]; myRank: number | null } | null>(null);
  const socket = useRef<Socket | null>(null);

  const load = useCallback(() => {
    getJson<LudoProfileDto>('/ludo/me').then((p) => p && setProfile(p));
    getJson<{ game: LudoGameDto | null }>('/ludo/active').then((r) => setActive(r?.game ?? null));
  }, []);

  const open = (gameId: string) => {
    setSheet(null);
    setBusy(false);
    setSearching(null);
    navigation.navigate('LudoGame', { gameId });
  };

  useEffect(() => {
    const sock = gameSocket('ludo');
    socket.current = sock;
    sock.on('game_created', ({ gameId }: { gameId: string }) => open(gameId));
    sock.on('match_found', ({ gameId }: { gameId: string }) => open(gameId));
    sock.on('ludo_error', ({ message }: { message: string }) => {
      setBusy(false);
      setSearching(null);
      setNotice(message);
    });
    sock.on('connect_error', () => { setBusy(false); setSearching(null); setNotice('Can’t reach the game server. Check your connection.'); });
    return () => { sock.disconnect(); };
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        socket.current?.emit('leave_queue');
        setSearching(null);
        setBusy(false);
        setSheet(null);
      };
    }, [load]),
  );

  // Opened from an invite: go straight into that room.
  const invitedCode = route?.params?.code;
  useEffect(() => {
    if (!invitedCode) return;
    navigation.setParams({ code: undefined });
    setBusy(true);
    socket.current?.emit('join_room', { code: invitedCode });
  }, [invitedCode]);

  useEffect(() => {
    if (searching === null) return;
    const tick = setTimeout(() => setSearching((s) => (s === null ? null : s + 1)), 1000);
    return () => clearTimeout(tick);
  }, [searching]);

  useEffect(() => {
    if (!notice) return;
    const hide = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(hide);
  }, [notice]);

  const openSheet = (next: typeof sheet) => {
    play('tap');
    setNotice('');
    setSheet(next);
    if (next === 'board') {
      setLeaders(null);
      getJson<{ top: LudoLeaderRow[]; myRank: number | null }>('/ludo/leaderboard').then((r) => setLeaders(r ?? { top: [], myRank: null }));
    }
  };

  const start = () => {
    const settings = { mode, variant, entryFee: sheet === 'computer' ? 0 : fee };
    if (sheet === 'online') {
      setSheet(null);
      setSearching(0);
      socket.current?.emit('join_queue', settings);
      return;
    }
    setBusy(true);
    socket.current?.emit(sheet === 'friends' ? 'create_room' : 'start_ai_game', settings);
  };

  const join = () => {
    if (code.trim().length < 6) return;
    setBusy(true);
    socket.current?.emit('join_room', { code: code.trim() });
  };

  const claimDaily = async () => {
    const res = await fetchApi('/ludo/daily', { method: 'POST' }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data) {
      play('coin');
      setProfile(data.profile);
      setNotice(`+${data.claimed} coins. Come back tomorrow for more.`);
    } else {
      setNotice(data?.message ?? 'Could not collect your gift.');
      load();
    }
  };

  const pickDice = async (id: string) => {
    const res = await fetchApi(`/ludo/skins/${id}`, { method: 'POST' }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data) {
      play('coin');
      setProfile(data);
    } else setNotice(data?.message ?? 'Could not change your dice.');
  };

  const session = {
    id: 'ludo',
    label: 'Ludo',
    icon: 'dice',
    gradient: theme.GRADIENTS.sunset,
    route: { name: 'Main', params: { screen: 'Life', params: { screen: 'LudoLobby' } } },
  };

  if (!fontsReady) {
    return (
      <View style={[styles.root, { justifyContent: 'center' }]}>
        <ActivityIndicator color={LUDO.gold} />
      </View>
    );
  }

  const name = user?.displayName || user?.username || 'Player';
  const level = ludoLevelForXp(profile?.xp ?? 0);
  const floor = ludoXpForLevel(level);
  const progress = ((profile?.xp ?? 0) - floor) / (ludoXpForLevel(level + 1) - floor);
  const setup = sheet === 'online' || sheet === 'friends' || sheet === 'computer';
  const shortOfCoins = sheet !== 'computer' && !!profile && profile.coins < fee;

  return (
    <View style={styles.root}>
      <Backdrop />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.sessionPill}>
            <SessionHeaderActions navigation={navigation} session={session} />
          </View>
          <View style={styles.headerRight}>
            <CoinPill amount={profile?.coins ?? null} onPress={() => openSheet('dice')} />
            <RoundButton icon={soundOn ? 'volume-high' : 'volume-mute'} label={soundOn ? 'Mute sounds' : 'Turn sounds on'} onPress={toggle} />
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <Logo />

          <View style={styles.card}>
            <View style={styles.faceWrap}>
              <Avatar uri={user?.avatarUrl} name={name} size={52} tone={SEAT_TONES[3]} />
              <View style={styles.level}><Text style={styles.levelText}>{level}</Text></View>
            </View>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={styles.name} numberOfLines={1}>{name}</Text>
              <View style={styles.xpTrack} accessibilityLabel={`Level ${level}, ${profile?.xp ?? 0} XP`}>
                <LinearGradient colors={['#7CFFB2', '#12B862']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.xpFill, { width: `${Math.max(4, Math.min(100, progress * 100))}%` }]} />
              </View>
              <Text style={styles.stats}>
                {profile ? `${profile.wins} wins · ${profile.played} played · ${profile.winStreak} streak` : ' '}
              </Text>
            </View>
          </View>

          {!!notice && <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text>}

          {active && (
            <GlossyButton
              tone="red"
              icon="play-circle"
              label={active.status === 'waiting' ? 'Back to your room' : 'Resume your game'}
              sub={`${LUDO_MODES[active.mode].label} · ${LUDO_VARIANTS[active.variant].label}`}
              onPress={() => open(active.id)}
            />
          )}

          {profile?.dailyAvailable && (
            <GlossyButton tone="gold" icon="gift" label={`Daily gift: +${profile.dailyAmount}`} sub="Tap to collect your coins" onPress={claimDaily} />
          )}

          <PlayTile tone="blue" icon="globe" title="Play online" sub="Match with real players" onPress={() => openSheet('online')} />
          <PlayTile tone="pink" icon="people" title="With friends" sub="Private room with a code" onPress={() => openSheet('friends')} />
          <PlayTile tone="green" icon="hardware-chip" title="Vs computer" sub="Practise any time, free" onPress={() => openSheet('computer')} />

          <View style={styles.pair}>
            <GlossyButton tone="violet" icon="trophy" label="Leaders" style={{ flex: 1 }} onPress={() => openSheet('board')} />
            <GlossyButton tone="violet" icon="dice" label="Dice shop" style={{ flex: 1 }} onPress={() => openSheet('dice')} />
          </View>
        </ScrollView>
      </SafeAreaView>

      {(searching !== null || (busy && !setup)) && (
        <View style={styles.searching}>
          <Die value={(searching ?? 0) % 6 + 1} rollKey={searching ?? 0} size={72} />
          <Text style={styles.searchingTitle}>{searching === null ? 'Opening the room…' : 'Finding players…'}</Text>
          {searching !== null && (
            <>
              <Text style={styles.searchingSub}>
                {LUDO_MODES[mode].label} · {LUDO_VARIANTS[variant].label} · {searching}s
              </Text>
              {searching >= 20 && (
                <GlossyButton
                  tone="green"
                  label="Play the computer instead"
                  onPress={() => {
                    socket.current?.emit('leave_queue');
                    setSearching(null);
                    setBusy(true);
                    socket.current?.emit('start_ai_game', { mode, variant, entryFee: 0 });
                  }}
                />
              )}
              <GlossyButton
                tone="slate"
                label="Cancel"
                onPress={() => { socket.current?.emit('leave_queue'); setSearching(null); }}
              />
            </>
          )}
        </View>
      )}

      <Sheet visible={setup} title={setup ? PLAY_TITLES[sheet as Play] : ''} onClose={() => { setSheet(null); setBusy(false); }}>
        {sheet === 'friends' && (
          <View style={styles.joinBox}>
            <TextInput
              style={styles.codeInput}
              value={code}
              onChangeText={(t) => setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="ROOM CODE"
              placeholderTextColor="rgba(43,19,96,0.4)"
              autoCapitalize="characters"
              autoCorrect={false}
              onSubmitEditing={join}
              accessibilityLabel="Room code"
            />
            <GlossyButton tone="green" label="Join" disabled={code.length < 6} onPress={join} />
          </View>
        )}
        {!!notice && <Text style={styles.notice}>{notice}</Text>}
        {sheet === 'friends' && <Text style={styles.section}>Or make your own room</Text>}

        <View style={styles.modes}>
          {MAIN_MODES.map((m) => (
            <Pressable
              key={m.mode}
              style={[styles.modeCard, mode === m.mode && styles.picked]}
              onPress={() => setMode(m.mode)}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === m.mode }}
              accessibilityLabel={m.title}
            >
              <View style={styles.modePawns}>
                {LUDO_MODES[m.mode].teams.flat().map((seat) => <Pawn key={seat} seat={seat} width={17} />)}
              </View>
              <Text style={styles.modeTitle}>{m.title}</Text>
              <Text style={styles.modeSub}>{m.sub}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.bigModes}>
          <Text style={styles.bigLabel}>Big boards</Text>
          {BIG_MODES.map((m) => (
            <Pressable key={m} style={[styles.chip, mode === m && styles.chipOn]} onPress={() => setMode(m)} accessibilityRole="button">
              <Text style={[styles.chipText, mode === m && styles.chipTextOn]}>{LUDO_MODES[m].label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.section}>Rules</Text>
        <View style={styles.variants}>
          {(Object.keys(LUDO_VARIANTS) as LudoVariant[]).map((v) => (
            <Pressable
              key={v}
              style={[styles.variant, variant === v && styles.picked]}
              onPress={() => setVariant(v)}
              accessibilityRole="button"
              accessibilityState={{ selected: variant === v }}
              accessibilityLabel={LUDO_VARIANTS[v].label}
            >
              <Text style={styles.modeTitle}>{LUDO_VARIANTS[v].label}</Text>
              <Text style={styles.modeSub}>{LUDO_VARIANTS[v].blurb}</Text>
            </Pressable>
          ))}
        </View>

        {sheet !== 'computer' && (
          <>
            <Text style={styles.section}>Entry (winner takes the pot)</Text>
            <View style={styles.fees}>
              {LUDO_ENTRY_FEES.map((f) => (
                <Pressable key={f} style={[styles.chip, styles.fee, fee === f && styles.chipOn]} onPress={() => setFee(f)} accessibilityRole="button" accessibilityLabel={f ? `${f} coins` : 'Free'}>
                  {f > 0 && <Coin size={14} />}
                  <Text style={[styles.chipText, fee === f && styles.chipTextOn]}>{f || 'Free'}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}

        <GlossyButton
          big
          tone="gold"
          icon="play"
          loading={busy}
          disabled={shortOfCoins}
          label={shortOfCoins ? 'Not enough coins' : sheet === 'online' ? 'Find players' : sheet === 'friends' ? 'Create room' : 'Play'}
          onPress={start}
        />
      </Sheet>

      <Sheet visible={sheet === 'board'} title="Leaderboard" onClose={() => setSheet(null)}>
        {!leaders && <ActivityIndicator color={LUDO.gold} />}
        {leaders?.top.length === 0 && <Text style={styles.stats}>No finished games yet. Be the first on the board.</Text>}
        {!!leaders?.myRank && <Text style={styles.section}>You are number {leaders.myRank}</Text>}
        {leaders?.top.map((row, i) => (
          <View key={row.userId} style={[styles.leader, row.userId === user?.userId && styles.picked]}>
            <Text style={styles.rank}>{['🥇', '🥈', '🥉'][i] ?? i + 1}</Text>
            <Avatar uri={row.avatarUrl} name={row.displayName} size={38} tone={SEAT_TONES[i % SEAT_TONES.length]} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{row.displayName}</Text>
              <Text style={styles.stats}>Level {ludoLevelForXp(row.xp)} · {row.played} played</Text>
            </View>
            <Text style={styles.wins}>{row.wins} wins</Text>
          </View>
        ))}
      </Sheet>

      <Sheet visible={sheet === 'dice'} title="Dice shop" onClose={() => setSheet(null)}>
        <Text style={styles.stats}>Ludo coins are earned by playing. They can't be bought or cashed out.</Text>
        {!!notice && <Text style={styles.notice}>{notice}</Text>}
        <View style={styles.shop}>
          {LUDO_DICE_SKINS.map((skin) => {
            const owned = !!profile?.ownedSkins.includes(skin.id);
            const on = profile?.diceSkin === skin.id;
            return (
              <View key={skin.id} style={[styles.skin, on && styles.picked]}>
                <Die value={5} skin={skin.id} size={52} />
                <Text style={styles.modeTitle}>{skin.name}</Text>
                <GlossyButton
                  small
                  tone={on ? 'slate' : owned ? 'blue' : 'gold'}
                  label={on ? 'In use' : owned ? 'Use' : `${skin.price}`}
                  accessibilityLabel={on ? `${skin.name} in use` : owned ? `Use ${skin.name}` : `Buy ${skin.name} for ${skin.price} coins`}
                  disabled={on || (!owned && (profile?.coins ?? 0) < skin.price)}
                  onPress={() => pickDice(skin.id)}
                />
              </View>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: LUDO.skyBottom },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 6 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sessionPill: { backgroundColor: 'rgba(8,4,40,0.6)', borderRadius: 20, paddingHorizontal: 4 },
  scroll: { paddingHorizontal: 16, paddingBottom: 40, gap: 12, width: '100%', maxWidth: 520, alignSelf: 'center' },
  logo: { alignItems: 'center', gap: 6, paddingTop: 2, paddingBottom: 6 },
  pieces: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  letters: { flexDirection: 'row', gap: 6 },
  letter: { width: 62, height: 68, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 7 },
  letterText: { color: '#FFF', fontFamily: FONT.black, fontSize: 42, textShadowColor: 'rgba(0,0,0,0.3)', textShadowOffset: { width: 0, height: 3 }, textShadowRadius: 0 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: 'rgba(8,4,40,0.45)', borderRadius: 22, padding: 12, borderWidth: 2, borderColor: LUDO.panelLine },
  faceWrap: { width: 58, height: 58, borderRadius: 29, borderWidth: 3, borderColor: LUDO.gold, alignItems: 'center', justifyContent: 'center' },
  level: { position: 'absolute', bottom: -6, right: -6, minWidth: 24, height: 24, borderRadius: 12, backgroundColor: LUDO.gold, borderWidth: 2, borderColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  levelText: { color: '#4A2500', fontFamily: FONT.black, fontSize: 11 },
  name: { color: '#FFF', fontFamily: FONT.heavy, fontSize: 15 },
  xpTrack: { height: 9, borderRadius: 5, backgroundColor: 'rgba(0,0,0,0.4)', overflow: 'hidden' },
  xpFill: { height: '100%', borderRadius: 5 },
  stats: { color: LUDO.textSoft, fontFamily: FONT.semi, fontSize: 11.5 },
  notice: { color: '#FFF', fontFamily: FONT.bold, fontSize: 13, textAlign: 'center', backgroundColor: 'rgba(8,4,40,0.6)', borderRadius: 14, padding: 10, borderWidth: 1.5, borderColor: LUDO.gold, overflow: 'hidden' },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 14, width: '100%' },
  tileIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center', borderBottomWidth: 4, borderColor: 'rgba(0,0,0,0.18)' },
  tileTitle: { color: '#FFF', fontFamily: FONT.black, fontSize: 21, textShadowColor: 'rgba(0,0,0,0.25)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 0 },
  tileSub: { color: '#FFF', fontFamily: FONT.semi, fontSize: 12, opacity: 0.9 },
  pair: { flexDirection: 'row', gap: 12 },
  searching: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(12,4,52,0.92)', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 30 },
  searchingTitle: { color: '#FFF', fontFamily: FONT.black, fontSize: 22 },
  searchingSub: { color: LUDO.textSoft, fontFamily: FONT.semi },
  joinBox: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  codeInput: { flex: 1, minWidth: 0, backgroundColor: '#FFF', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, color: LUDO.ink, fontFamily: FONT.black, fontSize: 20, letterSpacing: 3, textAlign: 'center' },
  section: { color: LUDO.gold, fontFamily: FONT.heavy, fontSize: 13, textAlign: 'center' },
  modes: { flexDirection: 'row', gap: 8 },
  modeCard: { flex: 1, alignItems: 'center', gap: 4, borderRadius: 18, borderWidth: 2.5, borderColor: 'transparent', backgroundColor: LUDO.panelSoft, paddingVertical: 10, paddingHorizontal: 4 },
  picked: { borderColor: LUDO.gold, backgroundColor: 'rgba(255,210,63,0.2)' },
  modePawns: { flexDirection: 'row', height: 24 },
  modeTitle: { color: '#FFF', fontFamily: FONT.heavy, fontSize: 13, textAlign: 'center' },
  modeSub: { color: LUDO.textSoft, fontFamily: FONT.semi, fontSize: 10.5, textAlign: 'center' },
  bigModes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
  bigLabel: { color: LUDO.textSoft, fontFamily: FONT.semi, fontSize: 11.5 },
  chip: { borderRadius: 16, backgroundColor: LUDO.panelSoft, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 2, borderColor: 'transparent' },
  chipOn: { backgroundColor: LUDO.gold, borderColor: '#FFF' },
  chipText: { color: '#FFF', fontFamily: FONT.bold, fontSize: 12 },
  chipTextOn: { color: '#4A2500' },
  variants: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  variant: { flexBasis: '47%', flexGrow: 1, borderRadius: 16, borderWidth: 2.5, borderColor: 'transparent', backgroundColor: LUDO.panelSoft, padding: 10, gap: 3 },
  fees: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8 },
  fee: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  leader: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: 2, borderColor: 'transparent', backgroundColor: LUDO.panelSoft, padding: 8 },
  rank: { width: 30, textAlign: 'center', color: '#FFF', fontFamily: FONT.black, fontSize: 16 },
  wins: { color: LUDO.gold, fontFamily: FONT.black, fontSize: 13 },
  shop: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  skin: { flexBasis: '30%', flexGrow: 1, alignItems: 'center', gap: 8, borderRadius: 18, borderWidth: 2.5, borderColor: 'transparent', backgroundColor: LUDO.panelSoft, paddingVertical: 14, paddingHorizontal: 6 },
});
