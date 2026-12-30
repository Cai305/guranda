// A poster the assistant designed, in a chat or in its own answer. Nothing is
// sent anywhere until someone opens it and chooses to.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import PosterPreview from '../../screens/editor/PosterPreview';
import { aspectOf, openPosterEditor, posterLines, PosterDraft, PosterTarget, templateById } from '../../screens/editor/posterDraft';

/** The card @ai posts. Only the server can post as the AI, so a typed-in one is just text. */
export function decodePosterCard(content: string | null | undefined, fromAi: boolean): PosterDraft | null {
  if (!fromAi || !content?.startsWith('{') || !content.includes('__posterDraftCard')) return null;
  try {
    const card = JSON.parse(content);
    return card.__posterDraftCard && typeof card.templateId === 'string' ? card : null;
  } catch {
    return null;
  }
}

interface Props {
  draft: PosterDraft;
  navigation: any;
  target?: PosterTarget;
}

const WIDTH = 232;

export default function PosterDraftCard({ draft, navigation, target }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const template = templateById(draft.templateId);
  if (!template) return null;
  const ratio = aspectOf(draft.aspect).ratio;
  // Tall shapes are narrowed so the card stays a card.
  const width = Math.min(WIDTH, 300 * ratio);
  const open = () => openPosterEditor(navigation, draft, target);

  return (
    <View style={[s.card, { backgroundColor: COLORS.surface, borderColor: COLORS.border, width: WIDTH + 2 }]}>
      <Pressable onPress={open} accessibilityLabel="Open this poster" style={s.art}>
        <PosterPreview template={template} lines={posterLines(template, draft)} width={width} ratio={ratio} />
      </Pressable>
      <Pressable onPress={open} accessibilityRole="button" style={({ pressed }) => [s.button, { borderTopColor: COLORS.border, opacity: pressed ? 0.6 : 1 }]}>
        <Ionicons name="color-wand" size={16} color={COLORS.primary} />
        <Text style={[s.label, { color: COLORS.primary }]}>{target?.sendToChatId ? 'Edit and send' : 'Open and edit'}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  art: { alignItems: 'center', backgroundColor: '#000' },
  button: { flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 14, fontWeight: '800' },
});
