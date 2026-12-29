import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Linking, Platform, Pressable, Share, StyleProp, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import SourceChips from './SourceChips';
import { AnswerCardData, CardPlace, cardAsText } from './answerCardData';

type Icon = keyof typeof Ionicons.glyphMap;

// icon and header colours per kind of answer; dark enough for white text
const KINDS: Record<string, { icon: Icon; colors: [string, string] }> = {
  info: { icon: 'sparkles', colors: ['#6D28D9', '#2563EB'] },
  list: { icon: 'list', colors: ['#6D28D9', '#2563EB'] },
  flight: { icon: 'airplane', colors: ['#1D4ED8', '#0891B2'] },
  wallet: { icon: 'wallet', colors: ['#7C3AED', '#DB2777'] },
  finance: { icon: 'trending-up', colors: ['#047857', '#0D9488'] },
  event: { icon: 'calendar', colors: ['#BE185D', '#EA580C'] },
  weather: { icon: 'partly-sunny', colors: ['#0369A1', '#4F46E5'] },
  place: { icon: 'location', colors: ['#0E7490', '#15803D'] },
  shop: { icon: 'bag-handle', colors: ['#7E22CE', '#4F46E5'] },
  food: { icon: 'restaurant', colors: ['#C2410C', '#B45309'] },
  ride: { icon: 'car', colors: ['#0F766E', '#0369A1'] },
  music: { icon: 'musical-notes', colors: ['#BE123C', '#7E22CE'] },
  sport: { icon: 'trophy', colors: ['#15803D', '#4D7C0F'] },
  news: { icon: 'newspaper', colors: ['#475569', '#1E293B'] },
  health: { icon: 'heart', colors: ['#BE123C', '#E11D48'] },
  game: { icon: 'game-controller', colors: ['#4338CA', '#9333EA'] },
};

const SCREENS: Record<string, { label: string; tab: string; screen: string }> = {
  wallet: { label: 'Open wallet', tab: 'Home', screen: 'WalletHome' },
  send_money: { label: 'Send money', tab: 'Home', screen: 'Send' },
  travel: { label: 'Open Travel', tab: 'Life', screen: 'TravelHome' },
  events: { label: 'Open Events', tab: 'Life', screen: 'EventsHome' },
  food: { label: 'Open Eat', tab: 'Life', screen: 'EatHome' },
  shopping: { label: 'Open Shopping', tab: 'Life', screen: 'ShoppingHome' },
  ride: { label: 'Open Ride', tab: 'Life', screen: 'Ride' },
  games: { label: 'Open Games', tab: 'Life', screen: 'Games' },
  health: { label: 'Open Health', tab: 'Life', screen: 'HealthHome' },
  finance: { label: 'Open Finance', tab: 'Life', screen: 'FinanceHome' },
};

// What the user has ticked or picked, and which cards already animated in. Kept outside the
// component because the list unmounts cards that scroll away.
const ticked = new Map<string, number[]>();
const picked = new Map<string, number>();
const entered = new Set<string>();

const haptic = () => { if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {}); };

function Tap({ onPress, style, children, label }: { onPress: () => void; style?: StyleProp<ViewStyle>; children: React.ReactNode; label?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => { haptic(); onPress(); }}
      style={({ pressed }) => [style, pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] }]}
    >
      {children}
    </Pressable>
  );
}

