import { Link } from 'react-router-dom';
import {
  AudioWaveform,
  Sparkles,
  Film,
  ShieldCheck,
  Layers,
  ArrowRight,
  FolderOpen,
  LayoutTemplate,
  Wrench,
} from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import { ALL_VISUALIZERS } from '@/visualizers/registry';
import { VISUALIZATION_THEMES } from '@/themes/visualizationThemes';
import { BUILTIN_TEMPLATES } from '@/templates/builtinTemplates';
import { AUDIO_TOOL_LIST } from '@/config/audioTools';
import { useProjectStore } from '@/stores/useProjectStore';
import { LayamayaMark } from '@/components/common/LayamayaLogo';
import { Badge, Button } from '@/components/common/ui';
import { VisualizerMiniPreview } from '@/components/visualizer/VisualizerMiniPreview';

export function HomePage() {
  const palette = useProjectStore((s) => s.project.palette);
  const featured = [
    ALL_VISUALIZERS.find((v) => v.id === 'radial-circular-spectrum'),
    ALL_VISUALIZERS.find((v) => v.id === 'bars-neon'),
    ALL_VISUALIZERS.find((v) => v.id === 'wave-mountain-landscape'),
    ALL_VISUALIZERS.find((v) => v.id === 'particles-galaxy'),
  ].filter(Boolean) as typeof ALL_VISUALIZERS;

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-6xl space-y-12 px-6 py-12">
        {/* Hero */}
        <section className="grid items-center gap-8 lg:grid-cols-2">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1 text-xs text-[var(--text-secondary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              100% Local-First · Private · No Account Required
            </div>
            <div className="flex items-center gap-4">
              <LayamayaMark size={56} className="shadow-lg rounded-[14px]" />
              <h1 className="font-display text-4xl font-bold tracking-tight text-[var(--text-primary)] sm:text-5xl">
                {APP_CONFIG.name}
              </h1>
            </div>
            <p className="max-w-xl text-base leading-relaxed text-[var(--text-secondary)]">
              {APP_CONFIG.description}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/studio">
                <Button variant="primary" size="lg">
                  Open Studio <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link to="/templates">
                <Button variant="outline" size="lg">
                  <LayoutTemplate className="h-4 w-4" /> Browse {BUILTIN_TEMPLATES.length} Templates
                </Button>
              </Link>
              <Link to="/tools">
                <Button variant="secondary" size="lg">
                  <Wrench className="h-4 w-4 text-[var(--accent)]" /> Audio Tools
                </Button>
              </Link>
              <Link to="/projects">
                <Button variant="secondary" size="lg">
                  <FolderOpen className="h-4 w-4" /> My Projects
                </Button>
              </Link>
            </div>
          </div>

          {/* Live animated preview grid */}
          <div className="grid grid-cols-2 gap-3">
            {featured.map((plugin) => (
              <Link
                key={plugin.id}
                to="/studio"
                className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-black transition-transform hover:-translate-y-0.5 hover:border-[var(--accent)]/60"
              >
                <VisualizerMiniPreview
                  plugin={plugin}
                  palette={palette}
                  width={260}
                  height={156}
                  animate
                  className="block aspect-[5/3] w-full"
                />
                <div className="bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                  {plugin.name}
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* All-Rounder Local Audio Tools Suite */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                Audio Editing &amp; Conversion Tools
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Visual waveform cut, STFT karaoke, HRTF 8D/16D audio, 10-band EQ, noise reducer, pitch/tempo, stems, silence remover, BPM/key &amp; conversion — 100% local.
              </p>
            </div>
            <Link to="/tools">
              <Button size="sm" variant="outline">
                Open All {AUDIO_TOOL_LIST.length} Tools <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {AUDIO_TOOL_LIST.map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.id}
                  to={`/tools?tool=${tool.id}`}
                  className="group flex flex-col gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-all hover:-translate-y-0.5 hover:border-[var(--accent)]/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)]/12 text-[var(--accent)] group-hover:bg-[var(--accent)] group-hover:text-white transition-colors">
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <Badge>{tool.badge}</Badge>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">{tool.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">{tool.shortDesc}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Capability highlights */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: AudioWaveform,
              title: 'True FFT Audio Engine',
              desc: '7 Nyquist-aware frequency bands, stereo L/R analysis, waveform seeking, and deterministic offline export analysis.',
            },
            {
              icon: Sparkles,
              title: `${ALL_VISUALIZERS.length} Distinct Visualizers`,
              desc: 'Bars, radial rings, waveforms, grids, particle physics, special players, and lazy-loaded Three.js 3D WebGL.',
            },
            {
              icon: Layers,
              title: `${VISUALIZATION_THEMES.length} Themes & Multi-Layer`,
              desc: 'Stack artwork, multilingual text (English, Telugu, Hindi, Tamil, Kannada, Malayalam), lyrics, shapes, and effects.',
            },
            {
              icon: Film,
              title: 'Up to 4K Video Export',
              desc: 'Offline frame-by-frame WebCodecs MP4/WebM export with MediaRecorder fallback and optional FFmpeg.wasm conversion.',
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.title} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
                <Icon className="h-5 w-5 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">{card.title}</h2>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{card.desc}</p>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
