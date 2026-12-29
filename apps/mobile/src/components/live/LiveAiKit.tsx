import React, { useState } from 'react';
import { View, Text, Switch, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fetchApi } from '../../utils/api';
import type { LiveChatMessage } from '../../live/useLiveSocket';

// "@ai" in a live: viewers ask in the chat, everyone sees the answer. The host
// switches it on and can switch it off at any moment.

export const AI_COLOR = '#38d6e0';

export async function setLiveAi(roomId: string, enabled: boolean): Promise<void> {
  const res = await fetchApi(`/live/rooms/${roomId}/ai`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (!res.ok) throw new Error('Could not change that. Check your connection and try again.');
}

export const aiBubbleStyle = (m: LiveChatMessage) =>
  m.ai ? { borderWidth: 1, borderColor: AI_COLOR, backgroundColor: 'rgba(56,214,224,0.14)' } : undefined;

/** An AI reply: who asked what, then the answer. `ai` is only ever set by the server. */
export function LiveAiMessage({ m, fontSize = 13 }: { m: LiveChatMessage; fontSize?: number }) {
  return (
    <View style={{ width: '100%', gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Ionicons name="sparkles" size={12} color={AI_COLOR} />
        <Text style={{ color: AI_COLOR, fontWeight: '800', fontSize }}>{m.senderName}</Text>
      </View>
      {!!m.replyTo && (
        <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.6)', fontSize: fontSize - 2 }}>
          to {m.replyTo.senderName}: {m.replyTo.text}
        </Text>
      )}
      <Text style={{ color: '#FFF', fontSize, lineHeight: fontSize + 5 }}>{m.text}</Text>
    </View>
  );
}

export function LiveAiThinking() {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, marginBottom: 6 }}
    >
      <ActivityIndicator size="small" color={AI_COLOR} />
      <Text style={{ color: AI_COLOR, fontSize: 12, fontWeight: '700' }}>Guranda AI is thinking…</Text>
    </View>
  );
}

/** The host's switch. `enabled` follows the server, so it is right after a reconnect too. */
export function LiveAiSwitch({ roomId, enabled }: { roomId: string; enabled: boolean }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const change = async (next: boolean) => {
    setSaving(true);
    setError('');
    try {
      await setLiveAi(roomId, next);
    } catch (e: any) {
      setError(e?.message || 'Could not change that');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ padding: 10, borderRadius: 14, gap: 6, backgroundColor: enabled ? 'rgba(56,214,224,0.14)' : 'rgba(255,255,255,0.06)' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Ionicons name="sparkles" size={18} color={AI_COLOR} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#FFF', fontSize: 13, fontWeight: '800' }}>Guranda AI in this chat</Text>
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, lineHeight: 16 }}>
            {enabled ? 'On. Anyone can type @ai, and everyone sees the answer.' : 'Off. Turn on to let viewers ask with @ai.'}
          </Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={change}
          disabled={saving}
          accessibilityLabel="Let viewers ask Guranda AI"
          trackColor={{ true: AI_COLOR, false: 'rgba(255,255,255,0.25)' }}
        />
      </View>
      {!!error && <Text style={{ color: '#ff9aa8', fontSize: 12, fontWeight: '700' }}>{error}</Text>}
    </View>
  );
}
