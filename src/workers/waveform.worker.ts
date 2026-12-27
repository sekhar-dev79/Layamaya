import { extractWaveformPeaks } from '@/engines/analysis/offlineAnalyzer';

interface WaveformWorkerRequest {
  id: string;
  left: Float32Array;
  right: Float32Array | null;
  bucketCount: number;
}

self.onmessage = (event: MessageEvent<WaveformWorkerRequest>) => {
  const { id, left, right, bucketCount } = event.data;
  try {
    const peaks = extractWaveformPeaks(left, right, bucketCount);
    self.postMessage({ id, ok: true, peaks });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : 'Waveform extraction failed' });
  }
};
