import React, { useCallback, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Sheet from '../../components/Sheet';
import { CC } from '../../components/chess/GameParts';
import BotAvatar from '../../components/chess/BotAvatar';
import { Bot, BOTS, botById } from '../../components/chess/bots';
import { controlLabel } from '../../components/chess/chessKit';
import {
  BotGameSave, BotPrefs, BotRecords, DEFAULT_PREFS, loadBotPrefs, loadBotRecords, loadSavedBotGame, saveBotPrefs,
} from '../../components/chess/botStore';

const CONTROLS: { base: number; inc: number }[] = [
  { base: 0, inc: 0 }, { base: 180, inc: 2 }, { base: 300, inc: 0 }, { base: 600, inc: 0 }, { base: 900, inc: 10 }, { base: 1800, inc: 0 },
];
const TIERS: Bot['tier'][] = ['Beginner', 'Intermediate', 'Advanced', 'Master'];

function Seg<T extends string | number | boolean>({ value, options, onChange }: {
  value: T; options: { v: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: CC.panel2, borderRadius: 8, padding: 3 }}>
      {options.map((o) => {
        const on = o.v === value;
        return (
          <TouchableOpacity
            key={String(o.v)}
            onPress={() => onChange(o.v)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={{ flex: 1, paddingVertical: 9, borderRadius: 6, alignItems: 'center', backgroundColor: on ? '#4B4845' : 'transparent' }}
          >
            <Text style={{ color: on ? CC.text : CC.muted, fontWeight: '800', fontSize: 13 }}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function ToggleRow({ label, hint, on, onPress }: { label: string; hint: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="switch" accessibilityState={{ checked: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: CC.text, fontWeight: '700', fontSize: 15 }}>{label}</Text>
        <Text style={{ color: CC.muted, fontSize: 12 }}>{hint}</Text>
      </View>
      <View style={{ width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: on ? CC.green : '#4B4845', alignItems: on ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' }} />
      </View>
    </TouchableOpacity>
  );
}

export default function ChessBotsScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const [records, setRecords] = useState<BotRecords>({});
  const [saved, setSaved] = useState<BotGameSave | null>(null);
  const [prefs, setPrefs] = useState<BotPrefs>(DEFAULT_PREFS);
  const [picked, setPicked] = useState<Bot | null>(null);

  useFocusEffect(useCallback(() => {
    loadBotRecords().then(setRecords);
    loadSavedBotGame().then(setSaved);
    loadBotPrefs().then(setPrefs);
  }, []));

  const update = (patch: Partial<BotPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveBotPrefs(next);
  };

  const start = () => {
    if (!picked) return;
    const color = prefs.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : prefs.color;
    setPicked(null);
    navigation.navigate('ChessBotGame', {
      botId: picked.id, color, base: prefs.base, inc: prefs.inc, takebacks: prefs.takebacks, hints: prefs.hints,
    });
  };

  const savedBot = saved ? botById(saved.botId) : null;

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top }}>
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12 }}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={CC.text} />
        </TouchableOpacity>
        <Text style={{ color: CC.text, fontWeight: '900', fontSize: 20 }}>Play a bot</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        {saved && savedBot && (
          <TouchableOpacity
            onPress={() => navigation.navigate('ChessBotGame', { resume: true })}
            accessibilityRole="button"
            style={{ marginHorizontal: 12, marginBottom: 12, padding: 12, borderRadius: 10, backgroundColor: '#3C4A2B', borderWidth: 2, borderColor: CC.green, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <BotAvatar bot={savedBot} size={44} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: CC.text, fontWeight: '800', fontSize: 16 }}>Resume your game</Text>
              <Text style={{ color: '#C9DDB0', fontSize: 13 }}>
                vs {savedBot.name} · move {Math.floor(saved.moves.length / 2) + 1}
                {saved.base > 0 ? ` · ${controlLabel(saved.base, saved.inc)}` : ''}
              </Text>
            </View>
            <Ionicons name="play" size={22} color={CC.green} />
          </TouchableOpacity>
        )}

        {TIERS.map((tier) => (
          <View key={tier} style={{ marginBottom: 6 }}>
            <Text style={{ color: CC.muted, fontWeight: '800', fontSize: 12, letterSpacing: 0.6, paddingHorizontal: 14, paddingVertical: 8 }}>{tier.toUpperCase()}</Text>
            {BOTS.filter((b) => b.tier === tier).map((b) => {
              const rec = records[b.id];
              const beaten = !!rec && rec.w > 0;
              return (
                <TouchableOpacity
                  key={b.id}
                  onPress={() => setPicked(b)}
                  accessibilityRole="button"
                  accessibilityLabel={`${b.name}, rated about ${b.rating}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: CC.line }}
                >
                  <BotAvatar bot={b} size={48} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ color: CC.text, fontWeight: '800', fontSize: 16 }}>{b.name}</Text>
                      <Text style={{ color: CC.muted, fontSize: 13 }}>≈{b.rating}</Text>
                      {beaten && <Ionicons name="checkmark-circle" size={16} color={CC.green} />}
                    </View>
                    <Text numberOfLines={1} style={{ color: CC.muted, fontSize: 13 }}>{b.tagline}</Text>
                  </View>
                  {rec ? (
                    <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '700' }}>{rec.w}-{rec.d}-{rec.l}</Text>
                  ) : null}
                  <Ionicons name="chevron-forward" size={18} color={CC.muted} />
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
        <Text style={{ color: CC.muted, fontSize: 12, textAlign: 'center', paddingHorizontal: 24, marginTop: 10 }}>
          Ratings are estimates from bot-vs-bot play, and the strongest bots play better on faster phones. Bot games are never rated.
        </Text>
      </ScrollView>

      <Sheet visible={!!picked} onClose={() => setPicked(null)} style={{ backgroundColor: CC.panel }}>
        {picked && (
          <View style={{ padding: 20, gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <BotAvatar bot={picked} size={56} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: CC.text, fontSize: 22, fontWeight: '900' }}>{picked.name} <Text style={{ color: CC.muted, fontSize: 16, fontWeight: '700' }}>≈{picked.rating}</Text></Text>
                <Text style={{ color: CC.muted, fontSize: 13 }}>{picked.tagline}</Text>
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 }}>YOU PLAY</Text>
              <Seg value={prefs.color} onChange={(v) => update({ color: v })} options={[{ v: 'w', label: 'White' }, { v: 'r', label: 'Random' }, { v: 'b', label: 'Black' }]} />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 }}>CLOCK</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {CONTROLS.map((c) => {
                  const on = c.base === prefs.base && c.inc === prefs.inc;
                  return (
                    <TouchableOpacity
                      key={`${c.base}-${c.inc}`}
                      onPress={() => update({ base: c.base, inc: c.inc })}
                      accessibilityState={{ selected: on }}
                      style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, backgroundColor: on ? '#4A5F33' : '#3A3835', borderWidth: 2, borderColor: on ? CC.green : 'transparent' }}
                    >
                      <Text style={{ color: CC.text, fontWeight: '800' }}>{controlLabel(c.base, c.inc)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <ToggleRow label="Takebacks" hint="Undo your last move if you slip" on={prefs.takebacks} onPress={() => update({ takebacks: !prefs.takebacks })} />
            <ToggleRow label="Hints" hint="Three suggested moves per game" on={prefs.hints} onPress={() => update({ hints: !prefs.hints })} />

            <TouchableOpacity
              onPress={start}
              accessibilityRole="button"
              accessibilityLabel={`Play ${picked.name}`}
              style={{ minHeight: 56, borderRadius: 10, backgroundColor: CC.green, borderBottomWidth: 5, borderBottomColor: CC.greenDark, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: '#fff', fontWeight: '900', fontSize: 20 }}>Play</Text>
            </TouchableOpacity>
          </View>
        )}
      </Sheet>
    </View>
  );
}
