import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Linking, Platform, Text, View } from 'react-native';
import { useThemedStyles } from '../../theme/useThemedStyles';
import type { AiBubble } from '../../context/AiConversationContext';
import AiWidgetRenderer from '../ai-widgets/AiWidgetRenderer';
import SourceChips from '../ai-widgets/SourceChips';
import { cardAsText } from '../ai-widgets/answerCardData';

// One renderer for every AI chat surface. An answer that carries widgets is shown as the
// widgets themselves; only real conversation is shown as a chat bubble.

const MARKDOWN_LINK = /\s*\(?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)\)?/g;

/** Web search replies arrive with inline markdown links: lift them out into source chips. */
function splitLinks(text: string) {
  const sources: { title: string; url: string }[] = [];
  const body = text
    .replace(MARKDOWN_LINK, (_m, _label, url: string) => {
      const clean = url.replace(/[?&]utm_source=[^&]+/, '');
      const host = clean.replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0];
      if (!sources.some((s) => s.title === host)) sources.push({ title: host, url: clean });
      return '';
    })
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .trim();
  return { body, sources };
}

// ids already animated, so scrolling a message back into view does not replay its entrance
const entered = new Set<number>();

function Entrance({ id, fresh, children }: { id: number; fresh?: boolean; children: React.ReactNode }) {
  const animate = useRef(!!fresh && !entered.has(id)).current;
  const progress = useRef(new Animated.Value(animate ? 0 : 1)).current;

  useEffect(() => {
    if (!animate) return;
    entered.add(id);
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      Animated.timing(progress, {
        toValue: 1,
        duration: reduce ? 0 : 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    });
  }, [animate, id, progress]);

  return (
    <Animated.View
      style={{ opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}
    >
      {children}
    </Animated.View>
  );
}

interface Props {
  bubble: AiBubble;
  navigation: any;
  onPrompt?: (text: string) => void;
  /** In a chat thread an answer card is written out as a message. */
  chat?: boolean;
}

export default function AiMessage({ bubble, navigation, onPrompt, chat }: Props) {
  const styles = useThemedStyles(({ COLORS, RADIUS }) => ({
    system: { color: COLORS.textMuted, fontSize: 11.5, textAlign: 'center', marginVertical: 2 },
    user: {
      alignSelf: 'flex-end', maxWidth: '82%',
      backgroundColor: COLORS.primary,
      borderRadius: RADIUS.lg, borderBottomRightRadius: 4,
      paddingHorizontal: 12, paddingVertical: 9,
    },
    userText: { color: '#FFF', fontSize: 14, lineHeight: 20 },
    reply: {
      alignSelf: 'flex-start', maxWidth: '88%', gap: 8,
      backgroundColor: COLORS.surface,
      borderRadius: RADIUS.lg, borderBottomLeftRadius: 4,
      paddingHorizontal: 12, paddingVertical: 9,
    },
    replyText: { color: COLORS.text, fontSize: 14, lineHeight: 20 },
    caption: { color: COLORS.textMuted, fontSize: 12.5, lineHeight: 18, marginBottom: 2 },
  }));

  if (bubble.role === 'system') return <Text style={styles.system}>{bubble.text}</Text>;
  if (bubble.role === 'user') {
    return (
      <View style={styles.user}>
        <Text style={styles.userText}>{bubble.text}</Text>
      </View>
    );
  }

  let widgets = bubble.widgets ?? [];
  let { body, sources } = splitLinks(bubble.text);
  const card = widgets.find((w) => w.renderAs === 'answer-card');
  // A chat thread writes a card out as a message; its other widgets (lists, trips) stay.
  if (chat && card) {
    body = cardAsText(card.data);
    sources = card.data.sources ?? [];
    widgets = widgets.filter((w) => w !== card);
  }

  // In the orb the widgets are the answer. An answer card says it all (its reply text is the
  // spoken summary); other widgets keep the reply as a small caption.
  const asMessage = !widgets.length || (chat && !!card);
  const widgetList = !!widgets.length && <AiWidgetRenderer widgets={widgets} navigation={navigation} onPrompt={onPrompt} />;

  return (
    <Entrance id={bubble.id} fresh={bubble.fresh}>
      {asMessage ? (
        <View style={styles.reply}>
          <Text style={styles.replyText} selectable>{body}</Text>
          {!!sources.length && <SourceChips sources={sources} onOpen={(url) => { Linking.openURL(url).catch(() => {}); }} />}
        </View>
      ) : (
        !card && !!body && <Text style={styles.caption}>{body}</Text>
      )}
      {widgetList}
    </Entrance>
  );
}
