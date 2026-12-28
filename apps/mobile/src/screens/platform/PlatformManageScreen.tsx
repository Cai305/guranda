import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../context/ThemeContext';
import { WHO_CAN_WATCH } from '../../config/watercooler';
import { MyPlatform, getMyPlatform, updatePlatform, deletePlatform } from '../../data/platformApi';
import { ScreenShell, Card, Label, Row, Toggle, BigButton, accentOf, Centered } from './kit';

export default function PlatformManageScreen({ navigation }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [p, setP] = useState<MyPlatform | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  useFocusEffect(useCallback(() => { getMyPlatform().then(setP).catch(() => setP(null)); }, []));

  if (p === undefined) return <ScreenShell title="Platform settings" onBack={() => navigation.goBack()}><Centered><ActivityIndicator color={COLORS.primary} /></Centered></ScreenShell>;
  if (p === null) return <ScreenShell title="Platform settings" onBack={() => navigation.goBack()}><Centered><Text style={{ color: COLORS.textMuted }}>You don't have a platform yet.</Text></Centered></ScreenShell>;

  const accent = accentOf(p.colorIdx);

  const change = async (patch: Parameters<typeof updatePlatform>[0]) => {
    const before = p;
    setP({ ...p, ...(patch as any) });
    setSaving(true);
    try {
      await updatePlatform(patch);
    } catch (e: any) {
      setP(before);
      Alert.alert('Could not save that', e?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    Alert.alert(
      `Delete ${p.name}?`,
      'Your plan, followers and team are removed. Your past lives stay in your history. This cannot be undone.',
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Delete platform',
          style: 'destructive',
          onPress: async () => {
            try {
              await deletePlatform();
              navigation.popToTop?.();
              navigation.goBack?.();
            } catch (e: any) {
              Alert.alert('Could not delete', e?.message || 'Please try again.');
            }
          },
        },
      ],
    );

  return (
    <ScreenShell title="Platform settings" onBack={() => navigation.goBack()}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 40 }}>
        <View style={{ gap: 6 }}>
          <Label>Who can watch</Label>
          <Card style={{ paddingVertical: 4 }}>
            {WHO_CAN_WATCH.map((w, i) => (
              <Row
                key={w.id}
                last={i === WHO_CAN_WATCH.length - 1}
                title={w.label}
                sub={w.hint}
                onPress={() => change({ whoCanWatch: w.id as any })}
                right={<Ionicons name={p.whoCanWatch === w.id ? 'radio-button-on' : 'radio-button-off'} size={22} color={p.whoCanWatch === w.id ? accent.hex : COLORS.textMuted} />}
              />
            ))}
          </Card>
        </View>

        <View style={{ gap: 6 }}>
          <Label>Your lives</Label>
          <Card style={{ paddingVertical: 4 }}>
            <Row title="Save my lives" sub="Keep a list of past lives on your page" right={<Toggle value={p.saveLives} tint={accent.hex} onChange={(v) => change({ saveLives: v })} />} />
            <Row title="Captions" sub="Show captions to viewers" right={<Toggle value={p.captions} tint={accent.hex} onChange={(v) => change({ captions: v })} />} />
            <Row last title="Remind my followers" sub="15 minutes before a planned live" right={<Toggle value={p.remindFollowers} tint={accent.hex} onChange={(v) => change({ remindFollowers: v })} />} />
          </Card>
        </View>

        <View style={{ gap: 6 }}>
          <Label>Need a break?</Label>
          <Card style={{ paddingVertical: 4 }}>
            <Row last title="Take a break" sub="Pauses reminders and tells followers you're away. Your plan is kept." right={<Toggle value={p.onBreak} tint={accent.hex} onChange={(v) => change({ onBreak: v })} />} />
          </Card>
        </View>

        {saving && <Text style={{ color: COLORS.textMuted, textAlign: 'center', fontSize: 13 }}>Saving…</Text>}
        <BigButton label="View my public page" ghost icon="eye-outline" onPress={() => navigation.navigate('PlatformPublic', { platformId: p.id })} />
        <BigButton label="Delete platform" danger onPress={remove} />
      </ScrollView>
    </ScreenShell>
  );
}
