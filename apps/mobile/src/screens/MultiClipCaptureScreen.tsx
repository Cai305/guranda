import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Platform, ScrollView, Image, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useThemedStyles } from '../theme/useThemedStyles';
import { useTheme } from '../context/ThemeContext';
import { uploadMedia } from '../utils/api';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import SimpleSlider from './editor/SimpleSlider';
import { formatTime } from '../data/soundsApi';
import { notify } from '../utils/notify';
import type { PickedSong } from './SongPickerScreen';
import { generateVideoThumbnail, generateFilmstrip } from '../utils/videoThumbnail';
import { EditPlanClip, newClipId } from '../utils/videoEditPlan';

const FILMSTRIP_FRAME_COUNT = 6;

const MAX_CLIP_SECONDS = 60;
const MIN_TOTAL_CLIPS_MS = 500;
const MAX_PHOTOS = 10;
const PHOTO_MS = 3000;
// The longest a photo can be stretched to with the trim handle.
const PHOTO_MAX_MS = 10000;
const COUNTDOWNS = [0, 3, 10];

const lengthOf = (c: EditPlanClip) => (c.trimEndMs ?? c.durationMs) - c.trimStartMs;

interface CapturedClip extends EditPlanClip {
  thumbnailUri: string | null;
  uploading: boolean;
  /** Filmed while the chosen sound was playing, so it is timed to it. */
  withSound?: boolean;
}

