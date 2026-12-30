import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, FlatList, NativeScrollEvent, NativeSyntheticEvent,
  Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ChatMessageDto } from '@mxit2/types';
import { useTheme } from '../../context/ThemeContext';

export type ThreadMessage = ChatMessageDto & { clientId?: string; pending?: boolean; [extra: string]: any };

/** Stays the same while an instant bubble is swapped for the saved message. */
export const threadKey = (m: ThreadMessage) => m.clientId || m.id || `${m.senderId}-${m.createdAt}`;

export interface ThreadHandle {
  toNewest: () => void;
  toMessage: (id: string) => boolean;
}

interface Props {
  messages: ThreadMessage[];
  /** Always holds the latest row renderer. */
  renderRef: React.MutableRefObject<(message: ThreadMessage) => React.ReactNode>;
  /** Changes whenever rows have to be drawn again although the messages didn't. */
  version: unknown;
  /** Keys of messages that just arrived and should ease in. */
  fresh: Set<string>;
  myId?: string;
}

const WEB = Platform.OS === 'web';
const PAGE = 120;
const AWAY = 240;

let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduceMotion = v; }).catch(() => {});

/** A new message rises a few points into place. Old ones are simply there. */
function Appear({ id, fresh, children }: { id: string; fresh: Set<string>; children: React.ReactNode }) {
  const [play] = useState(() => fresh.has(id) && !reduceMotion);
  const progress = useRef(new Animated.Value(play ? 0 : 1)).current;
  useEffect(() => {
    if (!play) return;
    Animated.timing(progress, { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: !WEB }).start();
  }, [play, progress]);
  // Once drawn it must not ease in again after scrolling back. Left a moment
  // so the thread can still tell that this one has just arrived.
  useEffect(() => {
    const timer = setTimeout(() => fresh.delete(id), 600);
    return () => clearTimeout(timer);
  }, [fresh, id]);
  return (
    <Animated.View
      style={[styles.row, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * The message thread. It opens at the newest message, stays there as messages
 * arrive, and is left alone while someone types.
 *
 * Phones use an inverted list. A browser scrolls a column-reverse box from the
 * bottom natively, which keeps wheel and trackpad scrolling smooth.
 */
const ChatThread = forwardRef<ThreadHandle, Props>(function ChatThread({ messages, renderRef, version, fresh, myId }, ref) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const list = useRef<FlatList<ThreadMessage>>(null);
  const scroller = useRef<ScrollView>(null);
  const rows = useRef(new Map<string, any>());
  const away = useRef(false);
  const [showJump, setShowJump] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [wanted, setWanted] = useState<string | null>(null);

  const newestFirst = useMemo(() => (WEB ? [] : [...messages].reverse()), [messages]);
  const shown = useMemo(() => (WEB ? messages.slice(-limit) : []), [messages, limit]);

  const toNewest = useCallback(() => {
    if (WEB) (scroller.current as any)?.getScrollableNode?.()?.scrollTo({ top: 0, behavior: 'smooth' });
    else list.current?.scrollToOffset({ offset: 0, animated: true });
    setUnseen(0);
  }, []);

  const scrollRowIntoView = useCallback((id: string) => {
    const message = messages.find((m) => m.id === id);
    const node = message && rows.current.get(threadKey(message));
    node?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [messages]);

  useImperativeHandle(ref, () => ({
    toNewest,
    toMessage: (id: string) => {
      const index = messages.findIndex((m) => m.id === id);
      if (index < 0) return false;
      if (!WEB) {
        list.current?.scrollToIndex({ index: messages.length - 1 - index, animated: true, viewPosition: 0.5 });
      } else if (index >= messages.length - limit) {
        scrollRowIntoView(id);
      } else {
        setLimit(messages.length - index + 20);
        setWanted(id);
      }
      return true;
    },
  }), [messages, limit, toNewest, scrollRowIntoView]);

  useLayoutEffect(() => {
    if (!wanted) return;
    scrollRowIntoView(wanted);
    setWanted(null);
  }, [wanted, limit, scrollRowIntoView]);

  // My own message always brings me to it; someone else's is counted if I'm reading further up.
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    const last = messages[messages.length - 1];
    const key = last ? threadKey(last) : null;
    const previous = lastKey.current;
    lastKey.current = key;
    if (!previous || !key || key === previous || !fresh.has(key)) return;
    if (last.senderId === myId) toNewest();
    else if (away.current) setUnseen((n) => n + 1);
  }, [messages, fresh, myId, toNewest]);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    // Distance from the newest message: negative offsets in a column-reverse box.
    const now = Math.abs(event.nativeEvent.contentOffset.y) > AWAY;
    if (now === away.current) return;
    away.current = now;
    setShowJump(now);
    if (!now) setUnseen(0);
  }, []);

  const row = useCallback((item: ThreadMessage) => {
    return <Appear id={threadKey(item)} fresh={fresh}>{renderRef.current(item)}</Appear>;
    // `version` is what makes rows redraw, so it belongs here.
  }, [fresh, renderRef, version]);

  const renderItem = useCallback(({ item }: { item: ThreadMessage }) => row(item), [row]);

  return (
    <View style={styles.fill}>
      {WEB ? (
        <ScrollView
          ref={scroller}
          // A thin, quiet scrollbar instead of the browser's bright one.
          style={[styles.reverse, { scrollbarWidth: 'thin', scrollbarColor: `${COLORS.border} transparent` } as object]}
          contentContainerStyle={styles.content}
          onScroll={onScroll}
          scrollEventThrottle={64}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length > limit && (
            <TouchableOpacity style={[styles.earlier, { backgroundColor: COLORS.surface }]} onPress={() => setLimit((n) => n + PAGE)}>
              <Text style={{ color: COLORS.primary, fontWeight: '600', fontSize: 13 }}>Show earlier messages</Text>
            </TouchableOpacity>
          )}
          {shown.map((item) => (
            <View key={threadKey(item)} ref={(node) => { if (node) rows.current.set(threadKey(item), node); else rows.current.delete(threadKey(item)); }}>
              {row(item)}
            </View>
          ))}
        </ScrollView>
      ) : (
        <FlatList
          ref={list}
          inverted
          data={newestFirst}
          keyExtractor={threadKey}
          renderItem={renderItem}
          style={styles.fill}
          contentContainerStyle={styles.content}
          onScroll={onScroll}
          scrollEventThrottle={64}
          initialNumToRender={20}
          maxToRenderPerBatch={12}
          windowSize={11}
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 60 }}
          keyboardShouldPersistTaps="handled"
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
            setTimeout(() => list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 }), 120);
          }}
        />
      )}

      {showJump && (
        <TouchableOpacity
          style={[styles.jump, { backgroundColor: COLORS.surface, borderColor: COLORS.border }]}
          onPress={toNewest}
          accessibilityLabel={unseen ? `${unseen} new messages` : 'Jump to the newest message'}
        >
          <Ionicons name="chevron-down" size={20} color={COLORS.text} />
          {unseen > 0 && (
            <View style={[styles.badge, { backgroundColor: COLORS.primary }]}>
              <Text style={styles.badgeText}>{unseen > 99 ? '99+' : unseen}</Text>
            </View>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
});

export default memo(ChatThread);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  reverse: { flex: 1, flexDirection: 'column-reverse' },
  content: { paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  row: { width: '100%' },
  earlier: { alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, marginBottom: 8 },
  jump: {
    position: 'absolute', right: 12, bottom: 10, width: 38, height: 38, borderRadius: 19, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center', elevation: 3,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
  },
  badge: { position: 'absolute', top: -6, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#FFF', fontSize: 10, fontWeight: '700' },
});
