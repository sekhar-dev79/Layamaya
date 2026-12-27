/**
 * Pure TypeScript radix-2 Cooley-Tukey FFT with cached Hann window
 * and precomputed bit-reversal / twiddle tables (zero per-frame allocations).
 */
export class Radix2FFT {
  readonly size: number;
  private readonly half: number;
  private readonly window: Float32Array;
  private readonly real: Float32Array;
  private readonly imag: Float32Array;
  private readonly bitRev: Uint32Array;
  private readonly cosTable: Float32Array;
  private readonly sinTable: Float32Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) {
      throw new Error(`FFT size must be a power of 2, received ${size}`);
    }
    this.size = size;
    this.half = size >>> 1;
    this.window = new Float32Array(size);
    this.real = new Float32Array(size);
    this.imag = new Float32Array(size);
    this.bitRev = new Uint32Array(size);
    this.cosTable = new Float32Array(this.half);
    this.sinTable = new Float32Array(this.half);

    const bits = Math.round(Math.log2(size));
    for (let i = 0; i < size; i++) {
      // Hann window
      this.window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
      // Bit reversal index
      let rev = 0;
      let x = i;
      for (let b = 0; b < bits; b++) {
        rev = (rev << 1) | (x & 1);
        x >>>= 1;
      }
      this.bitRev[i] = rev;
    }

    for (let i = 0; i < this.half; i++) {
      const angle = (-2 * Math.PI * i) / size;
      this.cosTable[i] = Math.cos(angle);
      this.sinTable[i] = Math.sin(angle);
    }
  }

  /**
   * Computes normalized linear magnitude spectrum (0..size/2) into `outMagnitudes`.
   * Applies Hann windowing and scales to dBFS-mapped 0..1 matching Web Audio AnalyserNode range (-100..-20 dB).
   */
  computeSpectrum(
    pcm: Float32Array,
    offset: number,
    outMagnitudes: Float32Array,
    minDb = -96,
    maxDb = -16,
  ): void {
    const n = this.size;
    const real = this.real;
    const imag = this.imag;
    const win = this.window;
    const rev = this.bitRev;
    const len = pcm.length;

    for (let i = 0; i < n; i++) {
      const idx = offset + i;
      const sample = idx >= 0 && idx < len ? pcm[idx] : 0;
      const rIdx = rev[i];
      real[rIdx] = sample * win[i];
      imag[rIdx] = 0;
    }

    // Iterative Cooley-Tukey butterflies
    for (let blockSize = 2; blockSize <= n; blockSize <<= 1) {
      const halfBlock = blockSize >>> 1;
      const step = n / blockSize;
      for (let start = 0; start < n; start += blockSize) {
        let twiddle = 0;
        for (let k = 0; k < halfBlock; k++) {
          const evenIdx = start + k;
          const oddIdx = evenIdx + halfBlock;
          const cos = this.cosTable[twiddle];
          const sin = this.sinTable[twiddle];

          const tr = cos * real[oddIdx] - sin * imag[oddIdx];
          const ti = sin * real[oddIdx] + cos * imag[oddIdx];

          const er = real[evenIdx];
          const ei = imag[evenIdx];
          real[evenIdx] = er + tr;
          imag[evenIdx] = ei + ti;
          real[oddIdx] = er - tr;
          imag[oddIdx] = ei - ti;

          twiddle += step;
        }
      }
    }

    const dbRange = maxDb - minDb;
    const normFactor = 2 / (n * 0.5); // compensate Hann coherent gain (0.5)
    const outLen = Math.min(this.half, outMagnitudes.length);

    for (let i = 0; i < outLen; i++) {
      const mag = Math.hypot(real[i], imag[i]) * normFactor;
      const db = mag > 1e-7 ? 20 * Math.log10(mag) : minDb;
      const norm = (db - minDb) / dbRange;
      outMagnitudes[i] = norm < 0 ? 0 : norm > 1 ? 1 : norm;
    }
  }
}
