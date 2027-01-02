import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { StemStudio } from '@/components/audio/StemStudio';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { AUDIO_TOOL_LIST, findAudioToolBySlug, toolPath } from '@/config/audioTools';
import { BatchConverter } from '@/features/audio-tools/live/BatchConverter';
import { Metronome } from '@/features/audio-tools/live/Metronome';
import { Recorder } from '@/features/audio-tools/live/Recorder';
import { TagEditor } from '@/features/audio-tools/live/TagEditor';
import { Tuner } from '@/features/audio-tools/live/Tuner';
import { TOOL_SPECS } from '@/features/audio-tools/registry';
import { rememberTool } from '@/features/audio-tools/recentTools';
import { ToolsIndex } from '@/features/audio-tools/ToolsIndex';
import { NotFoundPage } from '@/pages/legal';
import { ToolWorkspace } from '@/features/audio-tools/ToolWorkspace';
import '@/features/audio-tools/audio-tools.css';

type Tool = NonNullable<ReturnType<typeof findAudioToolBySlug>>;

function ToolBody({ def }: { def: Tool }) {
  const spec = TOOL_SPECS[def.id];
  if (spec) return <ToolWorkspace def={def} spec={spec} />;
  switch (def.id) {
    case 'vocal-eq':
      return <StemStudio preset="karaoke" />;
    case 'stem-splitter':
      return <StemStudio preset="full" />;
    case 'recorder':
      return <Recorder def={def} />;
    case 'tuner':
      return <Tuner />;
    case 'metronome':
      return <Metronome def={def} />;
    case 'tags':
      return <TagEditor def={def} />;
    case 'batch':
      return <BatchConverter def={def} />;
    default:
      return null;
  }
}

export function AudioToolsPage() {
  const { slug } = useParams();
  const def = findAudioToolBySlug(slug);

  useEffect(() => {
    if (def) rememberTool(def.id);
  }, [def]);

  if (slug && !def) return <NotFoundPage />;
  if (!def) {
    return (
      <div className="tools-scroll">
        <ToolsIndex />
      </div>
    );
  }
  const related = AUDIO_TOOL_LIST.filter((t) => t.category === def.category && t.id !== def.id);
  const narrow = def.id === 'vocal-eq' || def.id === 'stem-splitter' || def.id === 'tuner';
  return (
    <div className="tools-scroll" key={def.id}>
      <div className="tool-page" data-narrow={narrow}>
        <header className="tool-head">
          <Link to="/tools" aria-label="All tools"><ArrowLeft /></Link>
          <div>
            <h1>{def.title}</h1>
            <p>{def.shortDesc}</p>
          </div>
        </header>
        <ErrorBoundary>
          <ToolBody def={def} />
        </ErrorBoundary>
        <nav className="tool-related" aria-label="More tools">
          <h2>More in {def.category}</h2>
          <div className="tools-recent">
            {related.map((t) => <Link key={t.id} to={toolPath(t.id)}><t.icon aria-hidden="true" /> {t.title}</Link>)}
          </div>
        </nav>
      </div>
    </div>
  );
}