/** Rows arrive one after another the first time a card is shown. */
function Rise({ delay, animate, style, children }: { delay: number; animate: boolean; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const run = useRef(animate).current;
  const progress = useRef(new Animated.Value(run ? 0 : 1)).current;
  useEffect(() => {
    if (!run) return;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      Animated.timing(progress, {
        toValue: 1,
        duration: reduce ? 0 : 200,
        delay: reduce ? 0 : delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    });
  }, [run, delay, progress]);
  return (
    <Animated.View style={[style, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

interface Props {
  id: string;
  card: AnswerCardData;
  navigation: any;
  /** Send a button's prompt as the user's next message. */
  onPrompt?: (text: string) => void;
}

export default function AnswerCard({ id, card, navigation, onPrompt }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [checked, setChecked] = useState<number[]>(() => ticked.get(id) ?? []);
  const [choice, setChoice] = useState<number | null>(() => picked.get(id) ?? null);
  const [copied, setCopied] = useState(false);
  const animate = useRef(!entered.has(id)).current;
  useEffect(() => { entered.add(id); }, [id]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const styles = useThemedStyles(({ COLORS, RADIUS }) => ({
    card: {
      alignSelf: 'stretch', overflow: 'hidden',
      backgroundColor: COLORS.surface,
      borderRadius: RADIUS.lg + 4,
    },
    hero: { padding: 14, gap: 14, overflow: 'hidden' },
    watermark: { position: 'absolute', right: -14, bottom: -22, opacity: 0.14 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    iconChip: { width: 34, height: 34, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.2)', justifyContent: 'center', alignItems: 'center' },
    heading: { flex: 1, minWidth: 0 },
    title: { color: '#FFF', fontSize: 15.5, lineHeight: 20, fontWeight: '800' },
    subtitle: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 1 },
    tool: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.18)', justifyContent: 'center', alignItems: 'center' },
    highlight: { color: '#FFF', fontSize: 34, lineHeight: 40, fontWeight: '900', fontVariant: ['tabular-nums'] },
    highlightLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 12 },
    route: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    placeEnd: { alignItems: 'flex-end' },
    code: { color: '#FFF', fontSize: 28, lineHeight: 32, fontWeight: '900', letterSpacing: 1 },
    placeName: { color: 'rgba(255,255,255,0.8)', fontSize: 11 },
    placeTime: { color: '#FFF', fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
    path: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
    dash: { flex: 1, borderTopWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.6)' },
    body: { padding: 12, gap: 10 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.glass, borderRadius: RADIUS.md, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 11, paddingVertical: 10 },
    rowPicked: { borderColor: COLORS.primary, backgroundColor: COLORS.primary + '1F' },
    rows: { gap: 6 },
    rowMain: { flex: 1, minWidth: 0, gap: 2 },
    rowTitleLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    rowTitle: { color: COLORS.text, fontSize: 13.5, fontWeight: '700', flexShrink: 1 },
    done: { textDecorationLine: 'line-through', color: COLORS.textMuted },
    rowDetail: { color: COLORS.textMuted, fontSize: 12, lineHeight: 16 },
    rowEnd: { alignItems: 'flex-end', gap: 6 },
    rowValue: { color: COLORS.text, fontSize: 14.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
    rowBtn: { backgroundColor: COLORS.primary + '2E', borderRadius: RADIUS.pill, paddingHorizontal: 12, paddingVertical: 6 },
    rowBtnText: { color: COLORS.primary, fontSize: 11.5, fontWeight: '800' },
    badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: RADIUS.pill, backgroundColor: COLORS.secondary + '22' },
    badgeText: { color: COLORS.secondary, fontSize: 10, fontWeight: '800' },
    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    tile: { flexGrow: 1, flexBasis: '45%', backgroundColor: COLORS.glass, borderRadius: RADIUS.md, padding: 11, gap: 2 },
    tileValue: { color: COLORS.text, fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
    progressLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: COLORS.glass, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3 },
    progressText: { color: COLORS.textMuted, fontSize: 11.5, fontWeight: '700' },
    note: { flexDirection: 'row', gap: 6 },
    noteText: { flex: 1, color: COLORS.textMuted, fontSize: 11.5, lineHeight: 16 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    actionWrap: { flexGrow: 1 },
    action: { borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
    actionPlain: { borderWidth: 1, borderColor: COLORS.glassBorder, backgroundColor: COLORS.glass },
    actionPrimaryText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
    actionText: { color: COLORS.text, fontSize: 12.5, fontWeight: '700' },
    openBtn: { flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', paddingVertical: 6 },
    openText: { color: COLORS.secondary, fontSize: 12.5, fontWeight: '800' },
  }));

  const kind = KINDS[card.icon] ?? KINDS.info;
  const rows = card.rows ?? [];
  const layout = card.layout ?? 'list';
  const target = card.openScreen ? SCREENS[card.openScreen] : undefined;
  const canShare = Platform.OS !== 'web' || typeof (globalThis as any).navigator?.share === 'function';

  const toggle = (i: number) => {
    const next = checked.includes(i) ? checked.filter((n) => n !== i) : [...checked, i];
    ticked.set(id, next);
    setChecked(next);
  };
  const pick = (i: number) => { picked.set(id, i); setChoice(i); };
  const copy = () => { Clipboard.setStringAsync(cardAsText(card)).then(setCopied).catch(() => {}); };
  const share = () => { Share.share({ message: cardAsText(card) }).catch(() => {}); };

  const place = (p: CardPlace, end?: boolean) => (
    <View style={end ? styles.placeEnd : undefined}>
      <Text style={styles.code}>{p.code}</Text>
      {!!p.name && <Text style={styles.placeName}>{p.name}</Text>}
      {!!p.time && <Text style={styles.placeTime}>{p.time}</Text>}
    </View>
  );

  const badge = (text?: string) => !!text && <View style={styles.badge}><Text style={styles.badgeText}>{text}</Text></View>;

  const renderRows = () => {
    if (!rows.length) return null;

    if (layout === 'stats') {
      return (
        <View style={styles.tiles}>
          {rows.map((row, i) => (
            <Rise key={i} delay={i * 45} animate={animate} style={styles.tile}>
              <Text style={styles.tileValue}>{row.value ?? '–'}</Text>
              <Text style={styles.rowDetail}>{row.title}</Text>
              {badge(row.badge)}
            </Rise>
          ))}
        </View>
      );
    }

    if (layout === 'steps') {
      const done = checked.length;
      return (
        <View style={styles.rows}>
          <View style={styles.progressLine}>
            <View style={styles.track}>
              <LinearGradient colors={kind.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${(done / rows.length) * 100}%` }]} />
            </View>
            <Text style={styles.progressText}>{done === rows.length ? 'All done 🎉' : `${done} of ${rows.length} done`}</Text>
          </View>
          {rows.map((row, i) => {
            const on = checked.includes(i);
            return (
              <Rise key={i} delay={i * 45} animate={animate}>
                <Tap style={styles.row} onPress={() => toggle(i)} label={`${on ? 'Untick' : 'Tick'} ${row.title}`}>
                  <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? COLORS.success : COLORS.textMuted} />
                  <View style={styles.rowMain}>
                    <Text style={[styles.rowTitle, on && styles.done]}>{row.title}</Text>
                    {!!row.detail && <Text style={styles.rowDetail}>{row.detail}</Text>}
                  </View>
                  {!!row.value && <Text style={styles.rowValue}>{row.value}</Text>}
                </Tap>
              </Rise>
            );
          })}
        </View>
      );
    }

    const options = layout === 'options';
    return (
      <View style={styles.rows}>
        {rows.map((row, i) => {
          const selected = options && choice === i;
          const content = (
            <>
              {options && <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? COLORS.primary : COLORS.textMuted} />}
              <View style={styles.rowMain}>
                <View style={styles.rowTitleLine}>
                  <Text style={styles.rowTitle}>{row.title}</Text>
                  {badge(row.badge)}
                </View>
                {!!row.detail && <Text style={styles.rowDetail}>{row.detail}</Text>}
              </View>
              <View style={styles.rowEnd}>
                {!!row.value && <Text style={styles.rowValue}>{row.value}</Text>}
                {!options && !!row.action && !!onPrompt && (
                  <Tap style={styles.rowBtn} onPress={() => onPrompt(row.action!.prompt)}>
                    <Text style={styles.rowBtnText}>{row.action.label}</Text>
                  </Tap>
                )}
              </View>
            </>
          );
          return (
            <Rise key={i} delay={i * 45} animate={animate}>
              {options
                ? <Tap style={[styles.row, selected && styles.rowPicked]} onPress={() => pick(i)} label={row.title}>{content}</Tap>
                : <View style={styles.row}>{content}</View>}
            </Rise>
          );
        })}
      </View>
    );
  };

  // In an options card the main button confirms whatever is picked.
  const chosen = layout === 'options' && choice !== null ? rows[choice] : undefined;
  const actions = [
    ...(chosen ? [{ label: chosen.action?.label ?? `Choose ${chosen.title}`, prompt: chosen.action?.prompt ?? `I'll go with ${chosen.title}` }] : []),
    ...(card.actions ?? []),
  ];

  return (
    <View style={styles.card}>
      <LinearGradient colors={kind.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
        <View style={styles.watermark} pointerEvents="none">
          <Ionicons name={kind.icon} size={104} color="#FFF" />
        </View>
        <View style={styles.header}>
          <View style={styles.iconChip}>
            <Ionicons name={kind.icon} size={18} color="#FFF" />
          </View>
          <View style={styles.heading}>
            <Text style={styles.title}>{card.title}</Text>
            {!!card.subtitle && <Text style={styles.subtitle}>{card.subtitle}</Text>}
          </View>
          <Tap style={styles.tool} onPress={copy} label="Copy">
            <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={14} color="#FFF" />
          </Tap>
          {canShare && (
            <Tap style={styles.tool} onPress={share} label="Share">
              <Ionicons name="share-social-outline" size={14} color="#FFF" />
            </Tap>
          )}
        </View>

        {!!card.route && (
          <View style={styles.route}>
            {place(card.route.from)}
            <View style={styles.path}>
              <View style={styles.dash} />
              <Ionicons name={kind.icon} size={18} color="#FFF" />
              <View style={styles.dash} />
            </View>
            {place(card.route.to, true)}
          </View>
        )}

        {!!card.highlight && (
          <View>
            <Text style={styles.highlight}>{card.highlight.value}</Text>
            {!!card.highlight.label && <Text style={styles.highlightLabel}>{card.highlight.label}</Text>}
          </View>
        )}
      </LinearGradient>

      <View style={styles.body}>
        {renderRows()}

        {!!card.note && (
          <View style={styles.note}>
            <Ionicons name="information-circle-outline" size={14} color={COLORS.textMuted} />
            <Text style={styles.noteText}>{card.note}</Text>
          </View>
        )}

        {!!card.sources?.length && (
          <SourceChips sources={card.sources} onOpen={(url) => Linking.openURL(url).catch(() => {})} />
        )}

        {!!onPrompt && !!actions.length && (
          <View style={styles.actions}>
            {actions.map((a, i) => (
              <View key={`${i}-${a.label}`} style={styles.actionWrap}>
                <Tap onPress={() => onPrompt(a.prompt)}>
                  {i === 0 ? (
                    <LinearGradient colors={kind.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.action}>
                      <Text style={styles.actionPrimaryText}>{a.label}</Text>
                    </LinearGradient>
                  ) : (
                    <View style={[styles.action, styles.actionPlain]}>
                      <Text style={styles.actionText}>{a.label}</Text>
                    </View>
                  )}
                </Tap>
              </View>
            ))}
          </View>
        )}

        {!!target && (
          <Tap
            style={styles.openBtn}
            onPress={() => navigation.navigate('Main', { screen: target.tab, params: { screen: target.screen, initial: false } })}
          >
            <Text style={styles.openText}>{target.label}</Text>
            <Ionicons name="arrow-forward" size={14} color={COLORS.secondary} />
          </Tap>
        )}
      </View>
    </View>
  );
}
