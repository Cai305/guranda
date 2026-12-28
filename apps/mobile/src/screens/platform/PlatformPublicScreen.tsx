import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Alert, ActivityIndicator, Share } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../context/ThemeContext';
import { slotLabel } from '../../config/watercooler';
import { PublicPlatform, getPublicPlatform, followPlatform, remindMe, requestToHelp } from '../../data/platformApi';
import { ScreenShell, Card, Label, Row, Toggle, BigButton, TypeBadge, Centered, accentOf, ago } from './kit';

// What a follower sees: who this is, whether to follow, tonight's live, what's
// coming up, and past lives.
export default function PlatformPublicScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const platformId: string | undefined = route?.params?.platformId;
  const [p, setP] = useState<PublicPlatform | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!platformId) { setP(null); setError('This platform link is not complete.'); return; }
    getPublicPlatform(platformId).then((r) => { setError(''); setP(r); }).catch((e) => { setError(e?.message || 'This platform is not available.'); setP(null); });
  }, [platformId]));

  if (p === undefined) return <ScreenShell onBack={() => navigation.goBack()} title=""><Centered><ActivityIndicator color={COLORS.primary} /></Centered></ScreenShell>;
  if (p === null) return <ScreenShell onBack={() => navigation.goBack()} title=""><Centered><Text style={{ color: COLORS.textMuted, textAlign: 'center' }}>{error || 'This platform is not available.'}</Text></Centered></ScreenShell>;

  const accent = accentOf(p.colorIdx);

  const doFollow = async () => {
    setBusy(true);
    try {
      const r = await followPlatform(p.id, !p.following);
      setP({ ...p, following: r.following, followers: r.followers, reminding: r.following ? p.reminding : false });
    } catch (e: any) { Alert.alert('Could not update that', e?.message || ''); } finally { setBusy(false); }
  };
  const doRemind = async (v: boolean) => {
    try { const r = await remindMe(p.id, v); setP({ ...p, reminding: r.reminding }); } catch (e: any) { Alert.alert('Could not set a reminder', e?.message || ''); }
  };
  const doHelp = async () => {
    try { await requestToHelp(p.id); Alert.alert('Request sent', `${p.name} will see that you'd like to help.`); } catch (e: any) { Alert.alert('Could not send your request', e?.message || ''); }
  };

  return (
    <ScreenShell onBack={() => navigation.goBack()} title="">
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 40 }}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: accent.hex, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: accent.ink, fontSize: 36, fontWeight: '900' }}>{(p.name[0] || '?').toUpperCase()}</Text>
          </View>
          <Text style={{ color: COLORS.text, fontSize: 26, fontWeight: '900', textAlign: 'center' }}>{p.name}</Text>
          {!!p.about && <Text style={{ color: COLORS.textMuted, fontSize: 15, textAlign: 'center', lineHeight: 21 }}>{p.about}</Text>}
          <Text style={{ color: COLORS.textMuted, fontSize: 14, fontWeight: '700' }}>{p.followers} follower{p.followers === 1 ? '' : 's'}</Text>
        </View>

        {p.isOwner ? (
          <BigButton label="Open my platform" tint={accent.hex} ink={accent.ink} onPress={() => navigation.replace('PlatformHome')} />
        ) : (
          <BigButton label={p.following ? 'Following' : 'Follow'} tint={accent.hex} ink={accent.ink} ghost={p.following} icon={p.following ? 'checkmark' : 'add'} busy={busy} onPress={doFollow} />
        )}

        {p.onBreak && (
          <Card><Text style={{ color: COLORS.text, fontWeight: '800' }}>{p.name} is on a break.</Text><Text style={{ color: COLORS.textMuted, marginTop: 2 }}>Follow to hear when they're back.</Text></Card>
        )}

        {p.tonight && (
          <Card tint={accent.hex} style={{ gap: 8 }}>
            <Label style={{ color: accent.hex }}>Tonight</Label>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ color: COLORS.text, fontSize: 28, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{slotLabel(p.tonight.t)}</Text>
              <TypeBadge type={p.tonight.type} />
            </View>
            {!p.isOwner && p.following && (
              <Row last title="Remind me" sub="15 minutes before" right={<Toggle value={p.reminding} tint={accent.hex} onChange={doRemind} />} />
            )}
          </Card>
        )}

        {p.comingUp.length > 0 && (
          <View style={{ gap: 6 }}>
            <Label>Coming up</Label>
            <Card style={{ paddingVertical: 4 }}>
              {p.comingUp.map((c, i) => (
                <Row key={c.day} last={i === p.comingUp.length - 1} title={c.day} right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><TypeBadge type={c.type} small /><Text style={{ color: COLORS.text, fontWeight: '800' }}>{slotLabel(c.t)}</Text></View>} />
              ))}
            </Card>
            {p.daysOff.length > 0 && <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>Off: {p.daysOff.join(', ')}</Text>}
          </View>
        )}

        {p.pastLives.length > 0 && (
          <View style={{ gap: 6 }}>
            <Label>Past lives</Label>
            <Card style={{ paddingVertical: 4 }}>
              {p.pastLives.map((l, i) => (
                <Row key={l.id} last={i === p.pastLives.length - 1} title={l.title} sub={`${ago(l.startedAt)} · ${l.minutes} min`} />
              ))}
            </Card>
          </View>
        )}

        <View style={{ gap: 10 }}>
          <BigButton label="Share" ghost icon="share-outline" onPress={() => Share.share({ message: `${p.name} on Guranda: https://app.watercoolerhub.co.za/platform/${p.id}` })} />
          {!p.isOwner && <BigButton label="Ask to help run this" ghost icon="people-outline" onPress={doHelp} />}
        </View>
      </ScrollView>
    </ScreenShell>
  );
}
