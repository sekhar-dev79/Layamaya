import {
  MODEL_SEGMENT,
  separateSong,
  type SeparationQuality,
  type StemId,
} from '@/engines/audio/stemSeparation';

/**
 * Runs the htdemucs_6s network (Demucs v4 by Meta AI, MIT licence) on this device.
 * Only the model file is downloaded; the song itself never leaves the browser.
 */
const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const MODEL_CACHE = 'layamaya-models-v1';
const MODEL_URLS = [
  {
    url: 'https://huggingface.co/AnjaneyaTurai/stemdeck-models/resolve/a98002078fcce99adeee13d6764867626cc68c25/htdemucs_6s_web_fp16.onnx',
    bytes: 143_000_000,
  },
  {
    url: 'https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/185d017a45a0d48e8129ccc5bb511db59a40839c/htdemucs_6s.onnx',
    bytes: 285_000_000,
  },
];

interface OrtTensor {
  data: Float32Array;
  dispose?: () => void;
}
interface OrtSession {
  inputNames: string[];
  outputNames: string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
  release(): Promise<void>;
}
interface Ort {
  env: { wasm: { wasmPaths: string; numThreads: number }; logLevel: string };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => OrtTensor;
  InferenceSession: { create(model: ArrayBuffer, options: unknown): Promise<OrtSession> };
}

export interface SeparateRequest {
  left: Float32Array;
  right: Float32Array;
  quality: SeparationQuality;
  keep: StemId[];
}

const post = (message: unknown) => self.postMessage(message);

async function fetchModel(): Promise<ArrayBuffer> {
  const cache = await caches.open(MODEL_CACHE).catch(() => null);
  let lastError: unknown = null;
  for (const { url, bytes } of MODEL_URLS) {
    const cached = await cache?.match(url);
    if (cached) return cached.arrayBuffer();
    try {
      const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length')) || bytes;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        post({ type: 'progress', phase: 'downloading', done: loaded, total: Math.max(total, loaded) });
      }
      const blob = new Blob(chunks as BlobPart[]);
      await cache?.put(url, new Response(blob)).catch(() => undefined);
      return blob.arrayBuffer();
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(
    `The separation model could not be downloaded (${lastError instanceof Error ? lastError.message : 'network error'}). Check your connection and try again.`,
  );
}

async function hasWebGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  try {
    return Boolean(gpu && (await gpu.requestAdapter()));
  } catch {
    return false;
  }
}

self.onmessage = async (event: MessageEvent<SeparateRequest>) => {
  const { left, right, quality, keep } = event.data;
  try {
    const model = await fetchModel();
    post({ type: 'progress', phase: 'preparing', done: 0, total: 1 });
    const ortUrl = `${ORT_BASE}ort.webgpu.min.mjs`;
    const ort = (await import(/* @vite-ignore */ ortUrl)) as Ort;
    ort.env.logLevel = 'error';
    ort.env.wasm.wasmPaths = ORT_BASE;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;

    const open = async (backend: 'webgpu' | 'wasm') => {
      const session = await ort.InferenceSession.create(model, {
        executionProviders: [backend],
        graphOptimizationLevel: 'all',
      });
      post({ type: 'backend', backend });
      return session;
    };

    const split = async (session: OrtSession) =>
      separateSong(
        left,
        right,
        quality,
        async (input) => {
          const tensor = new ort.Tensor('float32', input, [1, 2, MODEL_SEGMENT]);
          const result = await session.run({ [session.inputNames[0]]: tensor });
          const out = result[session.outputNames[0]];
          const data = out.data;
          out.dispose?.();
          return data;
        },
        (done, total) => post({ type: 'progress', phase: 'splitting', done, total }),
        (n) => (self.crossOriginIsolated ? new Int16Array(new SharedArrayBuffer(n * 2)) : new Int16Array(n)),
        MODEL_SEGMENT,
        keep,
      );

    let stems;
    if (await hasWebGpu()) {
      try {
        const session = await open('webgpu');
        stems = await split(session);
        await session.release().catch(() => undefined);
      } catch (err) {
        console.warn('Graphics processor could not run the model, using the CPU instead.', err);
        post({ type: 'progress', phase: 'preparing', done: 0, total: 1 });
      }
    }
    if (!stems) {
      const session = await open('wasm');
      stems = await split(session);
      await session.release().catch(() => undefined);
    }
    post({ type: 'done', stems });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : 'Separation failed.' });
  }
};
