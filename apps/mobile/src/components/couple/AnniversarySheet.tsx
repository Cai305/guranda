import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Platform, ActivityIndicator } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';

const toKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromKey = (key: string) => new Date(`${key}T00:00:00`);

interface Props {
  visible: boolean;
  value: string | null;
  saving: boolean;
  onClose: () => void;
  onSave: (date: string | null) => void;
}

export default function AnniversarySheet({ visible, value, saving, onClose, onSave }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [date, setDate] = useState(value ?? toKey(new Date()));

  useEffect(() => {
    if (visible) setDate(value ?? toKey(new Date()));
  }, [visible, value]);

  const styles = useThemedStyles(({ COLORS, RADIUS, SPACING }) => ({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: SPACING.lg },
    card: { backgroundColor: COLORS.surface, borderRadius: RADIUS.lg, padding: SPACING.lg },
    title: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
    sub: { color: COLORS.textMuted, fontSize: 13, marginTop: 4, marginBottom: SPACING.md, lineHeight: 18 },
    save: { marginTop: SPACING.md, backgroundColor: '#F43F5E', borderRadius: RADIUS.pill, paddingVertical: 12, alignItems: 'center' },
    saveText: { color: '#fff', fontWeight: '800' },
    link: { alignItems: 'center', paddingVertical: SPACING.sm, marginTop: 4 },
    linkText: { color: COLORS.textMuted, fontWeight: '600' },
  }));

  if (!visible) return null;

  // Android brings its own dialog, with its own OK and Cancel.
  if (Platform.OS === 'android') {
    return (
      <DateTimePicker
        value={fromKey(date)}
        mode="date"
        maximumDate={new Date()}
        onValueChange={(_, selected) => onSave(toKey(selected))}
        onDismiss={onClose}
      />
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>Your anniversary</Text>
          <Text style={styles.sub}>The day the two of you count from. You both see it.</Text>
          {Platform.OS === 'web' ? (
            // react-native-web's TextInput has no date type, so use the browser's own field.
            React.createElement('input', {
              type: 'date',
              value: date,
              max: toKey(new Date()),
              'aria-label': 'Anniversary date',
              onChange: (e: any) => setDate(e.target.value),
              style: {
                background: COLORS.background, color: COLORS.text, border: `1px solid ${COLORS.glassBorder}`,
                borderRadius: 10, padding: 12, fontSize: 15, colorScheme: 'dark',
              },
            })
          ) : (
            <DateTimePicker
              value={fromKey(date)}
              mode="date"
              display="inline"
              themeVariant="dark"
              maximumDate={new Date()}
              onValueChange={(_, selected) => setDate(toKey(selected))}
            />
          )}
          <TouchableOpacity style={styles.save} onPress={() => onSave(date)} disabled={saving || !date}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save date</Text>}
          </TouchableOpacity>
          {value && (
            <TouchableOpacity style={styles.link} onPress={() => onSave(null)} disabled={saving}>
              <Text style={styles.linkText}>Remove the date</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.link} onPress={onClose}>
            <Text style={styles.linkText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