// The first step of the "Create" flow, shared by a fresh video, a
// template-backed video, and a duet/stitch response: build an ordered list
// of clips (recorded on-device or picked from the gallery) before handing
// off to VideoEditorScreen. Recording needs a real device build (same
// limitation as PerformanceRecordScreen — expo-camera's recordAsync is
// native-only); picking from the gallery works everywhere, including this
// web preview, so it isn't gated behind a platform check.
//
// Opened with a `sound`, the song plays while each take is recorded and picks
// up where the last one ended, so the takes join into one performance.
export default function MultiClipCaptureScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const templateId: string | undefined = route?.params?.templateId;
  const sourcePerformanceId: string | undefined = route?.params?.sourcePerformanceId;
  const compositionMode: 'DUET' | 'STITCH' | undefined = route?.params?.compositionMode;
  // After a web reload the address bar only holds "[object Object]".
  const sound: PickedSong | undefined = typeof route?.params?.sound === 'object' ? route.params.sound : undefined;
  const soundMs = (sound?.durationSeconds ?? 0) * 1000;

  const [clips, setClips] = useState<CapturedClip[]>([]);
  const [showCamera, setShowCamera] = useState(false);
  const [camPerm, requestCamPerm] = useCameraPermissions();
  const [micPerm, requestMicPerm] = useMicrophonePermissions();
  const cameraRef = useRef<CameraView>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [soundStartMs, setSoundStartMs] = useState(0);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [countdown, setCountdown] = useState(0);
  const [counting, setCounting] = useState<number | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const song = useAudioPlayer(sound ? { uri: sound.audioUrl } : null);
  const songStatus = useAudioPlayerStatus(song);

  const totalMs = clips.reduce((sum, c) => sum + lengthOf(c), 0);
  const anyUploading = clips.some((c) => c.uploading);
  const canContinue = clips.length > 0 && totalMs >= MIN_TOTAL_CLIPS_MS && !anyUploading;
  // Takes recorded to the sound only line up in the order they were filmed.
  const timedToSound = clips.some((c) => c.withSound);
  const soundLeftMs = sound && soundMs > 0 ? Math.max(0, soundMs - soundStartMs - totalMs) : Infinity;
  const maxTakeSeconds = Math.max(1, Math.floor(Math.min(MAX_CLIP_SECONDS * 1000, soundLeftMs) / 1000));

  const stopSong = () => { try { song.pause(); } catch { /* already released */ } };

  // Filming to a song needs the phone to play and record at once.
  const filmingToSound = !!sound && showCamera;
  useEffect(() => {
    if (!filmingToSound || Platform.OS === 'web') return;
    setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true }).catch(() => {});
    return () => { setAudioModeAsync({ allowsRecording: false }).catch(() => {}); };
  }, [filmingToSound]);

  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (countdownRef.current) clearInterval(countdownRef.current);
  }, []);

  const upload = async (clip: CapturedClip, kind: 'video' | 'image', makePreviews: () => Promise<Partial<CapturedClip>>) => {
    setClips((prev) => [...prev, clip]);
    try {
      const [previews, uploaded] = await Promise.all([makePreviews(), uploadMedia(clip.sourceUrl, kind)]);
      setClips((prev) => prev.map((c) => (c.id === clip.id ? { ...c, ...previews, sourceUrl: uploaded.url, uploading: false } : c)));
    } catch (e: any) {
      setClips((prev) => prev.filter((c) => c.id !== clip.id));
      notify('Upload failed', e?.message || 'Could not add that clip.');
    }
  };

  const blankClip = (uri: string, sourceType: 'RECORDED' | 'LIBRARY', durationMs: number): CapturedClip => ({
    id: newClipId(), sourceUrl: uri, sourceType, trimStartMs: 0, trimEndMs: null, speed: 1, durationMs,
    overlays: [], transitionOut: 'cut', thumbnails: [], thumbnailUri: null, uploading: true,
  });

  const addClip = (uri: string, sourceType: 'RECORDED' | 'LIBRARY', durationMs: number, withSound = false) =>
    upload({ ...blankClip(uri, sourceType, durationMs), withSound }, 'video', async () => {
      const [thumbnailUri, thumbnails] = await Promise.all([
        generateVideoThumbnail(uri).catch(() => null),
        generateFilmstrip(uri, FILMSTRIP_FRAME_COUNT, durationMs).catch(() => []),
      ]);
      return { thumbnailUri, thumbnails };
    });

  const pickFromGallery = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { notify('Permission needed', 'Allow photo library access to pick a video.'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], allowsEditing: false, quality: 1 });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    // Same ms-vs-seconds quirk VideoUploadScreen already works around:
    // native reports duration in ms, web reports it in seconds already.
    const durationMs = asset.duration ? (Platform.OS === 'web' ? asset.duration * 1000 : asset.duration) : 5000;
    addClip(asset.uri, 'LIBRARY', Math.round(durationMs));
  };

  const pickPhotos = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { notify('Permission needed', 'Allow photo library access to pick photos.'); return; }
    // Re-saving at 0.9 applies the camera's rotation, which the server cannot.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MAX_PHOTOS, orderedSelection: true, quality: 0.9,
    });
    if (result.canceled) return;
    for (const asset of result.assets.slice(0, MAX_PHOTOS)) {
      const clip: CapturedClip = {
        ...blankClip(asset.uri, 'LIBRARY', PHOTO_MAX_MS),
        mediaType: 'image', trimEndMs: PHOTO_MS, thumbnails: [asset.uri], thumbnailUri: asset.uri,
      };
      void upload(clip, 'image', async () => ({}));
    }
  };

  const record = async () => {
    if (!cameraRef.current) return;
    setIsRecording(true);
    setElapsedSec(0);
    timerRef.current = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    if (sound) {
      await song.seekTo((soundStartMs + totalMs) / 1000).catch(() => {});
      song.play();
    }
    // Timed here: `elapsedSec` still holds the value from before recording.
    const startedAt = Date.now();
    try {
      const result = await cameraRef.current.recordAsync({ maxDuration: maxTakeSeconds });
      if (result?.uri) {
        addClip(result.uri, 'RECORDED', Math.min(Date.now() - startedAt, maxTakeSeconds * 1000), !!sound);
      }
    } catch (e: any) {
      notify('Recording failed', e?.message || 'Please try again.');
    } finally {
      stopSong();
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      setIsRecording(false);
    }
  };

  const cancelCountdown = () => {
    if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
    setCounting(null);
  };

  const startRecording = () => {
    if (isRecording) return;
    if (soundLeftMs < 1000) { notify('End of the sound', 'Remove a take, or start the sound earlier.'); return; }
    if (countdown === 0) { void record(); return; }
    let left = countdown;
    setCounting(left);
    countdownRef.current = setInterval(() => {
      left -= 1;
      if (left > 0) { setCounting(left); return; }
      cancelCountdown();
      void record();
    }, 1000);
  };

  const stopRecording = () => cameraRef.current?.stopRecording();

  const openCamera = () => {
    if (!camPerm?.granted) requestCamPerm();
    if (!micPerm?.granted) requestMicPerm();
    stopSong();
    setShowCamera(true);
  };

  const closeCamera = () => {
    cancelCountdown();
    setShowCamera(false);
  };

  const removeClip = (id: string) => setClips((prev) => prev.filter((c) => c.id !== id));
  const moveClip = (id: string, dir: -1 | 1) => {
    setClips((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      const swapWith = idx + dir;
      if (idx < 0 || swapWith < 0 || swapWith >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
      return next;
    });
  };

  const previewSoundFrom = (ms: number) => {
    void song.seekTo(ms / 1000).then(() => song.play()).catch(() => {});
  };

  const goToEditor = () => {
    if (!canContinue) return;
    stopSong();
    const editPlanClips: EditPlanClip[] = clips.map((c) => ({
      id: c.id, sourceUrl: c.sourceUrl, sourceType: c.sourceType, mediaType: c.mediaType,
      trimStartMs: c.trimStartMs, trimEndMs: c.trimEndMs, speed: c.speed,
      durationMs: c.durationMs, overlays: c.overlays,
      transitionOut: c.transitionOut, thumbnails: c.thumbnails,
    }));
    // Takes filmed to the sound picked it up through the microphone too, so
    // their own audio starts off. Otherwise keep it, with the song under it.
    const originalVolume = clips.every((c) => c.withSound) ? 0 : 1;
    const musicVolume = originalVolume === 0 || clips.every((c) => c.mediaType === 'image') ? 1 : 0.5;
    navigation.navigate('VideoEditor', {
      clips: editPlanClips,
      templateId, sourcePerformanceId, compositionMode,
      ...(sound ? { sound, soundStartMs, originalVolume, musicVolume } : {}),
    });
  };

  const styles = useThemedStyles(({ COLORS, RADIUS, SPACING }) => ({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm, paddingBottom: SPACING.sm },
    backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surfaceElevated, borderWidth: 1, borderColor: COLORS.border, justifyContent: 'center', alignItems: 'center' },
    headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text },
    banner: { marginHorizontal: SPACING.lg, marginTop: 4, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
    bannerText: { color: COLORS.textMuted, fontSize: 12, flex: 1 },
    addRow: { flexDirection: 'row', gap: 10, marginHorizontal: SPACING.lg, marginTop: 14 },
    addBtn: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 16, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceElevated, borderWidth: 1, borderColor: COLORS.border },
    addBtnText: { color: COLORS.text, fontWeight: '700', fontSize: 13 },
    clipsHeader: { marginHorizontal: SPACING.lg, marginTop: 20, color: COLORS.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
    clipRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: SPACING.lg, marginTop: 10, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: 10 },
    clipThumb: { width: 46, height: 62, borderRadius: 8, backgroundColor: COLORS.surfaceElevated, justifyContent: 'center', alignItems: 'center' },
    clipIndex: { width: 22, height: 22, borderRadius: 11, backgroundColor: COLORS.primary, justifyContent: 'center', alignItems: 'center' },
    clipIndexText: { color: '#fff', fontSize: 11, fontWeight: '800' },
    clipDuration: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
    clipActions: { flexDirection: 'row', gap: 6 },
    iconBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: COLORS.surfaceElevated, borderWidth: 1, borderColor: COLORS.border, justifyContent: 'center', alignItems: 'center' },
    footer: { marginHorizontal: SPACING.lg, marginTop: 'auto', marginBottom: 20 },
    nextBtn: { backgroundColor: COLORS.primary, borderRadius: RADIUS.md, alignItems: 'center', padding: 15 },
    nextBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
    totalText: { textAlign: 'center', color: COLORS.textMuted, fontSize: 12, marginTop: 8 },
    cameraContainer: { flex: 1, backgroundColor: '#000' },
    recordFooter: { position: 'absolute', bottom: 40, left: 0, right: 0, alignItems: 'center' },
    recordBtnOuter: { width: 84, height: 84, borderRadius: 42, borderWidth: 4, borderColor: '#fff', justifyContent: 'center', alignItems: 'center' },
    recordBtnInner: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#EF4444' },
    recordBtnInnerActive: { width: 32, height: 32, borderRadius: 8, backgroundColor: '#EF4444' },
    timer: { position: 'absolute', top: 100, alignSelf: 'center', backgroundColor: 'rgba(239,68,68,0.85)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
    timerText: { color: '#fff', fontWeight: '700', fontSize: 13 },
    soundCard: { marginHorizontal: SPACING.lg, marginTop: 10, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: 12, gap: 8 },
    soundRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    soundPlay: { width: 38, height: 38, borderRadius: 19, backgroundColor: COLORS.primary, justifyContent: 'center', alignItems: 'center' },
    soundTitle: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
    soundSub: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
    soundHint: { color: COLORS.textMuted, fontSize: 12 },
    webNote: { marginHorizontal: SPACING.lg, marginTop: 8, color: COLORS.textMuted, fontSize: 12, textAlign: 'center' },
    soundPill: { position: 'absolute', top: 52, alignSelf: 'center', maxWidth: '55%', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
    soundPillText: { color: '#fff', fontSize: 12, fontWeight: '700', flexShrink: 1 },
    cameraRail: { position: 'absolute', right: 14, top: 110, gap: 18, alignItems: 'center' },
    railBtn: { alignItems: 'center', gap: 2 },
    railLabel: { color: '#fff', fontSize: 11, fontWeight: '700' },
    countdown: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
    countdownText: { color: '#fff', fontSize: 120, fontWeight: '800' },
    recordRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28 },
    takesText: { width: 70, textAlign: 'right', color: '#fff', fontSize: 12, fontWeight: '700' },
    doneSlot: { width: 70 },
    doneBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.primary, justifyContent: 'center', alignItems: 'center' },
    closeCameraBtn: { position: 'absolute', top: 50, left: 20, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  }));

  if (showCamera) {
    const busy = isRecording || counting !== null;
    return (
      <View style={styles.cameraContainer}>
        <CameraView ref={cameraRef} style={{ flex: 1 }} facing={facing} mode="video" />

        <TouchableOpacity style={styles.closeCameraBtn} onPress={closeCamera} disabled={isRecording} accessibilityLabel="Close camera">
          <Ionicons name="close" size={20} color="#fff" />
        </TouchableOpacity>
        {sound ? (
          <View style={styles.soundPill}>
            <Ionicons name="musical-notes" size={13} color="#fff" />
            <Text style={styles.soundPillText} numberOfLines={1}>{sound.title}</Text>
          </View>
        ) : null}

        <View style={styles.cameraRail}>
          <TouchableOpacity style={styles.railBtn} disabled={busy} onPress={() => setFacing((v) => (v === 'front' ? 'back' : 'front'))}>
            <Ionicons name="camera-reverse-outline" size={24} color="#fff" />
            <Text style={styles.railLabel}>Flip</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.railBtn} disabled={busy} onPress={() => setCountdown((v) => COUNTDOWNS[(COUNTDOWNS.indexOf(v) + 1) % COUNTDOWNS.length])}>
            <Ionicons name="timer-outline" size={24} color="#fff" />
            <Text style={styles.railLabel}>{countdown ? `${countdown}s` : 'Timer'}</Text>
          </TouchableOpacity>
        </View>

        {counting !== null ? (
          <TouchableOpacity style={styles.countdown} onPress={cancelCountdown} accessibilityLabel="Cancel countdown">
            <Text style={styles.countdownText}>{counting}</Text>
          </TouchableOpacity>
        ) : null}

        {isRecording ? (
          <View style={styles.timer}><Text style={styles.timerText}>{elapsedSec}s / {maxTakeSeconds}s</Text></View>
        ) : null}

        <View style={styles.recordFooter}>
          <View style={styles.recordRow}>
            <Text style={styles.takesText}>{clips.length ? `${clips.length} · ${formatTime(totalMs)}` : ''}</Text>
            <TouchableOpacity
              style={styles.recordBtnOuter}
              onPress={isRecording ? stopRecording : startRecording}
              disabled={counting !== null}
              accessibilityLabel={isRecording ? 'Stop recording' : 'Record'}
            >
              <View style={isRecording ? styles.recordBtnInnerActive : styles.recordBtnInner} />
            </TouchableOpacity>
            <View style={styles.doneSlot}>
              {clips.length > 0 && !busy ? (
                <TouchableOpacity style={styles.doneBtn} onPress={closeCamera} accessibilityLabel="Done recording">
                  <Ionicons name="checkmark" size={22} color="#fff" />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{compositionMode === 'DUET' ? 'Duet' : compositionMode === 'STITCH' ? 'Stitch' : 'New Video'}</Text>
        <View style={{ width: 40 }} />
      </View>

      {compositionMode ? (
        <View style={styles.banner}>
          <Ionicons name="git-branch-outline" size={16} color={COLORS.secondary} />
          <Text style={styles.bannerText}>
            {compositionMode === 'DUET' ? 'Your clip will play side-by-side with the original.' : 'Your clip will play right after the original.'}
          </Text>
        </View>
      ) : null}

      {sound ? (
        <View style={styles.soundCard}>
          <View style={styles.soundRow}>
            <TouchableOpacity
              style={styles.soundPlay}
              onPress={() => (songStatus.playing ? stopSong() : previewSoundFrom(soundStartMs))}
              accessibilityLabel={songStatus.playing ? 'Pause sound' : 'Play sound from the start point'}
            >
              <Ionicons name={songStatus.playing ? 'pause' : 'play'} size={18} color="#fff" />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={styles.soundTitle} numberOfLines={1}>{sound.title}</Text>
              <Text style={styles.soundSub} numberOfLines={1}>{sound.artistName} · starts at {formatTime(soundStartMs)}</Text>
            </View>
          </View>
          {soundMs <= 1000 ? null : timedToSound ? (
            <Text style={styles.soundHint}>Remove your takes to change where the sound starts.</Text>
          ) : (
            <SimpleSlider value={soundStartMs} min={0} max={soundMs - 1000} onChange={(v) => setSoundStartMs(Math.round(v))} onChangeEnd={previewSoundFrom} />
          )}
        </View>
      ) : null}

      <View style={styles.addRow}>
        {Platform.OS !== 'web' ? (
          <TouchableOpacity style={styles.addBtn} onPress={openCamera}>
            <Ionicons name="camera-outline" size={26} color={COLORS.primary} />
            <Text style={styles.addBtnText}>Record</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={styles.addBtn} onPress={pickFromGallery}>
          <Ionicons name="film-outline" size={26} color={COLORS.primary} />
          <Text style={styles.addBtnText}>Videos</Text>
        </TouchableOpacity>
        {!compositionMode ? (
          <TouchableOpacity style={styles.addBtn} onPress={pickPhotos}>
            <Ionicons name="images-outline" size={26} color={COLORS.primary} />
            <Text style={styles.addBtnText}>Photos</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {Platform.OS === 'web' ? (
        <Text style={styles.webNote}>Recording needs the phone app. Videos and photos work here.</Text>
      ) : null}

      <Text style={styles.clipsHeader}>CLIPS ({clips.length})</Text>
      <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
        {clips.map((c, i) => (
          <View key={c.id} style={styles.clipRow}>
            <View style={styles.clipIndex}><Text style={styles.clipIndexText}>{i + 1}</Text></View>
            <View style={styles.clipThumb}>
              {c.thumbnailUri ? (
                <Image source={{ uri: c.thumbnailUri }} style={{ width: 46, height: 62, borderRadius: 8 }} />
              ) : (
                <Ionicons name="videocam" size={18} color={COLORS.textMuted} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.clipDuration}>{c.mediaType === 'image' ? 'Photo · ' : ''}{(lengthOf(c) / 1000).toFixed(1)}s</Text>
              {c.uploading ? <ActivityIndicator size="small" color={COLORS.textMuted} /> : null}
            </View>
            <View style={styles.clipActions}>
              {!timedToSound ? (
                <>
                  <TouchableOpacity style={styles.iconBtn} onPress={() => moveClip(c.id, -1)} disabled={i === 0}>
                    <Ionicons name="chevron-up" size={16} color={i === 0 ? COLORS.border : COLORS.text} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.iconBtn} onPress={() => moveClip(c.id, 1)} disabled={i === clips.length - 1}>
                    <Ionicons name="chevron-down" size={16} color={i === clips.length - 1 ? COLORS.border : COLORS.text} />
                  </TouchableOpacity>
                </>
              ) : null}
              {!timedToSound || i === clips.length - 1 ? (
                <TouchableOpacity style={styles.iconBtn} onPress={() => removeClip(c.id)} accessibilityLabel="Remove clip">
                  <Ionicons name="trash-outline" size={15} color={COLORS.error} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity style={[styles.nextBtn, { opacity: canContinue ? 1 : 0.4 }]} onPress={goToEditor} disabled={!canContinue}>
          <Text style={styles.nextBtnText}>{anyUploading ? 'Uploading…' : 'Next: Edit'}</Text>
        </TouchableOpacity>
        {clips.length > 0 ? <Text style={styles.totalText}>Total: {(totalMs / 1000).toFixed(1)}s</Text> : null}
      </View>
    </SafeAreaView>
  );
}
