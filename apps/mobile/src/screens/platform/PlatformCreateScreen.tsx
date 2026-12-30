import React, { useState } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, Alert, KeyboardAvoidingView, Platform as RNPlatform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { WC_TYPES, PLATFORM_COLORS, DAY_SHORT, DAY_NAMES, slotLabel, WcType } from '../../config/watercooler';
import { createPlatform, PlanDay } from '../../data/platformApi';
import { ScreenShell, Card, Label, BigButton, Toggle, accentOf } from './kit';
import { useHardwareBack } from '../../navigation/useHardwareBack';

// Create your platform: 3 steps (name + colour, what you go live with, when),
// then a "you're set" screen. Nothing is saved until the last step.

export default function PlatformCreateScreen({ navigation }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [colorIdx, setColorIdx] = useState(1);
  const [types, setTypes] = useState<WcType[]>([]);
  const [days, setDays] = useState<boolean[]>([false, true, false, true, false, false, false]);
  const [t, setT] = useState(38); // 19:00
  const [remind, setRemind] = useState(true);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  useHardwareBack(step > 0 && !done, () => setStep(step - 1));

  const accent = accentOf(colorIdx);

  const canNext = step === 0 ? name.trim().length >= 2 : step === 1 ? types.length > 0 : days.some(Boolean);

  const toggleType = (id: WcType) => setTypes((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const save = async () => {
    const plan: PlanDay[] = days.map((on) => (on ? { type: types[0], t } : null));
    setSaving(true);
    try {
      await createPlatform({ name: name.trim(), about: about.trim(), colorIdx, liveTypes: types, plan, remindFollowers: remind });
      setDone(true);
    } catch (e: any) {
      Alert.alert('Could not create your platform', e?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    // First planned day from today onwards (Monday-first index, local time).
    const todayIdx = (new Date().getDay() + 6) % 7;
    const nextDay = [0, 1, 2, 3, 4, 5, 6].map((o) => (todayIdx + o) % 7).find((i) => days[i]) ?? -1;
    return (
      <ScreenShell>
        <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 18 }}>
          <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: accent.hex, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' }}>
            <Ionicons name="checkmark" size={44} color={accent.ink} />
          </View>
          <Text style={{ color: COLORS.text, fontSize: 28, fontWeight: '900', textAlign: 'center' }}>{name.trim()} is ready</Text>
          <Text style={{ color: COLORS.textMuted, fontSize: 16, textAlign: 'center', lineHeight: 23 }}>
            {nextDay >= 0 ? `Your first planned live is ${DAY_NAMES[nextDay]} at ${slotLabel(t)}. ` : ''}
            {remind ? 'Your followers will be reminded 15 minutes before.' : 'You can turn reminders on any time.'}
          </Text>
          <BigButton label="Go to my platform" tint={accent.hex} ink={accent.ink} onPress={() => navigation.popTo('PlatformHome')} />
          <BigButton label="Go live now" ghost onPress={() => navigation.replace('GoLive')} />
        </View>
      </ScreenShell>
    );
  }

  const titles = ['Name your platform', 'What will you go live with?', 'When do you usually go live?'];
  const subs = [
    'This is how people find you and what they follow.',
    'Pick all that fit. You can change this later.',
    'Choose your days and a usual start time. You can plan each day later.',
  ];

  return (
    <ScreenShell title="Create your platform" onBack={() => (step === 0 ? navigation.goBack() : setStep(step - 1))}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? accent.hex : COLORS.border }} />
            ))}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ color: COLORS.textMuted, fontSize: 13, fontWeight: '700' }}>Step {step + 1} of 3</Text>
            <Text style={{ color: COLORS.text, fontSize: 26, fontWeight: '900' }}>{titles[step]}</Text>
            <Text style={{ color: COLORS.textMuted, fontSize: 15, lineHeight: 21 }}>{subs[step]}</Text>
          </View>

          {step === 0 && (
            <View style={{ gap: 16 }}>
              <View style={{ gap: 8 }}>
                <Label>Name</Label>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  maxLength={40}
                  placeholder="e.g. Tumi Talks"
                  placeholderTextColor={COLORS.textMuted}
                  style={{ height: 54, borderRadius: 16, paddingHorizontal: 16, fontSize: 18, fontWeight: '700', color: COLORS.text, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder }}
                />
              </View>
              <View style={{ gap: 8 }}>
                <Label>About (optional)</Label>
                <TextInput
                  value={about}
                  onChangeText={setAbout}
                  maxLength={160}
                  multiline
                  placeholder="One line about what people will get"
                  placeholderTextColor={COLORS.textMuted}
                  style={{ minHeight: 80, borderRadius: 16, padding: 16, fontSize: 16, color: COLORS.text, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder, textAlignVertical: 'top' }}
                />
              </View>
              <View style={{ gap: 10 }}>
                <Label>Colour</Label>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                  {PLATFORM_COLORS.map((c, i) => (
                    <TouchableOpacity
                      key={c.name}
                      onPress={() => setColorIdx(i)}
                      accessibilityLabel={c.name}
                      accessibilityState={{ selected: i === colorIdx }}
                      style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.hex, alignItems: 'center', justifyContent: 'center', borderWidth: i === colorIdx ? 3 : 0, borderColor: COLORS.text }}
                    >
                      {i === colorIdx && <Ionicons name="checkmark" size={22} color={c.ink} />}
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              <Card tint={accent.hex} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: accent.hex, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: accent.ink, fontSize: 22, fontWeight: '900' }}>{(name.trim()[0] || '?').toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: '800' }}>{name.trim() || 'Your platform'}</Text>
                  <Text style={{ color: COLORS.textMuted, fontSize: 13 }} numberOfLines={2}>{about.trim() || 'How followers will see you'}</Text>
                </View>
              </Card>
            </View>
          )}

          {step === 1 && (
            <View style={{ gap: 10 }}>
              {WC_TYPES.map((d) => {
                const on = types.includes(d.id);
                return (
                  <TouchableOpacity
                    key={d.id}
                    onPress={() => toggleType(d.id)}
                    activeOpacity={0.85}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 18, backgroundColor: on ? d.tint + '22' : COLORS.glass, borderWidth: 2, borderColor: on ? d.tint : COLORS.glassBorder }}
                  >
                    <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: d.tint, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={d.icon as any} size={22} color="#1a1226" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>{d.name}</Text>
                      <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>{d.blurb}</Text>
                    </View>
                    <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={on ? d.tint : COLORS.textMuted} />
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {step === 2 && (
            <View style={{ gap: 18 }}>
              <View style={{ gap: 10 }}>
                <Label>Days</Label>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {DAY_SHORT.map((d, i) => (
                    <TouchableOpacity
                      key={d}
                      onPress={() => setDays((cur) => cur.map((v, j) => (j === i ? !v : v)))}
                      accessibilityLabel={DAY_NAMES[i]}
                      accessibilityState={{ selected: days[i] }}
                      style={{ flex: 1, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: days[i] ? accent.hex : COLORS.glass, borderWidth: 1, borderColor: days[i] ? accent.hex : COLORS.glassBorder }}
                    >
                      <Text style={{ color: days[i] ? accent.ink : COLORS.text, fontWeight: '800', fontSize: 13 }}>{d}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              <View style={{ gap: 10 }}>
                <Label>Usual start time</Label>
                <TimeStepper t={t} onChange={setT} tint={accent.hex} ink={accent.ink} />
              </View>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>Remind my followers</Text>
                  <Text style={{ color: COLORS.textMuted, fontSize: 13, marginTop: 2 }}>15 minutes before you start</Text>
                </View>
                <Toggle value={remind} onChange={setRemind} tint={accent.hex} />
              </Card>
            </View>
          )}
        </ScrollView>

        <View style={{ padding: 16, paddingTop: 8 }}>
          <BigButton
            label={step === 2 ? 'Create my platform' : 'Next'}
            tint={accent.hex}
            ink={accent.ink}
            disabled={!canNext}
            busy={saving}
            onPress={() => (step === 2 ? save() : setStep(step + 1))}
          />
        </View>
      </KeyboardAvoidingView>
    </ScreenShell>
  );
}

// Half-hour stepper used by the create flow and the plan editor.
export function TimeStepper({ t, onChange, tint, ink }: { t: number; onChange: (t: number) => void; tint: string; ink: string }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const step = (d: number) => onChange((t + d + 48) % 48);
  const btn = {
    width: 52, height: 52, borderRadius: 26, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
    alignItems: 'center' as const, justifyContent: 'center' as const,
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20 }}>
      <TouchableOpacity style={btn} onPress={() => step(-1)} accessibilityLabel="30 minutes earlier">
        <Ionicons name="remove" size={24} color={COLORS.text} />
      </TouchableOpacity>
      <View style={{ minWidth: 128, height: 64, borderRadius: 20, backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: ink, fontSize: 32, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{slotLabel(t)}</Text>
      </View>
      <TouchableOpacity style={btn} onPress={() => step(1)} accessibilityLabel="30 minutes later">
        <Ionicons name="add" size={24} color={COLORS.text} />
      </TouchableOpacity>
    </View>
  );
}
