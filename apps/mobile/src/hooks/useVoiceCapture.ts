import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

// Speech to text for one utterance at a time. Web uses the browser's Web Speech
// API; phones use on-device recognition (expo-speech-recognition), so there is
// no cloud key and no per-request cost. Needs a dev or release build, not Expo Go.

const webRecognition = (): any =>
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    : null;

export function useVoiceCapture() {
  /** Everything heard so far in this utterance, updating as the user speaks. */
  const [transcript, setTranscript] = useState('');
  /** The recogniser stopped on its own (it does after a stretch of silence). */
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const webRef = useRef<any>(null);
  const nativeActiveRef = useRef(false);
  const finalRef = useRef('');
  const interimRef = useRef('');
  // Raised by stop(), so a start still waiting on permission does not go on to listen.
  const generation = useRef(0);

  const canTranscribe = Platform.OS !== 'web' || !!webRecognition();

  const publish = () => setTranscript(`${finalRef.current} ${interimRef.current}`.trim());

  // The listeners only act while a native session of ours is running.
  useSpeechRecognitionEvent('result', (event) => {
    if (!nativeActiveRef.current) return;
    const chunk = event.results[0]?.transcript ?? '';
    if (event.isFinal) {
      finalRef.current = `${finalRef.current} ${chunk}`.trim();
      interimRef.current = '';
    } else {
      interimRef.current = chunk;
    }
    publish();
  });
  useSpeechRecognitionEvent('error', (event) => {
    if (nativeActiveRef.current) setError(event.error || event.message || 'recognition-failed');
  });
  useSpeechRecognitionEvent('end', () => {
    if (nativeActiveRef.current) setEnded(true);
  });

  const release = useCallback(() => {
    generation.current += 1;
    const web = webRef.current;
    webRef.current = null;
    if (web) {
      // Detached first: a late result must not leak into the next utterance.
      web.onresult = null;
      web.onerror = null;
      web.onend = null;
      try { web.abort(); } catch { /* already stopped */ }
    }
    if (nativeActiveRef.current) {
      nativeActiveRef.current = false;
      try { ExpoSpeechRecognitionModule.abort(); } catch { /* already stopped */ }
    }
  }, []);

  useEffect(() => release, [release]);

  const start = useCallback(async () => {
    release();
    const mine = generation.current;
    finalRef.current = '';
    interimRef.current = '';
    setTranscript('');
    setEnded(false);
    setError(null);

    try {
      const Web = webRecognition();
      if (Web) {
        const recognition = new Web();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        recognition.onresult = (event: any) => {
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const chunk = event.results[i][0].transcript;
            if (event.results[i].isFinal) finalRef.current = `${finalRef.current} ${chunk}`.trim();
            else interim += chunk;
          }
          interimRef.current = interim;
          publish();
        };
        recognition.onerror = (event: any) => setError(event.error || 'recognition-failed');
        recognition.onend = () => setEnded(true);
        webRef.current = recognition;
        recognition.start();
        return;
      }

      const { granted } = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (mine !== generation.current) return;
      if (!granted) { setError('not-allowed'); return; }
      nativeActiveRef.current = true;
      ExpoSpeechRecognitionModule.start({
        lang: 'en-US',
        interimResults: true,
        continuous: true,
        // The default mode is for measuring and plays the spoken reply very quietly.
        iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth'], mode: 'default' },
      });
    } catch (e: any) {
      setError(e?.message || 'recognition-failed');
    }
  }, [release]);

  /** Stops listening and returns what was heard. */
  const stop = useCallback((): string => {
    const text = `${finalRef.current} ${interimRef.current}`.trim();
    finalRef.current = '';
    interimRef.current = '';
    release();
    setTranscript('');
    return text;
  }, [release]);

  return { start, stop, transcript, ended, error, canTranscribe };
}
