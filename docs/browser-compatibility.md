# Browser Compatibility Matrix

Feature availability is detected dynamically at runtime by `src/services/capabilities/browserCapabilities.ts`. Visualizer Studio never assumes every browser supports every API.

| Capability | Chrome / Edge (Desktop) | Firefox (Desktop) | Safari (macOS 16.4+ / iOS) | Android Chrome |
|---|---|---|---|---|
| Web Audio API & AnalyserNode | Full | Full | Full (gesture required) | Full (gesture required) |
| Canvas 2D | Full | Full | Full | Full |
| WebGL / WebGL2 (Three.js 3D) | Full | Full | Full | Full (reduced tier advised) |
| WebCodecs VideoEncoder | Full (H.264/VP9/VP8/AV1*) | Partial (VP8/VP9/H.264*) | Safari 16.4+ (H.264/VP8*) | Supported on modern devices |
| WebCodecs AudioEncoder | AAC (Win/macOS) + Opus | Opus (AAC varies) | AAC / Opus (varies) | Opus / AAC (varies) |
| MediaRecorder fallback | WebM VP9/VP8; MP4 varies | WebM VP8/VP9 | MP4 H.264/AAC | WebM VP8/VP9; MP4 varies |
| `canvas.captureStream` | Full | Full | Partial / version-dependent | Full |
| OffscreenCanvas | Full | Full | Safari 16.4+ | Full |
| Web Workers | Full | Full | Full | Full |
| IndexedDB (Dexie.js) | Full | Full | Full (storage quota prompt) | Full |
| File System Access API (streaming write) | Full | Unsupported (falls back to RAM buffer) | Unsupported (falls back to RAM buffer) | Unsupported |
| Web Share API (files) | Windows/Edge partial | Unsupported | Supported (iOS/macOS) | Full |
| EyeDropper API | Full | Unsupported (native picker fallback) | Unsupported | Partial |
| `SharedArrayBuffer` (FFmpeg MT) | Requires COOP/COEP | Requires COOP/COEP | Requires COOP/COEP | Requires COOP/COEP |

`*` Hardware/OS dependent; probed live using `VideoEncoder.isConfigSupported` / `AudioEncoder.isConfigSupported`.

## Cross-Origin Isolation Headers (COOP / COEP)

`vercel.json` is configured with standard security headers. For optional multi-threaded FFmpeg.wasm (`SharedArrayBuffer`), enable:

```json
{ "key": "Cross-Origin-Opener-Policy", "value": "same-origin" },
{ "key": "Cross-Origin-Embedder-Policy", "value": "credentialless" }
```

`credentialless` preserves compatibility with normal external assets while enabling cross-origin isolation on Chromium browsers. When `crossOriginIsolated` is `false`, the app automatically falls back to single-threaded FFmpeg.wasm or native WebCodecs/MediaRecorder export.

## Known Limitations

- Social media websites do not allow ordinary web apps to publish directly to Reels/Stories/WhatsApp Status; Visualizer Studio uses the Web Share API (`navigator.canShare({ files })`) where supported and otherwise provides download + caption copy + platform instructions.
- Exact beat/BPM detection on complex polyrhythmic, rubato, or ambient tracks is mathematically ambiguous; beat/BPM values are always labeled as **estimated**.
- In-browser 4K 60 FPS encoding depends heavily on hardware encoder availability and available RAM. Software encoders and mobile devices may run slowly or hit GPU/encoder limits.
- FFmpeg.wasm cannot reliably transcode long 4K videos on low-RAM devices.
- Clearing browser site data deletes IndexedDB tracks/projects; Settings has a full backup (`.layamaya`, an uncompressed ZIP with all projects, songs, pictures, presets and settings).
