// Choosing how long the next messages last: a number of views, or a time limit.
import React, { useState } from 'react';
import { View, Text, Modal, TouchableOpacity, TextInput, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { DAY, HOUR, SelfDestructRule, describeRule } from '../../utils/selfDestruct';

const PRESETS: { rule: SelfDestructRule | null; label: string; icon: any }[] = [
  { rule: null, label: 'Off — messages stay', icon: 'infinite-outline' },
  { rule: { views: 1 }, label: 'View once', icon: 'eye-outline' },
  { rule: { views: 3 }, label: '3 views', icon: 'eye-outline' },
  { rule: { seconds: HOUR }, label: '1 hour', icon: 'timer-outline' },
  { rule: { seconds: DAY }, label: '1 day', icon: 'timer-outline' },
  { rule: { seconds: 7 * DAY }, label: '7 days', icon: 'timer-outline' },
];

const UNITS = [
  { key: 'views', label: 'Views', max: 100 },
  { key: 'hours', label: 'Hours', max: 8760 },
  { key: 'days', label: 'Days', max: 365 },
] as const;

interface Props {
  visible: boolean;
  value: SelfDestructRule | null;
  onSelect: (rule: SelfDestructRule | null) => void;
  onClose: () => void;
}

export default function SelfDestructSheet({ visible, value, onSelect, onClose }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<(typeof UNITS)[number]['key']>('hours');

  const styles = useThemedStyles(({ COLORS, SPACING, RADIUS, TYPOGRAPHY }) => ({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: COLORS.background, borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg, padding: SPACING.lg, paddingBottom: 32, maxHeight: '90%' },
    title: { ...TYPOGRAPHY.h3, color: COLORS.text },
    hint: { color: COLORS.textMuted, fontSize: 12, marginTop: 4, marginBottom: 8, lineHeight: 17 },
    option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
    label: { flex: 1, color: COLORS.text, fontSize: 15 },
    custom: { marginTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 12, gap: 8 },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    input: { width: 72, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, paddingHorizontal: 12, paddingVertical: 8, color: COLORS.text, backgroundColor: COLORS.surface },
    chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border },
    chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
    chipText: { color: COLORS.text, fontSize: 13 },
    set: { backgroundColor: COLORS.primary, borderRadius: RADIUS.md, paddingVertical: 12, alignItems: 'center' },
    setText: { color: '#FFF', fontWeight: '700' },
  }));

  const count = Number(amount);
  const max = UNITS.find((u) => u.key === unit)!.max;
  const valid = Number.isInteger(count) && count >= 1 && count <= max;
  const custom: SelfDestructRule = unit === 'views' ? { views: count } : { seconds: count * (unit === 'hours' ? HOUR : DAY) };
  const same = (rule: SelfDestructRule | null) => JSON.stringify(rule) === JSON.stringify(value);
  const choose = (rule: SelfDestructRule | null) => {
    onSelect(rule);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Disappearing messages</Text>
            <Text style={styles.hint}>
              Applies to the text and media you send until you turn it off. Once used up it is deleted for everyone.
              Someone with it open can still photograph their screen.
            </Text>
            {PRESETS.map((preset) => (
              <TouchableOpacity key={preset.label} style={styles.option} onPress={() => choose(preset.rule)} accessibilityRole="button" accessibilityLabel={preset.label}>
                <Ionicons name={preset.icon} size={20} color={same(preset.rule) ? COLORS.primary : COLORS.textMuted} />
                <Text style={styles.label}>{preset.label}</Text>
                {same(preset.rule) && <Ionicons name="checkmark" size={20} color={COLORS.primary} />}
              </TouchableOpacity>
            ))}
            <View style={styles.custom}>
              <Text style={styles.chipText}>Choose your own</Text>
              <View style={styles.row}>
                <TextInput
                  style={styles.input}
                  value={amount}
                  onChangeText={(t) => setAmount(t.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                  placeholder="e.g. 5"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={4}
                  accessibilityLabel="How many"
                />
                {UNITS.map((u) => (
                  <TouchableOpacity key={u.key} style={[styles.chip, unit === u.key && styles.chipOn]} onPress={() => setUnit(u.key)}>
                    <Text style={[styles.chipText, unit === u.key && { color: '#FFF' }]}>{u.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity style={[styles.set, !valid && { opacity: 0.4 }]} disabled={!valid} onPress={() => choose(custom)}>
                <Text style={styles.setText}>{valid ? `Use ${describeRule(custom).toLowerCase()}` : `Enter 1 to ${max}`}</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
