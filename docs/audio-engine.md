# Audio & Analysis Engine

## Signal Graph

Visualizer Studio enforces a single shared `AudioContext` instance created lazily on first user gesture (respecting browser autoplay restrictions) and a single `MediaElementAudioSourceNode` per `HTMLAudioElement` tracked via `WeakMap`.

```
HTMLAudioElement
  -> MediaElementAudioSourceNode
       -> Master GainNode -> AudioContext.destination (speakers)
       -> Main AnalyserNode (configurable FFT: 256..32768)
       -> ChannelSplitterNode(2)
            -> Left AnalyserNode  (stereo waveform / balance)
            -> Right AnalyserNode (stereo waveform / balance)
       -> Optional MediaStreamAudioDestinationNode (MediaRecorder fallback)
```

## Frequency Bands (Nyquist-Aware)

| Band | Range (Hz) |
|---|---|
| Sub-bass | 20 – 60 |
| Bass | 60 – 250 |
| Low mids | 250 – 500 |
| Midrange | 500 – 2000 |
| Upper mids | 2000 – 4000 |
| Presence | 4000 – 6000 |
| Treble | 6000 – 20000 |

Every band is clamped to the actual Nyquist frequency (`sampleRate / 2`). When an audio source's sample rate is lower (e.g., 22050 Hz -> 11025 Hz Nyquist), high-frequency bins are cleanly clamped instead of reading out-of-bounds or wrapping.

## Computed Metrics

- **FFT Spectrum (`bins`)**: Log-frequency remapped normalized array (`0..1`) derived from real Web Audio `AnalyserNode` (live) or radix-2 Cooley-Tukey FFT with Hann window (offline export).
- **Waveform (`waveform`, `waveformLeft`, `waveformRight`)**: Time-domain PCM samples (`-1..1`).
- **Amplitude**: RMS, peak, peak-hold with decay, dynamic range estimate, stereo balance (`-1` left .. `+1` right).
- **Spectral features**: Spectral centroid (normalized brightness), positive spectral flux (frame-to-frame onset indicator).
- **Onset / Estimated Beat & BPM**: Adaptive energy-history flux detector on low/sub-bass + transient energy with refractory cooldown and autocorrelation/interval median BPM estimate. UI always labels beat and BPM outputs as **estimated**.
- **Envelope shaping**: Overall/bass/mid/treble sensitivity, attack/release smoothing, noise floor threshold, min/max clamp, dynamic normalization, and response curve (`linear`, `sqrt`, `exponential`, `s-curve`).

## Offline Deterministic Analysis

Offline video export **never** depends on real-time `AnalyserNode` readings. Instead:

1. Decoded PCM channel buffers are trimmed to `[trimStart, trimEnd]` with configured fade-in/fade-out envelopes applied.
2. `OfflineAudioAnalyzer` steps across exact frame timestamps (`frameIndex / fps`) using the pure TypeScript FFT engine (`src/engines/analysis/fft.ts`) inside a Web Worker when available.
3. Identical band energies, attack/release curves, peak holds, and estimated beat flags are computed deterministically at any export FPS (24/25/30/50/60), independent of rendering speed.

## Demo Audio

When no user audio is uploaded, Visualizer Studio generates an original, copyright-free 24-second stereo musical loop (kick pulse, bassline, pad harmony, arpeggio, shimmer percussion) directly in the browser using `OfflineAudioContext` and encodes it as WAV. Gallery tiles without an active track use a clearly labeled **Demo Signal**.

## Audio Format Support

Supported formats depend on browser decoding (`HTMLAudioElement.canPlayType` and `AudioContext.decodeAudioData`): MP3, WAV, AAC, M4A, OGG, FLAC, Opus, WebM Audio, and AIFF where supported. Unsupported or corrupted files report clear actionable errors.

## Splitting a Song into Parts (Karaoke Maker, Stem Mixer)

Everything runs on the device in `src/workers/stems.worker.ts`. Only the model files are downloaded, once.

| Quality | Model | Download | Parts | Speed |
|---|---|---|---|---|
| Fast (default) | Spleeter 4 stems (Deezer, MIT) | 79 MB | vocals, drums, bass, other | About a minute for a 4.5 minute song on three processor threads |
| Best | htdemucs_6s (Demucs v4, Meta AI) | 143 MB | also guitar and keys | About 8 seconds for every 6 seconds of song on three processor threads |

- `stemRunner.ts` watches every attempt. If nothing happens for 75 seconds (45 on the graphics chip), or the best quality would take more than 15 minutes, the attempt is stopped and the next way starts: graphics chip, processor, then the fast model. A way that failed is remembered for a month (`stemDevice.ts`).
- `lightSeparation.ts` does the transform, the masks and the overlap around the fast model. "Other" is what the first three parts leave over, so the parts always add up to the song.
- `modelStore.ts` downloads the models. It continues after a broken connection and never stores an incomplete file.
- The AI runtime (`onnxruntime-web`) is served with the app. Without cross-origin isolation it runs on one thread, and the fast model then works up to 11 kHz instead of 16 kHz.
