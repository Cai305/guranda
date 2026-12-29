import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';

interface Props {
  sources: { title: string; url: string }[];
  onOpen: (url: string) => void;
}

/** Web pages an answer came from, as tappable chips instead of raw links in the text. */
export default function SourceChips({ sources, onOpen }: Props) {
  const { theme } = useTheme();
  const styles = useThemedStyles(({ COLORS, RADIUS }) => ({
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
      backgroundColor: COLORS.glass, borderRadius: RADIUS.pill,
      paddingHorizontal: 9, paddingVertical: 4,
    },
    text: { color: COLORS.textMuted, fontSize: 11, fontWeight: '600' },
  }));

  return (
    <View style={styles.row}>
      {sources.map((s) => (
        <TouchableOpacity key={s.url} style={styles.chip} activeOpacity={0.7} onPress={() => onOpen(s.url)} accessibilityRole="link">
          <Ionicons name="link-outline" size={12} color={theme.COLORS.textMuted} />
          <Text style={styles.text}>{s.title}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}
