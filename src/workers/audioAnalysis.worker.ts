import type { AudioReactivityConfig } from '@/types';
import { analyzeAudioOffline } from '@/engines/analysis/offlineAnalyzer';

interface AnalysisWorkerRequest {
  id: string;
  leftChannel: Float32Array;
  rightChannel: Float32Array;
  sampleRate: number;
  fftSize: number;
  fps: number;
  trimStart: number;
  trimEnd: number;
  reactivity: AudioReactivityConfig;
}

self.onmessage = (event: MessageEvent<AnalysisWorkerRequest>) => {
  const req = event.data;
  try {
    const frames = analyzeAudioOffline({
      ...req,
      onProgress: (fraction) => {
        self.postMessage({ id: req.id, type: 'progress', fraction });
      },
    });
    self.postMessage({ id: req.id, type: 'done', frames });
  } catch (err) {
    self.postMessage({
      id: req.id,
      type: 'error',
      error: err instanceof Error ? err.message : 'Offline analysis failed',
    });
  }
};
