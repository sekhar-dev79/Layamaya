import type { RepeatMode } from '@/types';
import { audioEngine } from '@/engines/audio/audioEngine';

export interface PlaybackSnapshot {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  preservesPitch: boolean;
  repeatMode: RepeatMode;
  shuffle: boolean;
  sleepRemainingSec: number;
  loopRange: { enabled: boolean; start: number; end: number };
  error: string | null;
}

type Listener = (snapshot: PlaybackSnapshot) => void;

class PlaybackEngine {
  private audio: HTMLAudioElement | null = null;
  private listeners = new Set<Listener>();
  private state: PlaybackSnapshot = {
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 0.8,
    muted: false,
    playbackRate: 1,
    preservesPitch: true,
    repeatMode: 'off',
    shuffle: false,
    sleepRemainingSec: 0,
    loopRange: { enabled: false, start: 0, end: 0 },
    error: null,
  };
  private sleepTimerId: number | null = null;
  private sleepEndsAt = 0;
  private onTrackEndedCallback: (() => void) | null = null;
  private currentSrc = '';

  private ensureElement(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.volume = this.state.volume;
    el.playbackRate = this.state.playbackRate;

    el.addEventListener('timeupdate', () => {
      const t = el.currentTime;
      const lr = this.state.loopRange;
      if (lr.enabled && lr.end > lr.start && t >= lr.end) {
        el.currentTime = lr.start;
        this.state.currentTime = lr.start;
        this.emit();
        return;
      }
      this.state.currentTime = t;
      this.emit();
    });

    el.addEventListener('loadedmetadata', () => {
      this.state.duration = Number.isFinite(el.duration) ? el.duration : 0;
      this.state.error = null;
      this.emit();
    });

    el.addEventListener('play', () => {
      this.state.isPlaying = true;
      this.state.error = null;
      this.emit();
    });

    el.addEventListener('pause', () => {
      this.state.isPlaying = false;
      this.emit();
    });

    el.addEventListener('ended', () => {
      const hasCustomRange =
        this.state.loopRange.enabled &&
        this.state.loopRange.end > this.state.loopRange.start &&
        (this.state.loopRange.start > 0.25 ||
          (this.state.duration > 1 && this.state.loopRange.end < this.state.duration - 0.5));

      if (this.state.repeatMode === 'track' || hasCustomRange) {
        const targetStart = hasCustomRange ? this.state.loopRange.start : 0;
        el.currentTime = targetStart;
        this.state.currentTime = targetStart;
        void el.play().catch(() => {
          this.state.isPlaying = false;
          this.emit();
        });
        return;
      }
      this.state.isPlaying = false;
      this.emit();
      this.onTrackEndedCallback?.();
    });

    el.addEventListener('error', () => {
      this.state.isPlaying = false;
      this.state.error = 'Audio playback error: unable to decode or load this media source.';
      this.emit();
    });

    this.audio = el;
    return el;
  }

  getElement(): HTMLAudioElement {
    return this.ensureElement();
  }

  setOnTrackEnded(cb: (() => void) | null): void {
    this.onTrackEndedCallback = cb;
  }

  loadSource(src: string, knownDuration = 0): void {
    const el = this.ensureElement();
    if (this.currentSrc === src && src !== '') return;
    this.currentSrc = src;
    el.pause();
    el.src = src;
    el.load();
    el.playbackRate = this.state.playbackRate;
    el.volume = this.state.muted ? 0 : this.state.volume;
    this.state.isPlaying = false;
    this.state.currentTime = 0;
    this.state.duration = knownDuration;
    this.state.error = null;
    audioEngine.resetAnalysis();
    this.emit();
  }

