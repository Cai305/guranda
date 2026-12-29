import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fetchApi } from '../../utils/api';
// Live data must never come from the app's stale-while-revalidate GET cache.
const fresh = (endpoint: string, init: RequestInit = {}) =>
  fetchApi(endpoint, { ...init, headers: { ...((init.headers as Record<string, string>) || {}), 'Cache-Control': 'no-cache' } });

import type { LiveChatMessage } from '../../live/useLiveSocket';
import { AI_COLOR, aiBubbleStyle, LiveAiMessage, LiveAiSwitch, LiveAiThinking } from './LiveAiKit';

// Live chat commands. Everything typed in a live is a plain comment, except a
// message that STARTS with a command:
//   @host  a question or note for the host
//   @all   a call to everyone ("what do you think of what he said?"). Host only.
//   @mods  get the moderators' attention
// The host decides who may use @host and @mods (everyone / moderators / host
// only / off). The server enforces all of this; the checks here only give
// instant feedback and hide commands you can't use.

export type MentionCommand = 'host' | 'all' | 'mods';
export type MentionAccess = 'EVERYONE' | 'STAFF' | 'HOST' | 'OFF';
export type MentionRules = { host: MentionAccess; mods: MentionAccess };
export type ChatRole = 'host' | 'moderator' | 'viewer';

export const DEFAULT_RULES: MentionRules = { host: 'EVERYONE', mods: 'EVERYONE' };

export const COMMAND_INFO: Record<MentionCommand, { label: string; hint: string; color: string }> = {
  host: { label: '@host', hint: 'Ask the host', color: '#ffb020' },
  all: { label: '@all', hint: 'Call everyone in', color: '#ff6b9d' },
  mods: { label: '@mods', hint: 'Get a moderator', color: '#4fd1a5' },
};

export const ACCESS_LABEL: Record<MentionAccess, string> = {
  EVERYONE: 'Everyone',
  STAFF: 'Moderators',
  HOST: 'Only me',
  OFF: 'Off',
};

export function parseCommand(text: string): { command: MentionCommand; rest: string } | null {
  const m = /^\s*@(host|all|mods)\b\s*([\s\S]*)$/i.exec(text);
  return m ? { command: m[1].toLowerCase() as MentionCommand, rest: m[2].trim() } : null;
}

function canUse(command: MentionCommand, role: ChatRole, rules: MentionRules): boolean {
  if (command === 'all') return role === 'host';
  const a = rules[command];
  return a === 'EVERYONE' || (a === 'STAFF' && role !== 'viewer') || (a === 'HOST' && role === 'host');
}

export function allowedCommands(role: ChatRole, rules: MentionRules): MentionCommand[] {
  return (['host', 'all', 'mods'] as MentionCommand[]).filter((c) => canUse(c, role, rules));
}

function denyReason(command: MentionCommand, rules: MentionRules): string {
  if (command === 'all') return 'Only the host can use @all';
  if (rules[command] === 'OFF') return `The host has turned off @${command} in this live`;
  if (rules[command] === 'HOST') return `Only the host can use @${command} in this live`;
  return `Only the host and moderators can use @${command} in this live`;
}

async function readError(res: Response, fallback: string) {
  try {
    const b = await res.json();
    if (typeof b?.message === 'string') return b.message;
    if (Array.isArray(b?.message)) return b.message[0];
  } catch {}
  return fallback;
}

export async function sendMention(roomId: string, command: MentionCommand, text: string) {
  const res = await fresh(`/live/rooms/${roomId}/mention`, { method: 'POST', body: JSON.stringify({ command, text }) });
  if (!res.ok) throw new Error(await readError(res, 'Could not send that'));
  return res.json();
}
export async function getMentionRules(roomId: string): Promise<MentionRules> {
  const res = await fresh(`/live/rooms/${roomId}/mention-rules`);
  if (!res.ok) throw new Error(await readError(res, 'Could not load chat commands'));
  return res.json();
}
export async function setMentionRules(roomId: string, patch: Partial<MentionRules>): Promise<MentionRules> {
  const res = await fresh(`/live/rooms/${roomId}/mention-rules`, { method: 'PUT', body: JSON.stringify(patch) });
  if (!res.ok) throw new Error(await readError(res, 'Could not save that'));
  return res.json();
}

