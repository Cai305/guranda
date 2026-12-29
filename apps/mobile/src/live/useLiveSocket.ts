import { useEffect, useRef, useState, useCallback } from 'react';
import type { PublicPrompt, PromptStats } from '../data/promptApi';
import { io, Socket } from 'socket.io-client';
import { API_BASE_URL } from '../utils/api';
import { getAuthToken } from '../services/gameSocket';
import type { LiveSoundType } from './useLiveSound';

// Real-time chat/reactions for a live room, over the same
// Socket.IO server used for regular chat (namespaced /live so
// event names never collide). Works on every platform — only the
// video path is web-only, this is plain WebSocket messaging.

export interface LiveChatMessage {
  id: string;
  senderId?: string;
  senderName: string;
  text: string;
  ts: number;
  // Extended message types
  msgType?: 'text' | 'emoji' | 'gif';
  emojiType?: LiveSoundType;  // only when msgType === 'emoji'
  gifUrl?: string;               // only when msgType === 'gif'
  // Set by the server when the message started with @host / @all / @mods.
  mention?: { command: 'host' | 'all' | 'mods'; role: 'host' | 'moderator' | 'viewer' };
  // Set by the server on Guranda AI's replies to "@ai".
  ai?: boolean;
  replyTo?: { senderName: string; text: string };
}

// Payload for sending special messages (senderName/id/ts added by hook)
export type LiveSpecialMessagePayload = {
  text: string;
  msgType: 'emoji';
  emojiType: LiveSoundType;
} | {
  text?: string;
  msgType: 'gif';
  gifUrl: string;
};

export interface LiveGiftEvent {
  giftType: string;
  icon: string;
  label: string;
  amount: number;
  senderName: string;
  message: string | null;
  nonce: number;
}

export interface LiveAudioRoomEvent {
  type: 'raise_hand' | 'lower_hand' | 'allocate_time';
  payload: any;
  ts: number;
}

export interface LiveParticipant {
  userId: string;
  username: string;
}

export interface WcSignal {
  id: string;
  kind: string;
  data: Record<string, any>;
  from: { userId: string; name: string };
  ts: number;
}

