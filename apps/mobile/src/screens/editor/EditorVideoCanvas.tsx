import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useEventListener } from 'expo';
import { useAudioPlayer } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ColorMatrix as Matrix } from './filters';
import { Layer, LayerTransform } from './types';
import LayerView from './LayerView';
import FilteredFrame from './FilteredFrame';
import FilteredPhoto from './FilteredPhoto';

export type PreviewMusic = {
  url: string;
  /** Where in the song the finished video starts. */
  offsetMs: number;
  volume: number;
  durationMs: number;
};

type Props = {
  sourceUrl: string;
  /** The clip is a still picture. */
  photo?: boolean;
  /** 0–1, how loud the clip's own sound is. */
  originalVolume: number;
  width: number;
  height: number;
  filterMatrix: Matrix;
  /** A filter other than "original" is chosen. */
  filtered: boolean;
  /** 0.3–3 */
  speed: number;
  trimStartMs: number;
  trimEndMs: number;
  playing: boolean;
  overlays: Layer[];
  /** Overlays outside [startMs, endMs) on THIS clip's local (post-trim) timeline are hidden. */
  currentClipMs: number;
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  onChangeOverlayTransform: (id: string, t: LayerTransform) => void;
  onTimeUpdate: (clipLocalMs: number) => void;
  /** Where this clip begins in the finished video, so the song lines up. */
  clipStartMs: number;
  music: PreviewMusic | null;
};

// The video editor's preview. Playback is the platform's own video player, so
// it has sound, honours speed and works on phones and the web; the chosen song
// plays beside it from the same point the server will mix it in. A colour
// filter needs the frame's pixels, so it is drawn (FilteredFrame) while paused.
// Voice effects are applied by the server and only heard in the finished video.
export default function EditorVideoCanvas({
  sourceUrl, width, height, filterMatrix, filtered, speed, trimStartMs, trimEndMs, playing,
  overlays, currentClipMs, selectedOverlayId, onSelectOverlay, onChangeOverlayTransform, onTimeUpdate,
  clipStartMs, music, photo = false, originalVolume,
}: Props) {
  const startSec = trimStartMs / 1000;
  const endSec = trimEndMs / 1000;
  const [stillMs, setStillMs] = useState(trimStartMs);
  const lastSec = useRef(startSec);

  const player = useVideoPlayer(photo ? null : sourceUrl, (p) => {
    p.loop = true;
    p.preservesPitch = true;
    p.timeUpdateEventInterval = 0.1;
    p.playbackRate = speed;
    p.currentTime = startSec;
  });
  const song = useAudioPlayer(music ? { uri: music.url } : null);

  /** `intoClipSec` is how far into this clip, as it will play, the picture is. */
  const playSong = useCallback((intoClipSec: number) => {
    if (!music) return;
    let at = (music.offsetMs + clipStartMs) / 1000 + Math.max(0, intoClipSec);
    if (music.durationMs > 0) at %= music.durationMs / 1000;
    song.loop = true;
    song.volume = music.volume;
    void song.seekTo(at);
    song.play();
  }, [music, song, clipStartMs]);

  useEffect(() => { player.playbackRate = speed; }, [player, speed]);
  useEffect(() => { player.volume = originalVolume; }, [player, originalVolume]);

  // Show the new first frame after a trim or a clip change.
  useEffect(() => {
    player.currentTime = startSec;
    lastSec.current = startSec;
    setStillMs(trimStartMs);
  }, [player, startSec, trimStartMs, trimEndMs]);

  useEffect(() => {
    if (!playing || photo) return undefined;
    if (player.currentTime < startSec || player.currentTime >= endSec - 0.05) player.currentTime = startSec;
    lastSec.current = player.currentTime;
    player.play();
    playSong((player.currentTime - startSec) / speed);
    return () => {
      // The player may already be released when the screen is closing.
      try {
        player.pause();
        setStillMs(Math.round(player.currentTime * 1000));
        song.pause();
      } catch { /* nothing left to stop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, photo, player, song, speed, music?.url, music?.offsetMs]);

  // A photo has nothing to play, so a clock stands in for the video.
  useEffect(() => {
    if (!playing || !photo) return undefined;
    const length = endSec - startSec;
    let startedAt = Date.now();
    playSong(0);
    const timer = setInterval(() => {
      let at = (Date.now() - startedAt) / 1000;
      if (at >= length) {
        startedAt = Date.now();
        at = 0;
        playSong(0);
      }
      onTimeUpdate(Math.round(at * 1000));
    }, 100);
    return () => {
      clearInterval(timer);
      try { song.pause(); } catch { /* already released */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, photo, song, startSec, endSec, music?.url, music?.offsetMs]);

  useEffect(() => { if (music) song.volume = music.volume; }, [music, song]);

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (!playing || photo) return;
    // Loop inside the trimmed range; the song restarts with the clip.
    if (currentTime >= endSec - 0.05 || currentTime < startSec - 0.25 || currentTime < lastSec.current - 0.5) {
      player.currentTime = startSec;
      lastSec.current = startSec;
      player.play();
      playSong(0);
      onTimeUpdate(0);
      return;
    }
    lastSec.current = currentTime;
    onTimeUpdate(Math.max(0, Math.round((currentTime - startSec) * 1000)));
  });

  const visibleOverlays = overlays.filter(
    (l) => !l.hidden && currentClipMs >= (l as any).startMs && ((l as any).endMs == null || currentClipMs <= (l as any).endMs),
  );

  return (
    <View style={[styles.container, { width, height }]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {photo ? (
          filtered ? (
            <FilteredPhoto sourceUrl={sourceUrl} width={width} height={height} filterMatrix={filterMatrix} />
          ) : (
            <Image source={{ uri: sourceUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          )
        ) : (
          <>
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} surfaceType="textureView" />
            {!playing && filtered ? (
              <FilteredFrame sourceUrl={sourceUrl} timeMs={stillMs} width={width} height={height} filterMatrix={filterMatrix} />
            ) : null}
          </>
        )}
      </View>

      {visibleOverlays.map((layer) => (
        <LayerView
          key={layer.id}
          layer={layer}
          selected={layer.id === selectedOverlayId}
          canvasWidth={width}
          canvasHeight={height}
          onSelect={onSelectOverlay}
          onChange={onChangeOverlayTransform}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden', borderRadius: 16, backgroundColor: '#000' },
});
