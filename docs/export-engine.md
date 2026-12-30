# Video Export Engine

Visualizer Studio never fakes exports or renames file extensions. All exports produce real, playable output files verified before reporting success.

## Export Modes

### Mode A: Offline Frame-by-Frame Rendering (Preferred — WebCodecs)
- Available when `VideoEncoder` and `VideoFrame` exist and codec probing (`VideoEncoder.isConfigSupported`) succeeds.
- Uses **`mp4-muxer`** for MP4 containers (H.264 / AV1 + AAC / Opus fallback where supported) and **`webm-muxer`** for WebM containers (VP9 / VP8 / AV1 + Opus).
- Decodes audio offline via `AudioContext.decodeAudioData`, trims `[trimStart, trimEnd]`, applies fade-in/fade-out, resamples to target sample rate (`44100` / `48000` Hz) and channel count (`1` / `2`) via `OfflineAudioContext`.
- Precomputes deterministic time-indexed `AudioAnalysisFrame`s across all output frames (`Math.ceil(duration * fps)`).
- Renders each frame at exact export dimensions (independent of preview canvas resolution) — 480p through 4K (`3840x2160` / `2160x3840` / `2160x2160` / `2160x2700`).
- Forces even dimensions automatically when required by H.264 / VP9 / AV1 chroma subsampling (YUV420).
- Applies encoder backpressure (`encodeQueueSize` wait), releases every `VideoFrame` and `AudioData` immediately via `.close()`, and streams directly to disk via File System Access API (`FileSystemWritableFileStreamTarget`) when supported to keep RAM usage bounded.

### Mode B: Real-Time Recording Fallback (MediaRecorder)
- Available when `canvas.captureStream` and `MediaRecorder` are supported.
- Combines canvas video stream with `MediaStreamAudioDestinationNode` audio stream from an isolated playback element bound to the trimmed audio range.
- Probes exact supported MIME types using `MediaRecorder.isTypeSupported`.
- The export dialog says that the video is recorded while it plays, and offers WebM where that is faster.

### Mode C: Optional Format Conversion (Lazy-Loaded FFmpeg.wasm)
- Loaded dynamically on demand only when the user explicitly selects MOV conversion, animated GIF (explicitly labeled **silent — no audio**), or MP4 conversion on browsers lacking native H.264/AAC WebCodecs support.
- Automatically checks `crossOriginIsolated` to pick multi-threaded vs single-threaded execution.
- Displays realistic device memory/duration warnings (especially for 4K or long-duration videos).

### Mode D: Image Snapshot Export
- Exports the moment the song is paused at (without editor overlays) as PNG, JPEG, or WebP at the configured export resolution. The 2.5 seconds before it are analyzed and drawn first, so styles that move or settle look the way they do in the video.

## Audio/Video Sync Verification
- Offline mode computes every video timestamp strictly as `Math.round((frameIndex * 1_000_000) / fps)` microseconds and every audio chunk timestamp strictly from cumulative sample count (`Math.round((sampleOffset * 1_000_000) / sampleRate)`).
- Trim range `[trimStart, trimEnd]` drives both the PCM sample slice and the frame timeline origin `t = trimStart + frameIndex / fps`.
- After export completes, the resulting container is verified non-empty before displaying preview, download, rename, and Web Share API actions.

## Troubleshooting Export Failures
- **Codec unsupported**: Switch container/codec (e.g., WebM VP9 + Opus on Firefox/Linux or Chrome without proprietary AAC encoding).
- **4K memory/encoder error**: Some mobile/software encoders cap resolution at 1080p/1440p; the preflight checker probes `isConfigSupported` at the exact requested dimensions and warns before starting.
- **Tainted canvas error**: Use locally uploaded images/videos rather than external CORS-restricted URLs.
