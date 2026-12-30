import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, Pressable, ScrollView, Animated, Easing, AccessibilityInfo,
  KeyboardAvoidingView, Platform, useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle } from 'react-native-svg';
import { useFonts } from 'expo-font';
import { BricolageGrotesque_700Bold, BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque';
import { Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold } from '@expo-google-fonts/figtree';
import { useHardwareBack } from '../../navigation/useHardwareBack';

// "Meet your AI": four steps on one screen. A companion character sits above
// a bottom sheet and changes shape (voice) and face (personality) as you
// choose, and speaks a line in that voice. What it hands to AiAccess is
// unchanged: { name, gender, voice, personality }.

const C = {
  bg: '#120e2b',
  sheet: '#251e4d',
  accent: '#6331e8',
  chip: '#3a3170',
  line: '#8f7fd0',
  text: '#ffffff',
  soft: '#d6cff0',
  step: '#c9c1ea',
  hint: '#b9b1dc',
  ctaText: '#35189c',
  ink: '#1b1538',
};
const F = {
  display: 'BricolageGrotesque_700Bold',
  displayHeavy: 'BricolageGrotesque_800ExtraBold',
  body: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
};

type StepKey = 'name' | 'voice' | 'personality' | 'ready';
const STEPS: StepKey[] = ['name', 'voice', 'personality', 'ready'];

const GENDERS = [
  { key: 'female', label: 'Female' },
  { key: 'male', label: 'Male' },
  { key: 'neutral', label: 'Neutral' },
];

// shape = the body of the companion; card = the small icon on the voice card.
const VOICES = [
  { key: 'warm', label: 'Warm', note: 'Friendly and caring', color: '#ffa283',
    body: 'M30 200C30 90 60 20 120 20C180 20 210 90 210 200Z',
    card: 'M30 200C30 90 60 20 120 20C180 20 210 90 210 200Z',
    line: "Hey, it's good to see you. How did you sleep?" },
  { key: 'calm', label: 'Calm', note: 'Soft and steady', color: '#8fcbff',
    body: 'M4 200C4 114 50 62 120 62C190 62 236 114 236 200Z',
    card: 'M4 200C4 114 50 62 120 62C190 62 236 114 236 200Z',
    line: "Take your time. There's no rush this morning." },
  { key: 'energetic', label: 'Energetic', note: 'Upbeat and lively', color: '#ffd45c',
    body: 'M30 210V84L56 50L80 74L98 24L120 60L142 24L160 74L184 50L210 84V210Z',
    card: 'M20 200V80L56 38L80 66L98 10L120 50L142 10L160 66L184 38L220 80V200Z',
    line: "Morning! Up you get, today's going to be a big one!" },
  { key: 'wise', label: 'Wise', note: 'Thoughtful and deep', color: '#bca4ff',
    body: 'M48 200V84C48 38 82 6 120 6C158 6 192 38 192 84V200Z',
    card: 'M48 200V84C48 38 82 6 120 6C158 6 192 38 192 84V200Z',
    line: 'Before the day starts, what matters most to you?' },
];

const PERSONALITIES = [
  { key: 'companion', label: 'Companion', note: 'A loyal friend by your side', line: "I'm with you today. Want to talk on the way?" },
  { key: 'coach', label: 'Coach', note: 'Pushes you to be better', line: "You said 6am, so it's 6am. Feet on the floor." },
  { key: 'professional', label: 'Professional', note: 'Efficient and precise', line: 'Your ride can be here at 07:40. Shall I book it?' },
  { key: 'playful', label: 'Playful', note: 'Fun, jokes, good vibes', line: "Your alarm and I had a chat. You're outvoted." },
];

const IDEAS = ['Aura', 'Neo', 'Thandi'];

function Face({ personality }: { personality: string }) {
  const stroke = { stroke: C.ink, strokeLinecap: 'round' as const, fill: 'none' };
  switch (personality) {
    case 'coach':
      return (
        <>
          <Circle cx={92} cy={120} r={9} fill={C.ink} />
          <Circle cx={148} cy={120} r={9} fill={C.ink} />
          <Path d="M76 96L104 104M164 96L136 104M102 150Q122 158 142 144" strokeWidth={7} {...stroke} />
        </>
      );
    case 'professional':
      return (
        <>
          <Circle cx={90} cy={116} r={22} fill="#ffffff" stroke={C.ink} strokeWidth={6} />
          <Circle cx={150} cy={116} r={22} fill="#ffffff" stroke={C.ink} strokeWidth={6} />
          <Circle cx={90} cy={117} r={8} fill={C.ink} />
          <Circle cx={150} cy={117} r={8} fill={C.ink} />
          <Path d="M112 114H128M106 158Q120 165 134 158" strokeWidth={6} {...stroke} />
        </>
      );
    case 'playful':
      return (
        <>
          <Circle cx={92} cy={114} r={9} fill={C.ink} />
          <Path d="M136 118Q148 104 160 118" strokeWidth={7} {...stroke} />
          <Path d="M96 140H144Q142 176 120 176Q98 176 96 140Z" fill={C.ink} />
          <Path d="M106 166Q120 154 134 166Q128 176 120 176Q112 176 106 166Z" fill="#ff6f8d" />
        </>
      );
    default:
      return (
        <>
          <Circle cx={92} cy={116} r={9} fill={C.ink} />
          <Circle cx={148} cy={116} r={9} fill={C.ink} />
          <Path d="M98 142Q120 166 142 142" strokeWidth={7} {...stroke} />
        </>
      );
  }
}

function Companion({ voice, personality, size, still }: { voice: string; personality: string; size: number; still: boolean }) {
  const v = VOICES.find((x) => x.key === voice) ?? VOICES[0];
  // A small pop whenever the companion changes: arrives from slightly smaller,
  // decelerating into place. Skipped when the person has reduced motion on.
  const pop = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (still) return;
    pop.setValue(0.93);
    Animated.timing(pop, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [voice, personality, still, pop]);
  return (
    <Animated.View accessible accessibilityRole="image" accessibilityLabel="Your companion" style={{ width: size * 1.2, height: size, transform: [{ scale: pop }] }}>
      <Svg width="100%" height="100%" viewBox="0 0 240 200">
        <Path
          d={v.body}
          fill={v.color}
          {...(voice === 'energetic' ? { stroke: v.color, strokeWidth: 18, strokeLinejoin: 'round' as const } : {})}
        />
        <Face personality={personality} />
      </Svg>
    </Animated.View>
  );
}

function Btn({
  onPress, label, children, style, disabled, selected, role = 'button',
}: {
  onPress: () => void; label: string; children: React.ReactNode; style?: any; disabled?: boolean; selected?: boolean; role?: 'button' | 'radio';
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected }}
      style={({ pressed }) => [style, pressed && !disabled && { opacity: 0.88, transform: [{ scale: 0.98 }] }, disabled && { opacity: 0.4 }]}
    >
      {children}
    </Pressable>
  );
}

