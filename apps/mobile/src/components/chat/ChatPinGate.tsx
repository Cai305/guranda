import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, Switch, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import {
  biometricsReady, forgetSavedPin, hasSavedPin, savePinForBiometrics, setChatPin,
  syncChatPrivacy, unlockChats, unlockWithBiometrics, useChatPrivacy,
} from '../../utils/chatLock';
import { useAuth } from '../../context/AuthContext';

type Step = 'enter' | 'new' | 'confirm' | 'current';

interface Props {
  /** Why the PIN is being asked for. */
  reason: string;
  /** Replace the PIN instead of unlocking with it. */
  change?: boolean;
  onDone: () => void;
}

// The one place the chat PIN is typed: to create it, to open protected chats,
// to change it, or to reset it with the account password.
export default function ChatPinGate({ reason, change = false, onDone }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { user } = useAuth();
  const { hasPin, userId } = useChatPrivacy();

  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<Step>('enter');
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState('');
  const [current, setCurrent] = useState('');
  const [resetting, setResetting] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [canUseBiometrics, setCanUseBiometrics] = useState(false);
  const [saved, setSaved] = useState(false);
  const [remember, setRemember] = useState(false);
  const asked = useRef(false);

  const styles = useThemedStyles(({ COLORS, SPACING, RADIUS, TYPOGRAPHY }) => ({
    wrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg, gap: SPACING.md },
    badge: { width: 64, height: 64, borderRadius: 32, backgroundColor: COLORS.primary + '26', justifyContent: 'center', alignItems: 'center' },
    title: { ...TYPOGRAPHY.h3, color: COLORS.text, textAlign: 'center' },
    reason: { color: COLORS.textMuted, textAlign: 'center', fontSize: 14, maxWidth: 300 },
    dots: { flexDirection: 'row', gap: 10, height: 18, alignItems: 'center' },
    dot: { width: 13, height: 13, borderRadius: 7, borderWidth: 1.5, borderColor: COLORS.primary },
    dotOn: { backgroundColor: COLORS.primary },
    error: { color: COLORS.error, fontSize: 13, textAlign: 'center', minHeight: 18 },
    pad: { flexDirection: 'row', flexWrap: 'wrap', width: 252, justifyContent: 'space-between', rowGap: 12 },
    key: { width: 72, height: 60, borderRadius: RADIUS.md, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, justifyContent: 'center', alignItems: 'center' },
    keyText: { color: COLORS.text, fontSize: 24, fontWeight: '600' },
    keyOk: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
    link: { paddingVertical: 8 },
    linkText: { color: COLORS.primary, fontWeight: '600' },
    remember: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    rememberText: { color: COLORS.text, fontSize: 14 },
    input: { width: 252, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: 12, color: COLORS.text, backgroundColor: COLORS.surface },
  }));

  useEffect(() => {
    let live = true;
    (async () => {
      if (user?.userId) await syncChatPrivacy(user.userId);
      const [able, has] = await Promise.all([biometricsReady(), hasSavedPin()]);
      if (!live) return;
      setCanUseBiometrics(able);
      setSaved(able && has);
      setReady(true);
    })();
    return () => { live = false; };
  }, [user?.userId, userId]);

  useEffect(() => {
    if (!ready) return;
    setStep(!hasPin ? 'new' : change ? 'current' : 'enter');
  }, [ready, hasPin, change]);

  const biometric = async () => {
    setError('');
    try {
      if (await unlockWithBiometrics()) onDone();
    } catch (e: any) {
      setError(e.message);
      setSaved(await hasSavedPin());
    }
  };

  // Offer the fingerprint straight away, once.
  useEffect(() => {
    if (ready && saved && step === 'enter' && !asked.current) {
      asked.current = true;
      void biometric();
    }
  }, [ready, saved, step]);

  const submit = async () => {
    if (pin.length < 4 || busy) return;
    setError('');
    if (resetting && !password) { setError('Enter your account password first.'); return; }
    if (step === 'current') { setCurrent(pin); setPin(''); setStep('new'); return; }
    if (step === 'new') { setFirst(pin); setPin(''); setStep('confirm'); return; }
    if (step === 'confirm' && pin !== first) {
      setPin('');
      setStep('new');
      setError('Those PINs did not match. Choose it again.');
      return;
    }
    setBusy(true);
    try {
      if (step === 'enter') {
        await unlockChats(pin);
      } else {
        await setChatPin({
          pin,
          ...(change && !resetting ? { currentPin: current } : {}),
          ...(resetting ? { password } : {}),
        });
        // A saved copy of the old PIN is no use now.
        if (saved) await forgetSavedPin();
      }
      if (remember) await savePinForBiometrics(pin);
      onDone();
    } catch (e: any) {
      setError(e.message);
      setPin('');
      if (step === 'confirm') { setStep(change && !resetting ? 'current' : 'new'); setCurrent(''); }
    } finally {
      setBusy(false);
    }
  };

  const press = (digit: string) => {
    setError('');
    setPin((p) => (p.length < 8 ? p + digit : p));
  };

  if (!ready) {
    return <View style={styles.wrap}><ActivityIndicator color={COLORS.primary} /></View>;
  }

  const title = {
    enter: 'Enter your chat PIN',
    current: 'Enter your current PIN',
    new: hasPin ? 'Choose a new PIN' : 'Create a chat PIN',
    confirm: 'Enter it again',
  }[step];

  return (
    <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
      <View style={styles.badge}>
        <Ionicons name="lock-closed" size={30} color={COLORS.primary} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.reason}>
        {step === 'new' && !hasPin ? '4 to 8 digits. It opens your locked and hidden chats.' : reason}
      </Text>

      {resetting && (step === 'new' || step === 'confirm') && (
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Your account password"
          placeholderTextColor={COLORS.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />
      )}

      <View style={styles.dots} accessibilityLabel={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
          <View key={i} style={[styles.dot, i < pin.length && styles.dotOn]} />
        ))}
      </View>
      <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>

      <View style={styles.pad}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <TouchableOpacity key={d} style={styles.key} onPress={() => press(d)} accessibilityLabel={d}>
            <Text style={styles.keyText}>{d}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity style={styles.key} onPress={() => setPin((p) => p.slice(0, -1))} accessibilityLabel="Delete digit">
          <Ionicons name="backspace-outline" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.key} onPress={() => press('0')} accessibilityLabel="0">
          <Text style={styles.keyText}>0</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.key, styles.keyOk, { opacity: pin.length >= 4 && !busy ? 1 : 0.4 }]}
          onPress={submit}
          disabled={pin.length < 4 || busy}
          accessibilityLabel="Confirm PIN"
        >
          {busy ? <ActivityIndicator color="#FFF" /> : <Ionicons name="checkmark" size={28} color="#FFF" />}
        </TouchableOpacity>
      </View>

      {canUseBiometrics && !saved && step !== 'current' && (
        <View style={styles.remember}>
          <Text style={styles.rememberText}>Use fingerprint or face next time</Text>
          <Switch value={remember} onValueChange={setRemember} />
        </View>
      )}
      {saved && step === 'enter' && (
        <TouchableOpacity style={styles.link} onPress={biometric}>
          <Text style={styles.linkText}>Use fingerprint or face</Text>
        </TouchableOpacity>
      )}
      {hasPin && !resetting && (step === 'enter' || step === 'current') && (
        <TouchableOpacity style={styles.link} onPress={() => { setResetting(true); setPin(''); setError(''); setStep('new'); }}>
          <Text style={styles.linkText}>Forgot PIN?</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}
