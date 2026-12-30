import { playbackEngine } from '@/engines/playback/playbackEngine';

let current: HTMLMediaElement | null = null;

/** The player of the opened song, so reports can follow along with it */
export const sourceMedia: { current: HTMLVideoElement | HTMLAudioElement | null } = { current: null };

/** Only one thing plays at a time: the original, the result, a lane, or the main player. */
export function claimPlayback(el: HTMLMediaElement): void {
  if (current && current !== el) current.pause();
  current = el;
  playbackEngine.pause();
}

export function releasePlayback(el: HTMLMediaElement): void {
  el.pause();
  if (current === el) current = null;
}

/** Silences everything before the app itself starts making or recording sound. */
export function stopPlayback(): void {
  current?.pause();
  current = null;
  playbackEngine.pause();
}