  async play(): Promise<void> {
    const el = this.ensureElement();
    if (!this.currentSrc) {
      this.state.error = 'No audio track loaded. Upload a track or use the demo track.';
      this.emit();
      return;
    }
    try {
      audioEngine.attachMediaElement(el);
      await audioEngine.resumeIfSuspended();
      if (this.state.loopRange.enabled && this.state.loopRange.end > this.state.loopRange.start) {
        if (el.currentTime < this.state.loopRange.start || el.currentTime >= this.state.loopRange.end) {
          el.currentTime = this.state.loopRange.start;
        }
      }
      await el.play();
    } catch (err) {
      this.state.error =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Playback was blocked by browser autoplay rules. Press Play again.'
          : err instanceof Error
            ? err.message
            : 'Unable to start audio playback.';
      this.state.isPlaying = false;
      this.emit();
    }
  }

  pause(): void {
    this.audio?.pause();
  }

  async togglePlay(): Promise<void> {
    if (this.state.isPlaying) this.pause();
    else await this.play();
  }

  stop(): void {
    const el = this.ensureElement();
    el.pause();
    el.currentTime = this.state.loopRange.enabled ? this.state.loopRange.start : 0;
    this.state.currentTime = el.currentTime;
    this.state.isPlaying = false;
    audioEngine.resetAnalysis();
    this.emit();
  }

  seek(timeSec: number): void {
    const el = this.ensureElement();
    const max = Math.max(0, this.state.duration || el.duration || 0);
    const target = Math.max(0, Math.min(max, timeSec));
    el.currentTime = target;
    this.state.currentTime = target;
    this.emit();
  }

  seekBy(deltaSec: number): void {
    this.seek(this.getExactTime() + deltaSec);
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.state.volume = clamped;
    if (clamped > 0 && this.state.muted) this.state.muted = false;
    const el = this.ensureElement();
    el.volume = this.state.muted ? 0 : clamped;
    this.emit();
  }

  toggleMute(): void {
    this.state.muted = !this.state.muted;
    const el = this.ensureElement();
    el.volume = this.state.muted ? 0 : this.state.volume;
    this.emit();
  }

  setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.25, Math.min(2, rate));
    this.state.playbackRate = clamped;
    const el = this.ensureElement();
    el.playbackRate = clamped;
    if ('preservesPitch' in el) el.preservesPitch = this.state.preservesPitch;
    this.emit();
  }

  setPreservesPitch(enabled: boolean): void {
    this.state.preservesPitch = enabled;
    const el = this.ensureElement();
    if ('preservesPitch' in el) el.preservesPitch = enabled;
    this.emit();
  }

  setSleepTimer(minutes: number): void {
    if (this.sleepTimerId !== null) {
      window.clearInterval(this.sleepTimerId);
      this.sleepTimerId = null;
    }
    if (minutes <= 0) {
      this.sleepEndsAt = 0;
      this.state.sleepRemainingSec = 0;
      this.emit();
      return;
    }
    this.sleepEndsAt = Date.now() + minutes * 60_000;
    this.state.sleepRemainingSec = minutes * 60;
    this.emit();
    this.sleepTimerId = window.setInterval(() => {
      const rem = Math.max(0, Math.round((this.sleepEndsAt - Date.now()) / 1000));
      this.state.sleepRemainingSec = rem;
      if (rem <= 0) {
        if (this.sleepTimerId !== null) {
          window.clearInterval(this.sleepTimerId);
          this.sleepTimerId = null;
        }
        this.sleepEndsAt = 0;
        this.pause();
      }
      this.emit();
    }, 1000);
  }

  setRepeatMode(mode: RepeatMode): void {
    this.state.repeatMode = mode;
    this.emit();
  }

  toggleShuffle(): void {
    this.state.shuffle = !this.state.shuffle;
    this.emit();
  }

  setLoopRange(enabled: boolean, start: number, end: number): void {
    this.state.loopRange = { enabled, start, end };
    this.emit();
  }

  /** Fast non-reactive clock read for 60 FPS canvas loops */
  getExactTime(): number {
    return this.audio?.currentTime ?? this.state.currentTime;
  }

  isPlayingNow(): boolean {
    return Boolean(this.audio && !this.audio.paused && !this.audio.ended);
  }

  getSnapshot(): PlaybackSnapshot {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.state = { ...this.state };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

export const playbackEngine = new PlaybackEngine();
