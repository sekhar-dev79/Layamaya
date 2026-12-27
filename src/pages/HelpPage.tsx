import { ShieldCheck, AudioWaveform, Film, Keyboard, AlertCircle } from 'lucide-react';
import { APP_CONFIG } from '@/config/app';

export function HelpPage() {
  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-4xl space-y-6 p-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Help & Documentation</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Quick workflow guide, codec troubleshooting, keyboard shortcuts, and privacy details for {APP_CONFIG.name}.
          </p>
        </div>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <AudioWaveform className="h-4 w-4 text-[var(--accent)]" /> Getting Started
          </div>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>Open the <strong>Studio</strong> and upload an audio file from the left Audio tab (or press Play on the included synthetic demo loop).</li>
            <li>Browse <strong>70 distinct visualization styles</strong> across Bars, Radial, Waveform, Grid, Particles, 3D WebGL, and Special Players.</li>
            <li>Customize colors, gradients, themes, backgrounds, album artwork, multilingual text (English, Telugu, Hindi, Tamil, Kannada, Malayalam), and synced LRC/SRT lyrics.</li>
            <li>Drag elements directly on the canvas to position them, or fine-tune exact values and keyframes in the right Inspector.</li>
            <li>Trim your desired clip range on the bottom waveform timeline using the cyan handles or quick duration presets (10s–90s / Full).</li>
            <li>Click <strong>Export</strong> to render a real MP4/WebM video (up to 4K where your hardware encoder supports it), GIF (silent), or high-res PNG/JPEG/WebP snapshot.</li>
          </ol>
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Film className="h-4 w-4 text-[var(--accent)]" /> Export & Codec Troubleshooting
          </div>
          <ul className="list-disc space-y-1.5 pl-5">
            <li><strong>Offline WebCodecs vs Real-Time MediaRecorder:</strong> Chromium browsers (Chrome/Edge) support faster-than-real-time deterministic frame-by-frame WebCodecs export. On browsers lacking H.264/AAC encoding, select WebM (VP9 + Opus) or Real-Time Recording fallback.</li>
            <li><strong>4K Exports:</strong> Hardware encoder limits and device RAM vary. For long 4K renders, Chromium offers direct-to-disk streaming via the File System Access API.</li>
            <li><strong>GIF & MOV:</strong> Use lazy-loaded FFmpeg.wasm when requested. Note that GIF never contains audio and is best suited for short clips.</li>
            <li><strong>Beat & BPM:</strong> Values displayed as <code>~BPM</code> are real-time estimates derived from low-frequency onset intervals.</li>
          </ul>
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Keyboard className="h-4 w-4 text-[var(--accent)]" /> Keyboard Shortcuts
          </div>
          <p>
            Press <code>Space</code> to play/pause, <code>Ctrl/Cmd+S</code> to save, <code>Ctrl/Cmd+Z</code> / <code>Ctrl/Cmd+Shift+Z</code> to undo/redo,{' '}
            <code>Ctrl/Cmd+D</code> to duplicate the selected layer, <code>Ctrl/Cmd+E</code> to open Export, <code>F</code> for fullscreen preview, and Arrow keys to nudge layers or seek.
          </p>
        </section>

        <section className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-5 space-y-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
            <ShieldCheck className="h-4 w-4" /> Privacy & Media Rights
          </div>
          <p>
            {APP_CONFIG.name} processes audio tracks, images, videos, custom fonts, and rendered exports locally inside your browser. No files are uploaded to external servers.
          </p>
          <p className="flex items-start gap-1.5 text-amber-200/90">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>You are responsible for ensuring you hold appropriate rights and permissions for any music, lyrics, artwork, or video footage you import, export, or share publicly.</span>
          </p>
        </section>
      </div>
    </div>
  );
}
