import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Music, Pause, Play } from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import { SiteLinks } from '@/components/common/SiteLinks';
import { AUDIO_TOOL_CATEGORIES, AUDIO_TOOL_LIST, toolPath } from '@/config/audioTools';
import { ALL_VISUALIZERS } from '@/visualizers/registry';
import { VISUALIZATION_THEMES } from '@/themes/visualizationThemes';
import { BUILTIN_TEMPLATES, makeVizLayer } from '@/templates/builtinTemplates';
import { useProjectStore } from '@/stores/useProjectStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import { VisualizerMiniPreview } from '@/components/visualizer/VisualizerMiniPreview';
import { getColorLuminance } from '@/utils/color';
import { createId } from '@/utils/random';
import './home.css';

/** Short labels keep the picker readable; the full plugin name is the accessible name. */
const FEATURED_STYLES = [
  { id: 'particles-energy-ribbons', label: 'Ribbons' },
  { id: 'radial-circular-spectrum', label: 'Circle' },
  { id: 'bars-neon', label: 'Neon bars' },
  { id: 'wave-mountain-landscape', label: 'Mountains' },
  { id: 'particles-galaxy', label: 'Galaxy' },
  { id: 'radial-mandala', label: 'Mandala' },
  { id: 'particles-aurora-curtains', label: 'Aurora' },
  { id: 'grid-hexagons', label: 'Honeycomb' },
];

const FEATURED_THEME_IDS = [
  'galaxy-purple',
  'sunset-gradient',
  'aurora',
  'ocean-blue',
  'fire-and-ice',
  'cinematic-gold',
  'emerald-green',
  'minimal-monochrome',
];

const NAME_IN_SCRIPTS = [
  { lang: 'te', label: 'Telugu', text: 'లయమాయ' },
  { lang: 'hi', label: 'Hindi', text: 'लयमाया' },
  { lang: 'ta', label: 'Tamil', text: 'லயமாயா' },
  { lang: 'kn', label: 'Kannada', text: 'ಲಯಮಾಯ' },
  { lang: 'ml', label: 'Malayalam', text: 'ലയമായ' },
  { lang: 'en', label: 'English', text: 'Layamaya' },
];

const STYLES = FEATURED_STYLES.flatMap(({ id, label }) => {
  const plugin = ALL_VISUALIZERS.find((v) => v.id === id);
  return plugin ? [{ plugin, label }] : [];
});

const THEMES = FEATURED_THEME_IDS.flatMap((id) => VISUALIZATION_THEMES.find((t) => t.id === id) ?? []);

function usePrefersReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const update = () => setReduced(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return reduced;
}

const HOME_FADERS: Array<[string, number]> = [
  ['Vocals', 0],
  ['Drums', 82],
  ['Bass', 70],
  ['Guitar', 88],
  ['Keys', 64],
  ['Other', 76],
];

