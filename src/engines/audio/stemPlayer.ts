import { createStemMixerCore, type MixerState, type StemPcm } from '@/engines/audio/stemMixerCore';
import { playbackEngine } from '@/engines/playback/playbackEngine';

export interface StemTick {
  position: number;
  levels: number[];
  ended: boolean;
}

// The mixer runs on the audio thread. Its source is taken from the function itself so the
// live sound and exported files always come from exactly the same code.
const processorSource = () => `
const createCore = (${createStemMixerCore.toString()});
registerProcessor('layamaya-stem-mixer', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = createCore(sampleRate);
    this.playing = false;
    this.count = 0;
    this.port.onmessage = ({ data }) => {
      if (data.stems) this.core.setStems(data.stems);
      if (data.clicks) this.core.setClicks(data.clicks, data.accentEvery);
      if (data.state) this.core.set(data.state);
      if (data.seek !== undefined) { this.core.seek(data.seek); this.report(false); }
      if (data.playing !== undefined) this.playing = data.playing;
    };
  }
  report(ended) {
    this.port.postMessage({ position: this.core.position(), levels: this.core.levels(), ended });
  }
  process(_, outputs) {
    const out = outputs[0];
    if (!this.playing || !out[0]) return true;
    const more = this.core.process(out[0], out[1] || out[0]);
    if (!more) { this.playing = false; this.report(true); }
    else if (++this.count % 24 === 0) this.report(false);
    return true;
  }
});`;

class StemPlayer {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private listener: ((tick: StemTick) => void) | null = null;

  onTick(listener: (tick: StemTick) => void): void {
    this.listener = listener;
  }

  async load(stems: StemPcm[], sampleRate: number, clicks: number[], accentEvery: number): Promise<void> {
    await this.unload();
    const ctx = new AudioContext({ sampleRate, latencyHint: 'playback' });
    const url = URL.createObjectURL(new Blob([processorSource()], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const node = new AudioWorkletNode(ctx, 'layamaya-stem-mixer', { numberOfInputs: 0, outputChannelCount: [2] });
    node.port.onmessage = (event: MessageEvent<StemTick>) => this.listener?.(event.data);
    node.connect(ctx.destination);
    node.port.postMessage({ stems, clicks, accentEvery });
    this.ctx = ctx;
    this.node = node;
  }

  async play(): Promise<void> {
    if (playbackEngine.isPlayingNow()) await playbackEngine.togglePlay();
    await this.ctx?.resume();
    this.node?.port.postMessage({ playing: true });
  }

  pause(): void {
    this.node?.port.postMessage({ playing: false });
  }

  seek(seconds: number): void {
    this.node?.port.postMessage({ seek: seconds });
  }

  set(state: MixerState): void {
    this.node?.port.postMessage({ state });
  }

  async unload(): Promise<void> {
    this.node?.disconnect();
    this.node = null;
    const ctx = this.ctx;
    this.ctx = null;
    await ctx?.close().catch(() => undefined);
  }
}

export const stemPlayer = new StemPlayer();

/** Renders the current mix to audio, faster than real time. */
export async function renderStemMix(
  stems: StemPcm[],
  sampleRate: number,
  state: MixerState,
  onProgress: (fraction: number) => void,
): Promise<Float32Array[]> {
  const core = createStemMixerCore(sampleRate);
  core.setStems(stems);
  core.set({ ...state, clickLevel: 0, loop: null });
  // Let the faders settle before the first audible sample
  const settle = new Float32Array(4096);
  for (let i = 0; i < 8; i++) core.process(settle, new Float32Array(4096));
  core.seek(0);
  const total = Math.round((stems[0]?.left.length ?? 0) / (state.tempo ?? 1));
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const block = 8192;
  let lastYield = performance.now();
  for (let at = 0; at < total; at += block) {
    const end = Math.min(total, at + block);
    core.process(left.subarray(at, end), right.subarray(at, end));
    if (performance.now() - lastYield > 40) {
      onProgress(at / total);
      await new Promise((r) => setTimeout(r));
      lastYield = performance.now();
    }
  }
  return [left, right];
}