export default function AiSetupScreen({ navigation }: any) {
  const [loaded, fontError] = useFonts({
    BricolageGrotesque_700Bold, BricolageGrotesque_800ExtraBold, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold,
  });
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [step, setStep] = useState<StepKey>('name');
  const [name, setName] = useState('');
  const [gender, setGender] = useState('neutral');
  const [voice, setVoice] = useState('warm');
  const [personality, setPersonality] = useState('companion');
  const [focus, setFocus] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  // Each step's content arrives from just below, decelerating into place.
  const enter = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) { enter.setValue(1); return; }
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [step, reduceMotion, enter]);
  const enterStyle = { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] };

  const at = STEPS.indexOf(step);
  useHardwareBack(at > 0, () => setStep(STEPS[at - 1]));
  const clean = name.trim();
  const canContinue = clean.length >= 2;
  const v = VOICES.find((x) => x.key === voice) ?? VOICES[0];
  const p = PERSONALITIES.find((x) => x.key === personality) ?? PERSONALITIES[0];
  const g = GENDERS.find((x) => x.key === gender) ?? GENDERS[2];
  const ready = step === 'ready';
  const figSize = Math.min(217, Math.max(120, winH - 600));

  const finish = () => navigation.navigate('AiAccess', { config: { name: clean, gender, voice, personality } });
  const skip = () => {
    if (navigation.canGoBack()) navigation.goBack();
    // 'Dashboard' is also the name of the unrelated business/creator dashboard
    // on the root stack; 'Main' is the actual tab navigator / home feed.
    else navigation.navigate('Main');
  };
  const next = () => (ready ? finish() : setStep(STEPS[at + 1]));
  const cta = ready ? 'Start talking' : step === 'personality' ? 'Finish' : 'Continue';
  const ctaDisabled = step === 'name' && !canContinue;

  const line = step === 'voice' ? v.line
    : step === 'personality' ? p.line
    : ready ? (clean ? `Hi, I'm ${clean}. Shall we get started?` : 'Hi there. Shall we get started?')
    : '';

  if (!loaded && !fontError) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  const fam = (key: keyof typeof F) => (fontError ? undefined : F[key]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center' }}>
          {/* header */}
          <View style={{ height: 58, paddingLeft: 8, paddingRight: 20, flexDirection: 'row', alignItems: 'center' }}>
            {at > 0 ? (
              <Btn onPress={() => setStep(STEPS[at - 1])} label="Back" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={C.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M15 5l-7 7 7 7" />
                </Svg>
              </Btn>
            ) : <View style={{ width: 8 }} />}
            {!ready ? (
              <>
                <Text style={{ flex: 1, fontSize: 15, color: C.step, fontFamily: fam('semi') }}>Step {at + 1} of 3</Text>
                <Btn onPress={skip} label="Skip for now" style={{ height: 44, justifyContent: 'center' }}>
                  <Text style={{ color: C.text, fontSize: 16, fontFamily: fam('semi') }}>Skip for now</Text>
                </Btn>
              </>
            ) : null}
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {/* what the companion says */}
            <Animated.View style={[{ paddingHorizontal: 24, paddingTop: 4, alignItems: 'center', minHeight: 96 }, enterStyle]}>
              {step === 'name' ? (
                <>
                  <Text accessibilityRole="header" style={{ color: C.text, fontSize: 36, lineHeight: 40, textAlign: 'center', fontFamily: fam('displayHeavy') }}>Meet your AI</Text>
                  <Text style={{ color: C.soft, fontSize: 16, lineHeight: 22, textAlign: 'center', marginTop: 8, fontFamily: fam('body') }}>
                    It learns your life, wakes you up on time, books your rides and keeps you company.
                  </Text>
                </>
              ) : (
                <Text accessibilityLiveRegion="polite" style={{ color: C.text, fontSize: 26, lineHeight: 32, textAlign: 'center', fontFamily: fam('display') }}>{line}</Text>
              )}
            </Animated.View>

            {/* the companion */}
            <View style={{ flex: 1, minHeight: figSize + 8, alignItems: 'center', justifyContent: 'flex-end' }}>
              <Companion voice={voice} personality={personality} size={figSize} still={reduceMotion} />
            </View>

            {/* bottom sheet */}
            <View style={{ backgroundColor: C.sheet, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingTop: 24, paddingHorizontal: 20, paddingBottom: 24 + insets.bottom }}>
              <Animated.View style={enterStyle}>
                {step === 'name' && (
                  <>
                    <Text style={{ color: C.text, fontSize: 22, lineHeight: 28, fontFamily: fam('display') }}>Name your companion</Text>
                    <TextInput
                      value={name}
                      onChangeText={setName}
                      onFocus={() => setFocus(true)}
                      onBlur={() => setFocus(false)}
                      placeholder="Type a name"
                      placeholderTextColor={C.hint}
                      accessibilityLabel="Name your companion"
                      maxLength={16}
                      autoCorrect={false}
                      returnKeyType="done"
                      style={{
                        marginTop: 12, height: 56, width: '100%', paddingHorizontal: 18, borderRadius: 16,
                        borderWidth: 2, borderColor: focus ? C.text : C.line, backgroundColor: C.bg,
                        color: C.text, fontSize: 18, fontFamily: fam('semi'),
                        ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
                      }}
                    />
                    <View style={{ marginTop: 10, flexDirection: 'row', gap: 8 }}>
                      {IDEAS.map((i) => (
                        <Btn key={i} onPress={() => setName(i)} label={`Use the name ${i}`} style={{ height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: C.chip, justifyContent: 'center' }}>
                          <Text style={{ color: C.text, fontSize: 16, fontFamily: fam('semi') }}>{i}</Text>
                        </Btn>
                      ))}
                    </View>
                    <Text style={{ color: C.text, fontSize: 16, marginTop: 22, fontFamily: fam('bold') }}>Gender</Text>
                    <View accessibilityRole="radiogroup" style={{ marginTop: 8, flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: C.bg }}>
                      {GENDERS.map((x) => (
                        <Btn key={x.key} role="radio" selected={gender === x.key} onPress={() => setGender(x.key)} label={x.label}
                          style={{ flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: gender === x.key ? C.accent : 'transparent' }}>
                          <Text style={{ color: C.text, fontSize: 16, fontFamily: fam('semi') }}>{x.label}</Text>
                        </Btn>
                      ))}
                    </View>
                  </>
                )}

                {step === 'voice' && (
                  <>
                    <Text accessibilityRole="header" style={{ color: C.text, fontSize: 22, lineHeight: 28, fontFamily: fam('display') }}>Choose a voice</Text>
                    <View style={{ marginTop: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                      {VOICES.map((x) => {
                        const on = voice === x.key;
                        return (
                          <Btn key={x.key} role="radio" selected={on} onPress={() => setVoice(x.key)} label={`${x.label}. ${x.note}`}
                            style={{ width: '48%', flexGrow: 1, height: 116, paddingVertical: 14, paddingHorizontal: 12, borderWidth: 2, borderRadius: 20, justifyContent: 'space-between', backgroundColor: on ? C.accent : C.bg, borderColor: on ? C.text : C.bg }}>
                            <Svg width={38} height={32} viewBox="0 0 240 200"><Path d={x.card} fill={x.color} /></Svg>
                            <View>
                              <Text style={{ color: C.text, fontSize: 17, fontFamily: fam('bold') }}>{x.label}</Text>
                              <Text style={{ color: C.text, fontSize: 15, lineHeight: 20, fontFamily: fam('body') }}>{x.note}</Text>
                            </View>
                          </Btn>
                        );
                      })}
                    </View>
                  </>
                )}

                {step === 'personality' && (
                  <>
                    <Text accessibilityRole="header" style={{ color: C.text, fontSize: 22, lineHeight: 28, fontFamily: fam('display') }}>Choose a personality</Text>
                    <View style={{ marginTop: 16, gap: 8 }}>
                      {PERSONALITIES.map((x) => {
                        const on = personality === x.key;
                        return (
                          <Btn key={x.key} role="radio" selected={on} onPress={() => setPersonality(x.key)} label={`${x.label}. ${x.note}`}
                            style={{ minHeight: 56, paddingHorizontal: 16, borderWidth: 2, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: on ? C.accent : C.bg, borderColor: on ? C.text : C.bg }}>
                            <Text style={{ color: C.text, fontSize: 17, fontFamily: fam('bold') }}>{x.label}</Text>
                            <Text style={{ color: C.text, fontSize: 15, flexShrink: 1, textAlign: 'right', fontFamily: fam('body') }}>{x.note}</Text>
                          </Btn>
                        );
                      })}
                    </View>
                  </>
                )}

                {ready && (
                  <>
                    <Text accessibilityRole="header" style={{ color: C.text, fontSize: 30, lineHeight: 36, fontFamily: fam('displayHeavy') }}>{(clean || 'Your AI') + ' is ready'}</Text>
                    <Text style={{ color: C.soft, fontSize: 16, lineHeight: 22, marginTop: 8, fontFamily: fam('body') }}>
                      {`${g.label}, with ${voice === 'energetic' ? 'an' : 'a'} ${v.label.toLowerCase()} voice and a ${p.label.toLowerCase()} personality. You can change this any time.`}
                    </Text>
                  </>
                )}
              </Animated.View>

              <View style={{ marginTop: 20, gap: 6 }}>
                <Btn onPress={next} label={cta} disabled={ctaDisabled}
                  style={{ width: '100%', height: 56, borderRadius: 18, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: C.ctaText, fontSize: 18, fontFamily: fam('bold') }}>{cta}</Text>
                </Btn>
                {ready && (
                  <Btn onPress={() => setStep('name')} label="Change something" style={{ width: '100%', height: 48, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: C.text, fontSize: 16, fontFamily: fam('semi') }}>Change something</Text>
                  </Btn>
                )}
              </View>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