export function HomePage() {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [style, setStyle] = useState(STYLES[0]);
  const [theme, setTheme] = useState(THEMES[0]);
  const [dragging, setDragging] = useState(false);
  const [isPlaying, setIsPlaying] = useState(() => playbackEngine.isPlayingNow());
  const reducedMotion = usePrefersReducedMotion();

  const updateProject = useProjectStore((s) => s.updateProject);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const addLayer = useProjectStore((s) => s.addLayer);
  const applyTheme = useProjectStore((s) => s.applyTheme);
  const uploadAudioFiles = useLibraryStore((s) => s.uploadAudioFiles);
  const selectTrack = useLibraryStore((s) => s.selectTrack);
  const uploading = useLibraryStore((s) => s.uploading);
  const activeTrack = useLibraryStore((s) => s.tracks.find((t) => t.id === s.activeTrackId));
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const pushToast = useEditorStore((s) => s.pushToast);

  useEffect(() => playbackEngine.subscribe((snap) => setIsPlaying(snap.isPlaying)), []);

  const { palette } = theme;
  const heroVars = useMemo(
    () => ({
      '--stage-bg': palette.background,
      '--stage-text': palette.text,
      '--stage-primary': palette.primary,
      '--stage-ink': getColorLuminance(palette.primary) > 0.45 ? '#0b0910' : '#ffffff',
    }) as CSSProperties,
    [palette],
  );

  const loadSong = async (files: FileList | File[] | null) => {
    const file = files?.[0];
    if (!file) return;
    const res = await uploadAudioFiles([file]);
    const track = res.added[0];
    if (track) {
      updateProject((p) => ({ ...p, trackId: track.id }));
      await selectTrack(track.id, true);
      pushToast({ kind: 'success', title: `Playing "${track.metadata.displayTitle}"` });
    }
    res.errors.forEach((title) => pushToast({ kind: 'error', title }));
  };

  const openWithLook = () => {
    const { plugin } = style;
    const existing = useProjectStore.getState().project.layers.find((l) => l.type === 'visualization');
    if (existing) {
      updateLayer(existing.id, (l) =>
        l.type === 'visualization'
          ? { ...l, pluginId: plugin.id, name: plugin.name, config: { ...plugin.defaultConfig }, sequence: undefined }
          : l,
      );
      selectLayer(existing.id);
    } else {
      const layer = makeVizLayer(createId('layer'), plugin.name, plugin.id);
      addLayer(layer);
      selectLayer(layer.id);
    }
    applyTheme(theme.id);
    pushToast({ kind: 'success', title: `Applied ${style.label} in ${theme.name}`, description: 'Undo available (Ctrl+Z).' });
    navigate('/studio');
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void loadSong(e.dataTransfer.files);
  };

  return (
    <div className="home">
      <section
        className="home-hero"
        style={heroVars}
        data-dragging={dragging}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
      >
        <div className="home-stage">
          <VisualizerMiniPreview
            plugin={style.plugin}
            palette={palette}
            width={1040}
            height={680}
            animate={isPlaying || !reducedMotion}
          />
        </div>

        <div className="home-intro">
          <h1>{APP_CONFIG.name} makes your song move.</h1>
          <p>
            Add a track, choose a look and export a video for Reels, Shorts or YouTube. It runs in your browser, so your
            music stays on this device.
          </p>
          <div className="home-actions">
            <button
              type="button"
              className="home-btn home-btn-main"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <Music aria-hidden="true" /> {uploading ? 'Adding song…' : 'Choose a song'}
            </button>
            <button type="button" className="home-btn" onClick={() => navigate('/studio')}>
              Open Studio
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              aria-label="Choose a song"
              accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac,.opus,.webm,.aiff"
              onChange={(e) => {
                void loadSong(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          <nav className="home-shortcuts" aria-label="Start from">
            <Link to="/templates">{BUILTIN_TEMPLATES.length} templates</Link>
            <Link to="/projects">My projects</Link>
          </nav>
        </div>

        <div className="home-looks">
          <div className="home-now">
            <button
              type="button"
              className="home-play"
              aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
              disabled={!activeTrack}
              onClick={() => void playbackEngine.togglePlay()}
            >
              {isPlaying ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            </button>
            <span>
              {isPlaying && activeTrack
                ? `Moving to ${activeTrack.metadata.displayTitle}`
                : 'Showing a demo beat. Press play to use a real song.'}
            </span>
          </div>

          <div className="home-styles" role="group" aria-label="Visual style">
            {STYLES.map((s) => (
              <button
                key={s.plugin.id}
                type="button"
                aria-label={s.plugin.name}
                aria-pressed={s === style}
                onClick={() => setStyle(s)}
              >
                <VisualizerMiniPreview plugin={s.plugin} palette={palette} width={192} height={112} />
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <div className="home-looks-foot">
            <div className="home-themes" role="group" aria-label="Color theme">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-label={t.name}
                  title={t.name}
                  aria-pressed={t === theme}
                  onClick={() => setTheme(t)}
                  style={{
                    background: `linear-gradient(135deg, ${t.palette.gradient.map((g) => `${g.color} ${g.offset * 100}%`).join(', ')})`,
                  }}
                />
              ))}
              <span className="home-theme-name">{theme.name}</span>
            </div>
            <button type="button" className="home-btn" onClick={openWithLook}>
              Use this look <ArrowRight aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section className="home-section home-stems" aria-labelledby="home-karaoke">
        <div>
          <h2 id="home-karaoke">Take the singer out. Keep the band.</h2>
          <p>
            Karaoke Maker pulls a song apart into vocals, drums, bass, guitar, keys and everything else. Set each part
            with its own fader, change the key to suit your voice, then save the mix.
          </p>
          <div className="home-stems-actions">
            <Link to={toolPath('vocal-eq')} className="home-stems-primary">Make a karaoke track</Link>
            <Link to={toolPath('stem-splitter')}>Open the mixer</Link>
          </div>
        </div>
        <ul className="home-faders" aria-hidden="true">
          {HOME_FADERS.map(([label, level]) => (
            <li key={label} data-off={level === 0 || undefined}>
              <span className="home-fader">
                <i style={{ height: `${level}%` }} />
                <b style={{ bottom: `${level}%` }} />
              </span>
              <small>{label}</small>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-section" aria-labelledby="home-tools">
        <div className="home-section-head">
          <h2 id="home-tools">Fix the audio first, if it needs it</h2>
          <p>
            {AUDIO_TOOL_LIST.length} tools that work on their own, with or without a video.{' '}
            <Link to="/tools">See all tools</Link>
          </p>
        </div>
        {AUDIO_TOOL_CATEGORIES.filter((c) => c !== 'All').map((category) => (
          <div key={category} className="home-tool-row">
            <h3>{category}</h3>
            <ul>
              {AUDIO_TOOL_LIST.filter((t) => t.category === category).map((tool) => {
                const Icon = tool.icon;
                return (
                  <li key={tool.id}>
                    <Link to={toolPath(tool.id)}>
                      <Icon className="home-tool-icon" />
                      <span>
                        <strong>{tool.title}</strong>
                        <small>{tool.shortDesc}</small>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      <section className="home-section home-scripts" aria-labelledby="home-languages">
        <div>
          <h2 id="home-languages">Titles and lyrics in six languages</h2>
          <p>Laya is rhythm. Maya is illusion. Write either one in the script your listeners read.</p>
        </div>
        <ul>
          {NAME_IN_SCRIPTS.map((s) => (
            <li key={s.lang}>
              <span lang={s.lang}>{s.text}</span>
              <small>{s.label}</small>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-section home-facts" aria-label="What you can make">
        <div>
          <h2>Change the look on the beat</h2>
          <p>
            Pick a few styles for one spot and they take turns in time with the song. Or stack any of the {ALL_VISUALIZERS.length} styles with artwork, text, lyrics and shapes, then recolor
            everything with one of {VISUALIZATION_THEMES.length} themes.
          </p>
          <Link to="/gallery">Browse all styles</Link>
        </div>
        <div>
          <h2>Export up to 4K</h2>
          <p>Save MP4 or WebM, rendered frame by frame so the picture stays in time with the song.</p>
          <Link to="/exports">See your exports</Link>
        </div>
        <div>
          <h2>Nothing to sign up for</h2>
          <p>No account needed. Songs and projects are saved in this browser, and one backup file holds them all.</p>
          <Link to="/help">Read the help page</Link>
        </div>
      </section>
      <div className="home-section"><SiteLinks /></div>
    </div>
  );
}
