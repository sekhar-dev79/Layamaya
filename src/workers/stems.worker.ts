import cpuRuntime from 'ort-dist/ort.wasm.min.mjs?url';
import cpuModule from 'ort-dist/ort-wasm-simd-threaded.mjs?url';
import cpuWasm from 'ort-dist/ort-wasm-simd-threaded.wasm?url';
import gpuRuntime from 'ort-dist/ort.webgpu.min.mjs?url';
import gpuModule from 'ort-dist/ort-wasm-simd-threaded.jsep.mjs?url';
import gpuWasm from 'ort-dist/ort-wasm-simd-threaded.jsep.wasm?url';
import { LIGHT_FRAMES, LIGHT_STEMS, separateLight, type LightStem } from '@/engines/audio/lightSeparation';
import type { StemPcm } from '@/engines/audio/stemMixerCore';
import type { StemJob, StemMessage } from '@/engines/audio/stemRunner';
import { MODEL_SEGMENT, separateSong } from '@/engines/audio/stemSeparation';
import { DownloadError, forgetModelFile, getModelFile, type ModelFile } from '@/services/storage/modelStore';

/**
 * Splits a song on this device. Only the model files are downloaded; the song never leaves
 * the browser. One worker makes one attempt: stemRunner.ts watches it and decides what is next.
 */

// htdemucs_6s, Demucs v4 by Meta AI
const BEST_MODEL: ModelFile = {
  url: 'https://huggingface.co/AnjaneyaTurai/stemdeck-models/resolve/a98002078fcce99adeee13d6764867626cc68c25/htdemucs_6s_web_fp16.onnx',
  bytes: 142_808_783,
};

// Spleeter 4 stems by Deezer (MIT), exported by Best-Practice (Apache 2.0)
const LIGHT_BASE = 'https://huggingface.co/Best-Practice/spleeter-4stems-onnx/resolve/486643021f18a4d057d282fff1d11b89a30e9887/';
const LIGHT_MODELS: Record<LightStem, ModelFile> = {
  vocals: { url: `${LIGHT_BASE}vocals.wide.fp16.onnx`, bytes: 19_681_064 },
  drums: { url: `${LIGHT_BASE}drums.wide.fp16.onnx`, bytes: 19_681_063 },
  bass: { url: `${LIGHT_BASE}bass.wide.fp16.onnx`, bytes: 19_681_062 },
  other: { url: `${LIGHT_BASE}other.wide.fp16.onnx`, bytes: 19_681_063 },
};

interface OrtTensor {
  data: Float32Array;
  dispose?: () => void;
}
interface OrtSession {
  inputNames: string[];
  outputNames: string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
}
interface Ort {
  env: { wasm: { wasmPaths: { mjs: string; wasm: string }; numThreads: number }; logLevel: string };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => OrtTensor;
  InferenceSession: { create(model: ArrayBuffer, options: unknown): Promise<OrtSession> };
}

const post = (message: StemMessage) => self.postMessage(message);
const threads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;
const allocate = (n: number) => (self.crossOriginIsolated ? new Int16Array(new SharedArrayBuffer(n * 2)) : new Int16Array(n));
const onStep = (done: number, total: number) => post({ type: 'progress', phase: 'splitting', done, total });
const absolute = (url: string) => new URL(url, self.location.href).href;

async function loadRuntime(gpu: boolean): Promise<Ort> {
  const ort = (await import(/* @vite-ignore */ absolute(gpu ? gpuRuntime : cpuRuntime))) as Ort;
  ort.env.logLevel = 'error';
  ort.env.wasm.wasmPaths = gpu
    ? { mjs: absolute(gpuModule), wasm: absolute(gpuWasm) }
    : { mjs: absolute(cpuModule), wasm: absolute(cpuWasm) };
  ort.env.wasm.numThreads = threads;
  return ort;
}

async function openModel(ort: Ort, file: ModelFile, data: ArrayBuffer, backend: 'webgpu' | 'wasm'): Promise<OrtSession> {
  try {
    return await ort.InferenceSession.create(data, { executionProviders: [backend], graphOptimizationLevel: 'all' });
  } catch (err) {
    // The stored file may be damaged, so the next try downloads a fresh one
    if (backend === 'wasm') await forgetModelFile(file);
    throw err;
  }
}

async function runModel(ort: Ort, session: OrtSession, input: Float32Array, dims: number[]): Promise<Float32Array> {
  const result = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, dims) });
  const out = result[session.outputNames[0]];
  const data = out.data;
  out.dispose?.();
  return data;
}

async function splitBest({ left, right, keep }: StemJob, gpu: boolean): Promise<StemPcm[]> {
  const data = await getModelFile(BEST_MODEL, (done) => post({ type: 'progress', phase: 'downloading', done, total: BEST_MODEL.bytes }));
  post({ type: 'progress', phase: 'preparing', done: 0, total: 1 });
  const ort = await loadRuntime(gpu);
  const session = await openModel(ort, BEST_MODEL, data, gpu ? 'webgpu' : 'wasm');
  return separateSong(
    left,
    right,
    async (input) => {
      const out = await runModel(ort, session, input, [1, 2, MODEL_SEGMENT]);
      let check = 0;
      for (let i = 0; i < out.length; i += 101) check += out[i];
      if (!Number.isFinite(check)) throw new Error('The model gave an unusable result on this device.');
      return out;
    },
    onStep,
    allocate,
    MODEL_SEGMENT,
    keep,
  );
}

async function splitLight({ left, right }: StemJob): Promise<StemPcm[]> {
  const total = LIGHT_STEMS.reduce((sum, s) => sum + LIGHT_MODELS[s].bytes, 0);
  const loaded = new Map<LightStem, number>();
  const files = await Promise.all(
    LIGHT_STEMS.map((stem) =>
      getModelFile(LIGHT_MODELS[stem], (bytes) => {
        loaded.set(stem, bytes);
        post({ type: 'progress', phase: 'downloading', done: [...loaded.values()].reduce((a, b) => a + b, 0), total });
      }),
    ),
  );
  post({ type: 'progress', phase: 'preparing', done: 0, total: 1 });
  const ort = await loadRuntime(false);
  const sessions = new Map<LightStem, OrtSession>();
  for (const [i, stem] of LIGHT_STEMS.entries()) sessions.set(stem, await openModel(ort, LIGHT_MODELS[stem], files[i], 'wasm'));
  // Up to 16 kHz normally. One slow thread does up to 11 kHz, which takes a third less time
  const bins = threads > 1 ? 1536 : 1024;
  return separateLight(
    left,
    right,
    bins,
    (stem, loudness) => runModel(ort, sessions.get(stem) as OrtSession, loudness, [2, 1, LIGHT_FRAMES, bins]),
    onStep,
    allocate,
  );
}

self.onmessage = async (event: MessageEvent<StemJob>) => {
  const { engine } = event.data;
  try {
    const stems = engine === 'light' ? await splitLight(event.data) : await splitBest(event.data, engine === 'gpu');
    post({ type: 'done', stems });
  } catch (err) {
    post({
      type: 'error',
      message: err instanceof Error ? err.message : 'Separation failed.',
      download: err instanceof DownloadError,
    });
  }
};
