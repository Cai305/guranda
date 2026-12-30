import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { CATEGORIES, POSTER_TEMPLATES, TemplateCategory } from './posterTemplates';
import { ASPECT_RATIOS, AspectRatioId } from './types';
import PosterPreview from './PosterPreview';
import { aspectOf, openPosterEditor, posterLines, PosterEvent } from './posterDraft';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_WIDTH = (SCREEN_WIDTH - 48) / 2;

export default function PosterCreatorScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const params = route?.params ?? {};
  const { returnScreen, returnParamKey, sendToChatId, sendToName, eventId, eventTitle } = params;
  // Opened from an event: its details are already on the event templates.
  const event: PosterEvent | undefined = eventTitle
    ? {
        id: eventId,
        title: eventTitle,
        category: params.eventCategory,
        venue: params.eventVenue ?? '',
        city: params.eventCity ?? '',
        startsAt: params.eventStartsAt ?? '',
      }
    : undefined;

  const [aspectId, setAspectId] = useState<AspectRatioId>('portrait');
  const [category, setCategory] = useState<TemplateCategory | 'all'>(params.initialCategory ?? (event ? 'event' : 'all'));
  const aspect = aspectOf(aspectId);
  const cardHeight = CARD_WIDTH / aspect.ratio;

  const templates = useMemo(
    () => (category === 'all' ? POSTER_TEMPLATES : POSTER_TEMPLATES.filter((tpl) => tpl.category === category)),
    [category],
  );

  const open = (templateId?: string) =>
    openPosterEditor(
      navigation,
      { templateId, aspect: aspectId, event },
      { returnScreen, returnParamKey, sendToChatId, sendToName, eventId },
    );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.COLORS.background }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={26} color={theme.COLORS.text} />
        </TouchableOpacity>
        <Text numberOfLines={1} style={[styles.title, { color: theme.COLORS.text }]}>
          {event ? 'Poster for your event' : sendToName ? `Poster for ${sendToName}` : 'Create a Poster'}
        </Text>
        <View style={{ width: 26 }} />
      </View>

      <ScrollView horizontal style={styles.chipScroller} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.aspectRow}>
        {ASPECT_RATIOS.map((a) => {
          const active = a.id === aspectId;
          return (
            <TouchableOpacity
              key={a.id}
              onPress={() => setAspectId(a.id)}
              style={[styles.aspectChip, { backgroundColor: active ? theme.COLORS.primary : theme.COLORS.surfaceElevated }]}
            >
              <Ionicons name={a.icon} size={15} color={active ? '#fff' : theme.COLORS.textMuted} />
              <Text style={{ color: active ? '#fff' : theme.COLORS.textMuted, fontWeight: '700', fontSize: 12 }}>{a.label}</Text>
              <Text style={{ color: active ? 'rgba(255,255,255,0.75)' : theme.COLORS.textMuted, fontSize: 10 }}>{a.sublabel}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView horizontal style={styles.chipScroller} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
        {[{ key: 'all' as const, label: 'All' }, ...CATEGORIES].map((c) => {
          const active = c.key === category;
          return (
            <TouchableOpacity
              key={c.key}
              onPress={() => setCategory(c.key)}
              style={[styles.categoryPill, { borderColor: active ? theme.COLORS.primary : theme.COLORS.border }]}
            >
              <Text style={{ color: active ? theme.COLORS.primary : theme.COLORS.textMuted, fontWeight: '600', fontSize: 12 }}>{c.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
        <TouchableOpacity onPress={() => open()} style={[styles.card, { width: CARD_WIDTH, height: cardHeight, borderColor: theme.COLORS.border }]}>
          <View style={[StyleSheet.absoluteFill, styles.blankCard, { backgroundColor: theme.COLORS.surfaceElevated }]}>
            <Ionicons name="add-circle-outline" size={32} color={theme.COLORS.primary} />
            <Text style={[styles.blankLabel, { color: theme.COLORS.text }]}>Blank Canvas</Text>
          </View>
        </TouchableOpacity>

        {templates.map((tpl) => (
          <TouchableOpacity
            key={tpl.id}
            onPress={() => open(tpl.id)}
            accessibilityRole="button"
            accessibilityLabel={`${tpl.label} template`}
            style={[styles.card, { width: CARD_WIDTH, height: cardHeight }]}
          >
            <PosterPreview template={tpl} lines={posterLines(tpl, { event })} width={CARD_WIDTH} ratio={aspect.ratio} />
            <Text style={[styles.cardLabel, { color: '#fff' }]}>{tpl.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  backBtn: { padding: 4 },
  title: { fontSize: 17, fontWeight: '700' },
  // Without this the long template grid squeezes the chip rows flat.
  chipScroller: { flexGrow: 0, flexShrink: 0 },
  aspectRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingBottom: 10 },
  aspectChip: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, gap: 1, minWidth: 66 },
  categoryRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  categoryPill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, padding: 16, paddingTop: 4 },
  card: { borderRadius: 16, overflow: 'hidden', borderWidth: 1 },
  blankCard: { justifyContent: 'center', alignItems: 'center', gap: 8 },
  blankLabel: { fontSize: 13, fontWeight: '700' },
  cardLabel: {
    position: 'absolute',
    bottom: 8,
    left: 10,
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.35)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
});
