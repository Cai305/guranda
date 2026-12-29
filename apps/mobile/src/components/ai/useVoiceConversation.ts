import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Speech from 'expo-speech';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import type { AiBubble, AiPendingAction } from '../../context/AiConversationContext';
import { clean, readApproval, sentences, toSpeech } from './voiceText';

export type VoicePhase = 'off' | 'listening' | 'thinking' | 'speaking' | 'paused';

// A pause this long ends the user's turn.
const END_OF_TURN_MS = 1400;
const NOTHING_SAID_MS = 8000;
// After this many silent turns the mic is switched off until tapped.
const SILENT_TURNS = 3;

const FATAL: Record<string, string> = {
  'not-allowed': 'Allow the microphone to talk to me.',
  'service-not-allowed': 'Voice recognition is turned off on this device.',
  'audio-capture': 'No microphone was found.',
  network: 'Voice recognition needs a connection.',
  'language-not-supported': 'This device cannot recognise English speech.',
};

interface Options {
  enabled: boolean;
  /** Which conversation is open, so switching assistants starts afresh. */
  threadKey: string;
  messages: AiBubble[];
  working: boolean;
  pending: AiPendingAction | null;
  send: (text: string) => unknown;
  resolve: (approved: boolean) => unknown;
}

// Turns the open conversation into a spoken one: listen, send what was said,
// read the reply aloud, listen again. It watches the conversation rather than
// its own requests, so a tapped card button or Approve is answered aloud too.
export function useVoiceConversation(options: Options) {
  const { enabled, threadKey, messages, working, pending } = options;
  const capture = useVoiceCapture();
  const [phase, setPhaseState] = useState<VoicePhase>('off');
  const [note, setNote] = useState<string | null>(null);

  const latest = useRef(options);
  latest.current = options;
  const phaseRef = useRef<VoicePhase>('off');
  const heard = useRef(new Set<number>());
  const asked = useRef<string | null>(null);
  const silentTurns = useRef(0);
  const turnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Raised to abandon whatever is being said.
  const speech = useRef(0);

  const setPhase = (next: VoicePhase) => { phaseRef.current = next; setPhaseState(next); };
  const clearTurnTimer = () => { if (turnTimer.current) { clearTimeout(turnTimer.current); turnTimer.current = null; } };

  const hush = () => {
    speech.current += 1;
    if (speechTimer.current) { clearTimeout(speechTimer.current); speechTimer.current = null; }
    void Speech.stop();
  };

  const pause = (why: string) => {
    clearTurnTimer();
    hush();
    capture.stop();
    setNote(why);
    setPhase('paused');
  };

  const listen = () => {
    clearTurnTimer();
    if (!capture.canTranscribe) { pause('Voice is not available in this browser. Type instead.'); return; }
    setNote(null);
    setPhase('listening');
    void capture.start();
    turnTimer.current = setTimeout(() => finishTurnRef.current(), NOTHING_SAID_MS);
  };

  /** What should happen now that nothing is being said. */
  const carryOn = () => {
    const { enabled: on, working: busy, pending: action } = latest.current;
    if (!on) return;
    if (busy) { setPhase('thinking'); return; }
    if (action && asked.current !== action.toolUseId) {
      asked.current = action.toolUseId;
      say(`${clean(action.summary).replace(/[.?!]+$/, '')}. Say yes to approve, or no to cancel.`);
      return;
    }
    listen();
  };

  const say = (text: string) => {
    clearTurnTimer();
    capture.stop();
    hush();
    const mine = speech.current;
    const parts = sentences(text);
    setNote(text);
    setPhase('speaking');
    const next = (i: number) => {
      if (mine !== speech.current) return;
      if (speechTimer.current) clearTimeout(speechTimer.current);
      if (i >= parts.length) { speechTimer.current = null; carryOn(); return; }
      let done = false;
      const advance = () => { if (!done) { done = true; next(i + 1); } };
      // In case the engine never reports that it finished.
      speechTimer.current = setTimeout(advance, 4000 + parts[i].length * 110);
      Speech.speak(parts[i], { onDone: advance, onError: advance });
    };
    next(0);
  };

  const finishTurn = () => {
    if (phaseRef.current !== 'listening') return;
    clearTurnTimer();
    const text = capture.stop();
    if (!text) {
      silentTurns.current += 1;
      if (silentTurns.current >= SILENT_TURNS) pause('Tap the mic when you want to talk.');
      else listen();
      return;
    }
    silentTurns.current = 0;
    const { pending: action, send, resolve } = latest.current;
    if (action) {
      const approved = readApproval(text);
      if (approved === null) { say('Please say yes to approve, or no to cancel.'); return; }
      setPhase('thinking');
      void resolve(approved);
      return;
    }
    setNote(text);
    setPhase('thinking');
    // If nothing comes of it (no request started), go back to listening.
    void Promise.resolve(send(text)).finally(() => setTimeout(() => {
      if (phaseRef.current === 'thinking' && !latest.current.working) carryOn();
    }, 400));
  };
  // Timers outlive the render that set them.
  const finishTurnRef = useRef(finishTurn);
  finishTurnRef.current = finishTurn;

  // Start and stop with voice mode, and afresh when the assistant changes.
  useEffect(() => {
    if (!enabled) return undefined;
    heard.current = new Set(latest.current.messages.map((m) => m.id));
    asked.current = null;
    silentTurns.current = 0;
    carryOn();
    return () => {
      clearTurnTimer();
      hush();
      capture.stop();
      setNote(null);
      setPhase('off');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, threadKey]);

  // Read out what arrives. History is not marked fresh, so it stays quiet.
  useEffect(() => {
    if (!enabled) return;
    const arrived = messages.filter((m) => m.fresh && m.role !== 'user' && !heard.current.has(m.id));
    if (!arrived.length) return;
    arrived.forEach((m) => heard.current.add(m.id));
    const text = arrived.map(toSpeech).filter(Boolean).join(' ');
    if (text) say(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, enabled]);

  // A request started by touch stops the mic; one that ends quietly restarts it.
  useEffect(() => {
    if (!enabled) return;
    if (working && phaseRef.current !== 'speaking') {
      clearTurnTimer();
      capture.stop();
      setPhase('thinking');
    } else if (!working && phaseRef.current === 'thinking') {
      carryOn();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working, enabled]);

  // An approval can also arrive, or be answered by touch, while listening.
  useEffect(() => {
    if (enabled && pending && phaseRef.current === 'listening') carryOn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.toolUseId, enabled]);

  useEffect(() => {
    if (phaseRef.current !== 'listening' || !capture.transcript) return;
    clearTurnTimer();
    turnTimer.current = setTimeout(() => finishTurnRef.current(), END_OF_TURN_MS);
  }, [capture.transcript]);

  useEffect(() => {
    if (capture.ended && phaseRef.current === 'listening') {
      // Not at once: a recogniser that fails straight away would spin.
      clearTurnTimer();
      turnTimer.current = setTimeout(() => finishTurnRef.current(), 600);
    }
  }, [capture.ended]);

  useEffect(() => {
    if (capture.error && FATAL[capture.error] && phaseRef.current !== 'off') pause(FATAL[capture.error]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capture.error]);

  // Never listen from the background.
  useEffect(() => {
    if (!enabled) return undefined;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && phaseRef.current !== 'off') pause('Tap the mic when you want to talk.');
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  /** The mic button: send now, cut the reply short, or start listening again. */
  const tapMic = () => {
    if (phaseRef.current === 'listening') { finishTurn(); return; }
    if (phaseRef.current === 'speaking') { hush(); listen(); return; }
    if (phaseRef.current === 'paused') { silentTurns.current = 0; listen(); }
  };

  return { phase, note, transcript: capture.transcript, tapMic };
}