/**
 * One entry point for the chat box. A plain message is a comment; a message
 * that starts with a command you may use goes through the authenticated
 * command route. Returns an error to show, or null when it was sent.
 */
export async function submitChat(
  text: string,
  ctx: { roomId?: string; role: ChatRole; rules: MentionRules; sendComment: (t: string) => void },
): Promise<string | null> {
  const t = text.trim();
  if (!t) return null;
  const parsed = parseCommand(t);
  if (!parsed || !ctx.roomId) {
    ctx.sendComment(t);
    return null;
  }
  if (!parsed.rest) return `Write something after @${parsed.command}`;
  if (!canUse(parsed.command, ctx.role, ctx.rules)) return denyReason(parsed.command, ctx.rules);
  try {
    await sendMention(ctx.roomId, parsed.command, parsed.rest);
    return null;
  } catch (e: any) {
    return e?.message || 'Could not send that';
  }
}

// ───────────────────────── pieces ─────────────────────────

/** Tap-to-insert chips, shown while the box starts with "@" and has no space yet. */
export function MentionChips({
  value, role, rules, onPick, aiEnabled,
}: { value: string; role: ChatRole; rules: MentionRules; onPick: (text: string) => void; aiEnabled?: boolean }) {
  if (!/^\s*@\w*$/.test(value)) return null;
  const typed = value.trim().slice(1).toLowerCase();
  const list = allowedCommands(role, rules).filter((c) => c.startsWith(typed));
  const askAi = !!aiEnabled && 'ai'.startsWith(typed);
  if (list.length === 0 && !askAi) {
    return typed ? null : (
      <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, paddingHorizontal: 14, paddingBottom: 6 }}>
        No chat commands are open to you in this live.
      </Text>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 8, flexWrap: 'wrap' }}>
      {list.map((c) => (
        <TouchableOpacity
          key={c}
          onPress={() => onPick(`@${c} `)}
          accessibilityRole="button"
          accessibilityLabel={`${COMMAND_INFO[c].label}: ${COMMAND_INFO[c].hint}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: COMMAND_INFO[c].color + '2e', borderWidth: 1, borderColor: COMMAND_INFO[c].color }}
        >
          <Text style={{ color: COMMAND_INFO[c].color, fontWeight: '900', fontSize: 13 }}>{COMMAND_INFO[c].label}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>{COMMAND_INFO[c].hint}</Text>
        </TouchableOpacity>
      ))}
      {askAi && (
        <TouchableOpacity
          onPress={() => onPick('@ai ')}
          accessibilityRole="button"
          accessibilityLabel="Ask Guranda AI"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: AI_COLOR + '2e', borderWidth: 1, borderColor: AI_COLOR }}
        >
          <Text style={{ color: AI_COLOR, fontWeight: '900', fontSize: 13 }}>@ai</Text>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>Ask Guranda AI</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/** Small tag shown on a chat line that used a command. */
export function MentionTag({ m }: { m: LiveChatMessage }) {
  if (!m.mention) return null;
  const info = COMMAND_INFO[m.mention.command as MentionCommand];
  if (!info) return null;
  return (
    <View style={{ backgroundColor: info.color, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, marginRight: 6, alignSelf: 'center' }}>
      <Text style={{ color: '#1a1226', fontSize: 11, fontWeight: '900' }}>{m.mention.command === 'all' ? 'HOST TO ALL' : info.label}</Text>
    </View>
  );
}

export const mentionBubbleStyle = (m: LiveChatMessage) => {
  const info = m.mention ? COMMAND_INFO[m.mention.command as MentionCommand] : undefined;
  return info ? { borderLeftWidth: 3, borderLeftColor: info.color, backgroundColor: info.color + '26' } : undefined;
};

/** Full-width banner for ~15s when the host uses @all. */
export function CalloutBanner({ messages }: { messages: LiveChatMessage[] }) {
  const last = [...messages].reverse().find((m) => m.mention?.command === 'all');
  const [shownId, setShownId] = useState<string | null>(null);
  useEffect(() => {
    if (!last) return;
    setShownId(last.id);
    const t = setTimeout(() => setShownId((id) => (id === last.id ? null : id)), 15000);
    return () => clearTimeout(t);
  }, [last?.id]);
  if (!last || shownId !== last.id) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{ position: 'absolute', top: 64, left: 12, right: 12, zIndex: 30, borderRadius: 16, padding: 12, backgroundColor: COMMAND_INFO.all.color, flexDirection: 'row', gap: 10, alignItems: 'center' }}
    >
      <Ionicons name="megaphone" size={20} color="#1a1226" />
      <View style={{ flex: 1 }}>
        <Text style={{ color: '#1a1226', fontSize: 11, fontWeight: '900', letterSpacing: 0.6 }}>{last.senderName.toUpperCase()} ASKS EVERYONE</Text>
        <Text style={{ color: '#1a1226', fontSize: 16, fontWeight: '800' }}>{last.text}</Text>
      </View>
    </View>
  );
}

// ───────────────────────── host chat ─────────────────────────

const ACCESS_ORDER: MentionAccess[] = ['EVERYONE', 'STAFF', 'HOST', 'OFF'];

export function HostChatPanel({
  roomId, messages, sendComment, startOpen, aiEnabled, aiThinking, notice,
}: {
  roomId: string;
  messages: LiveChatMessage[];
  sendComment: (t: string) => void;
  startOpen?: boolean;
  aiEnabled: boolean;
  aiThinking: boolean;
  /** Why the server turned something down (see useLiveSocket). */
  notice: { text: string; nonce: number } | null;
}) {
  const [open, setOpen] = useState(!!startOpen);
  const [tab, setTab] = useState<'all' | 'forme'>('all');
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [rules, setRules] = useState<MentionRules>(DEFAULT_RULES);
  const [showRules, setShowRules] = useState(false);
  const scroller = useRef<ScrollView>(null);
  const inputRef = useRef<TextInput>(null);
  const [sel, setSel] = useState<{ start: number; end: number } | undefined>();
  // Insert a command and put the caret after it, so what you type next follows it.
  const pick = (t: string) => {
    setDraft(t);
    setSel({ start: t.length, end: t.length });
    inputRef.current?.focus();
    setTimeout(() => setSel(undefined), 150);
  };

  useEffect(() => { getMentionRules(roomId).then(setRules).catch(() => {}); }, [roomId]);
  useEffect(() => { if (notice) setNote(notice.text); }, [notice?.nonce]);

  const forMe = messages.filter((m) => m.mention?.command === 'host');
  const list = (tab === 'forme' ? forMe : messages).slice(-40);

  const send = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    const err = await submitChat(draft, { roomId, role: 'host', rules, sendComment });
    setSending(false);
    if (err) { setNote(err); return; }
    setNote('');
    setDraft('');
    setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
  };

  const change = async (key: 'host' | 'mods', value: MentionAccess) => {
    const before = rules;
    setRules({ ...rules, [key]: value });
    try { setRules(await setMentionRules(roomId, { [key]: value })); } catch (e: any) { setRules(before); setNote(e?.message || 'Could not save that'); }
  };

  return (
    <View style={{ backgroundColor: 'rgba(14,13,20,0.92)', borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', overflow: 'hidden' }}>
      <TouchableOpacity onPress={() => setOpen((o) => !o)} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 }}>
        <Ionicons name="chatbubbles" size={18} color="#FFF" />
        <Text style={{ flex: 1, color: '#FFF', fontSize: 14, fontWeight: '800' }}>Chat</Text>
        {forMe.length > 0 && (
          <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: COMMAND_INFO.host.color, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#1a1226', fontSize: 12, fontWeight: '900' }}>{forMe.length}</Text>
          </View>
        )}
        <Ionicons name={open ? 'chevron-down' : 'chevron-up'} size={18} color="rgba(255,255,255,0.7)" />
      </TouchableOpacity>

      {open && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['all', 'forme'] as const).map((t) => (
              <TouchableOpacity key={t} onPress={() => setTab(t)} style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === t ? '#FFF' : 'rgba(255,255,255,0.10)' }}>
                <Text style={{ color: tab === t ? '#1a1226' : '#FFF', fontWeight: '800', fontSize: 12 }}>{t === 'all' ? 'Everything' : `For you${forMe.length ? ` · ${forMe.length}` : ''}`}</Text>
              </TouchableOpacity>
            ))}
            <View style={{ flex: 1 }} />
            <TouchableOpacity onPress={() => setShowRules((s) => !s)} accessibilityLabel="Who can use chat commands" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 32, borderRadius: 16, backgroundColor: showRules ? '#FFF' : 'rgba(255,255,255,0.10)' }}>
              <Ionicons name="at" size={14} color={showRules ? '#1a1226' : '#FFF'} />
              <Text style={{ color: showRules ? '#1a1226' : '#FFF', fontWeight: '800', fontSize: 12 }}>Commands</Text>
            </TouchableOpacity>
          </View>

          {showRules && (
            <View style={{ gap: 10, padding: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' }}>
              <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, lineHeight: 17 }}>
                Everything else in chat is a plain comment. Choose who can start a message with each command.
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: COMMAND_INFO.all.color, fontWeight: '900', width: 52 }}>@all</Text>
                <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 13, flex: 1 }}>Only you. Calls everyone in.</Text>
              </View>
              {(['host', 'mods'] as const).map((k) => (
                <View key={k} style={{ gap: 6 }}>
                  <Text style={{ color: COMMAND_INFO[k].color, fontWeight: '900' }}>@{k} <Text style={{ color: 'rgba(255,255,255,0.6)', fontWeight: '600' }}>{COMMAND_INFO[k].hint}</Text></Text>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {ACCESS_ORDER.map((a) => (
                      <TouchableOpacity key={a} onPress={() => change(k, a)} accessibilityState={{ selected: rules[k] === a }} style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: rules[k] === a ? COMMAND_INFO[k].color : 'rgba(255,255,255,0.10)' }}>
                        <Text style={{ color: rules[k] === a ? '#1a1226' : '#FFF', fontWeight: '800', fontSize: 12 }}>{ACCESS_LABEL[a]}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )}

          <LiveAiSwitch roomId={roomId} enabled={aiEnabled} />

          <ScrollView ref={scroller} style={{ maxHeight: 200 }} showsVerticalScrollIndicator={false}>
            {list.length === 0 ? (
              <Text style={{ color: 'rgba(255,255,255,0.55)', textAlign: 'center', paddingVertical: 14, fontSize: 13 }}>
                {tab === 'forme' ? 'Nothing addressed to you yet. Messages that start with @host show here.' : 'No comments yet.'}
              </Text>
            ) : (
              list.map((m) => (
                <View key={m.id} style={[{ flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 5, paddingHorizontal: 8, borderRadius: 10, marginBottom: 4 }, mentionBubbleStyle(m), aiBubbleStyle(m)]}>
                  {m.ai ? (
                    <LiveAiMessage m={m} />
                  ) : (
                    <>
                      <MentionTag m={m} />
                      <Text style={{ color: '#9fd3ff', fontWeight: '800', fontSize: 13 }}>{m.senderName} </Text>
                      <Text style={{ color: '#FFF', fontSize: 14, flexShrink: 1 }}>{m.text}</Text>
                    </>
                  )}
                </View>
              ))
            )}
            {aiThinking && <LiveAiThinking />}
          </ScrollView>

          <MentionChips value={draft} role="host" rules={rules} onPick={pick} aiEnabled={aiEnabled} />
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <TextInput
              ref={inputRef}
              selection={sel}
              value={draft}
              onChangeText={(t) => { setDraft(t); if (note) setNote(''); }}
              placeholder="Comment, or @all to ask everyone"
              placeholderTextColor="rgba(255,255,255,0.4)"
              maxLength={300}
              onSubmitEditing={send}
              returnKeyType="send"
              style={{ flex: 1, height: 42, borderRadius: 21, paddingHorizontal: 14, color: '#FFF', backgroundColor: 'rgba(255,255,255,0.08)', fontSize: 14 }}
            />
            <TouchableOpacity onPress={send} disabled={!draft.trim() || sending} accessibilityLabel="Send" style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', opacity: draft.trim() ? 1 : 0.5 }}>
              {sending ? <ActivityIndicator color="#1a1226" /> : <Ionicons name="send" size={18} color="#1a1226" />}
            </TouchableOpacity>
          </View>
          {!!note && <Text style={{ color: '#ff9aa8', fontSize: 13, fontWeight: '700' }}>{note}</Text>}
        </View>
      )}
    </View>
  );
}
