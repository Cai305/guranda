import { useEffect, useRef } from 'react';
import { useEventListener } from 'expo';
import type { AudioPlayer } from 'expo-audio';
import type { VideoPlayer } from 'expo-video';

/**
 * How a performance is heard. Song Sync and Add Song After play the video muted
 * beside the song. Karaoke plays the singer's voice with the song under it:
 * with headphones the recording holds the voice alone. An edited video already
 * has everything in its own sound.
 */
export function performanceSound(mode: string | undefined) {
  return {
    ownSound: mode === 'KARAOKE' || mode === 'EDITED',
    playsSong: mode !== 'EDITED',
    songVolume: mode === 'KARAOKE' ? 0.6 : 1,
  };
}

/** The video loops, and the song is longer, so bring the song back with it. */
export function useSongFollowsVideo(video: VideoPlayer, song: AudioPlayer, offsetMs: number, enabled: boolean) {
  const last = useRef(0);
  useEffect(() => { video.timeUpdateEventInterval = 0.25; }, [video]);
  useEventListener(video, 'timeUpdate', ({ currentTime }) => {
    if (enabled && currentTime < last.current - 0.5) void song.seekTo(offsetMs / 1000 + currentTime);
    last.current = currentTime;
  });
}