// `staffToken`: pass the signed-in user's JWT only when they are the host or a
// moderator of this room. The server verifies it and, if they really are staff,
// adds this socket to the staff-only room that viewer signals (questions, song
// requests, hands up) are delivered to.
export function useLiveSocket(roomName: string | undefined, staffToken?: string | null) {
  const socketRef = useRef<Socket | null>(null);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [lastReaction, setLastReaction] = useState<{ emoji: string; nonce: number } | null>(null);
  const [lastGift, setLastGift] = useState<LiveGiftEvent | null>(null);
  const [roomEnded, setRoomEnded] = useState(false);
  const [lastSpecialMsg, setLastSpecialMsg] = useState<LiveChatMessage | null>(null);
  const [kicked, setKicked] = useState<'kicked' | 'banned' | null>(null);
  const [participants, setParticipants] = useState<LiveParticipant[]>([]);

  // Watercooler shared state (current question, song, slide...) and, for staff,
  // the queue of viewer signals.
  const [wcState, setWcState] = useState<Record<string, any>>({});
  const [wcSignals, setWcSignals] = useState<WcSignal[]>([]);
  const [wcStaff, setWcStaff] = useState<'pending' | 'ok' | 'denied'>('pending');
  // Live questions: the one that is open (or just closed), the numbers viewers
  // may see, and the fuller numbers the host and moderators get.
  const [livePrompt, setLivePrompt] = useState<PublicPrompt | null>(null);
  const [promptResults, setPromptResults] = useState<Record<string, { counts: number[]; answered: number }>>({});
  const [promptStats, setPromptStats] = useState<Record<string, PromptStats>>({});
  const staffTokenRef = useRef<string | null>(null);
  staffTokenRef.current = staffToken ?? null;

  // "@ai" in this live: whether the host has it on, whether it is writing, and
  // why the server turned down something you sent.
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [chatNotice, setChatNotice] = useState<{ text: string; nonce: number } | null>(null);

  // Audio Room State
  const [raisedHands, setRaisedHands] = useState<string[]>([]);
  const [speakers, setSpeakers] = useState<Record<string, { timerEnd: number }>>({});

  // Category feature events (Shopping/Food/Gaming/Education/
  // Entertainment/Sports/Career/moderation updates). Each carries its own
  // payload shape; consumers read whichever ones their category
  // cares about and ignore the rest.
  const [categoryEvent, setCategoryEvent] = useState<{ type: string; payload: any; nonce: number } | null>(null);

  useEffect(() => {
    if (!roomName) return;
    // The server takes who you are from this token, never from a message.
    const socket = io(`${API_BASE_URL}/live`, {
      auth: (cb) => { getAuthToken().then((token) => cb(token ? { token } : {})).catch(() => cb({})); },
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_live_room', { roomName });
      if (staffTokenRef.current) socket.emit('wc_staff_join', { roomName, token: staffTokenRef.current });
    });
    socket.on('wc_state', (state: Record<string, any>) => setWcState(state || {}));
    socket.on('live_ai_state', (d: { enabled: boolean }) => setAiEnabled(!!d?.enabled));
    socket.on('live_ai_thinking', (d: { thinking: boolean }) => setAiThinking(!!d?.thinking));
    socket.on('live_chat_refused', (d: { message?: string }) => {
      if (d?.message) setChatNotice({ text: d.message, nonce: Date.now() });
    });
    socket.on('wc_signal', (sig: WcSignal) => setWcSignals((prev) => [...prev, sig].slice(-150)));
    socket.on('wc_staff_ok', (d: { signals?: WcSignal[] }) => { setWcStaff('ok'); setWcSignals(d?.signals ?? []); });
    socket.on('wc_staff_denied', () => setWcStaff('denied'));
    socket.on('wc_prompt', (p: PublicPrompt) => {
      setLivePrompt(p);
      if (p?.results) setPromptResults((prev) => ({ ...prev, [p.id]: p.results! }));
    });
    socket.on('wc_prompt_results', (p: any) => {
      if (!p?.id) return;
      // Staff get the full picture (it has an audience); viewers only counts.
      if ('audience' in p) setPromptStats((prev) => ({ ...prev, [p.id]: p as PromptStats }));
      else setPromptResults((prev) => ({ ...prev, [p.id]: { counts: p.counts, answered: p.answered } }));
    });
    socket.on('live_chat_message', (msg: LiveChatMessage) => {
      setMessages(prev => [...prev, msg]);
      // Trigger sound cue for incoming special emoji messages
      if (msg.msgType === 'emoji') setLastSpecialMsg({ ...msg, ts: Date.now() });
    });
    socket.on('live_chat_message_deleted', (data: { messageId: string }) => {
      setMessages(prev => prev.filter(m => m.id !== data.messageId));
    });
    socket.on('live_reaction', (data: { emoji: string }) =>
      setLastReaction({ emoji: data.emoji, nonce: Date.now() }));
    socket.on('live_gift', (gift: Omit<LiveGiftEvent, 'nonce'>) =>
      setLastGift({ ...gift, nonce: Date.now() }));
    socket.on('live_room_ended', () => setRoomEnded(true));
    socket.on('live_kicked', (data: { reason: 'kicked' | 'banned' }) => setKicked(data.reason));
    socket.on('live_participants_update', (data: { participants: LiveParticipant[] }) =>
      setParticipants(data.participants));

    socket.on('live_audio_room_event', (event: LiveAudioRoomEvent) => {
      if (event.type === 'raise_hand') {
        setRaisedHands(prev => {
          if (!prev.includes(event.payload.username)) return [...prev, event.payload.username];
          return prev;
        });
      } else if (event.type === 'lower_hand') {
        setRaisedHands(prev => prev.filter(u => u !== event.payload.username));
      } else if (event.type === 'allocate_time') {
        // payload: { username: string, durationMs: number }
        setSpeakers(prev => ({
          ...prev,
          [event.payload.username]: { timerEnd: Date.now() + event.payload.durationMs }
        }));
        // Auto lower hand when promoted
        setRaisedHands(prev => prev.filter(u => u !== event.payload.username));
      }
    });

    const categoryEvents = [
      'live_pinned_product', 'live_pinned_food', 'live_linked_game', 'live_score_update',
      'live_quiz_update', 'live_poll_update', 'live_prediction_update', 'live_job_posted', 'live_question_asked',
      'live_topic_update', 'live_showcase_update', 'live_dating_update', 'live_moderation_update',
      'live_guest_update', 'live_ride_status_update',
    ];
    categoryEvents.forEach(type => {
      socket.on(type, (payload: any) => setCategoryEvent({ type, payload, nonce: Date.now() }));
    });

    return () => {
      socket.emit('leave_live_room', { roomName });
      socket.disconnect();
      socketRef.current = null;
      setAiEnabled(false);
      setAiThinking(false);
      setChatNotice(null);
    };
  }, [roomName]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!roomName || !staffToken || !socket?.connected) return;
    socket.emit('wc_staff_join', { roomName, token: staffToken });
  }, [roomName, staffToken]);

  const dismissSignal = useCallback((id: string) => setWcSignals((prev) => prev.filter((x) => x.id !== id)), []);

  const sendMessage = useCallback((text: string) => {
    socketRef.current?.emit('live_chat_message', { roomName, text, msgType: 'text' });
  }, [roomName]);

  const sendSpecialMessage = useCallback((msg: LiveSpecialMessagePayload) => {
    socketRef.current?.emit('live_chat_message', { roomName, text: '', ...msg });
  }, [roomName]);

  const deleteMessage = useCallback((messageId: string) => {
    socketRef.current?.emit('delete_chat_message', { roomName, messageId });
  }, [roomName]);

  const sendReaction = useCallback((emoji: string) => {
    socketRef.current?.emit('live_reaction', { roomName, emoji });
  }, [roomName]);

  const sendAudioRoomEvent = useCallback((type: 'raise_hand' | 'lower_hand' | 'allocate_time', payload: any) => {
    socketRef.current?.emit('live_audio_room_event', { roomName, type, payload });
  }, [roomName]);

  return {
    messages,
    sendMessage,
    sendSpecialMessage,
    deleteMessage,
    sendReaction,
    lastReaction,
    lastGift,
    lastSpecialMsg,
    roomEnded,
    kicked,
    participants,
    categoryEvent,
    raisedHands,
    speakers,
    sendAudioRoomEvent,
    wcState,
    wcSignals,
    wcStaff,
    dismissSignal,
    aiEnabled,
    aiThinking,
    chatNotice,
    livePrompt,
    promptResults,
    promptStats,
  };
}
