import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import { AUDIO_TOOL_LIST } from '@/config/audioTools';
import { Page } from '@/components/common/Page';
import { SiteLinks } from '@/components/common/SiteLinks';
import { Button } from '@/components/common/ui';
import { useEditorStore } from '@/stores/useEditorStore';
import { ALL_VISUALIZERS } from '@/visualizers/registry';

const STEPS: Array<[title: string, text: ReactNode]> = [
  ['Add your song', <>Go to <Link to="/library">Songs</Link> and add a file. If the sound needs work first, one of the {AUDIO_TOOL_LIST.length} <Link to="/tools">audio tools</Link> can clean, cut or level it.</>],
  ['Pick a look', <>Start from a <Link to="/templates">template</Link>, or choose one of {ALL_VISUALIZERS.length} <Link to="/gallery">styles</Link> and recolor it.</>],
  ['Make it yours', <>In the <Link to="/studio">studio</Link>, drag things on the picture to move them. Add artwork, a title or lyrics from the left side.</>],
  ['Export', <>Choose the part of the song on the timeline, then Export. MP4 works everywhere. WhatsApp, Instagram and YouTube all accept it.</>],
];

const QUESTIONS: Array<[question: string, answer: ReactNode]> = [
  ['Are my songs uploaded anywhere?', `No. ${APP_CONFIG.name} works inside your browser. Songs, pictures and videos stay on your device.`],
  ['Where are my projects saved?', <>In this browser, on this device. If you clear the browser's data they are gone, so download a backup in <Link to="/settings">Settings</Link> now and then. It holds all projects and songs, and you can restore it on any other device.</>],
  ['The export fails or MP4 is missing', 'Chrome and Edge give the best results. If your browser cannot write MP4, choose WebM, or the real-time recording. For 4K, close other tabs first, or pick a shorter part or 1080p.'],
  ['The preview stutters', <>Set the preview to 75% or 50% in the studio, or choose a lighter mode in <Link to="/settings">Settings</Link>. The exported video always has full quality.</>],
  ['My GIF has no sound', 'GIF files cannot hold sound. Export MP4 or WebM when you need the music.'],
  ['How do I add lyrics that follow the song?', 'In the studio, open Text. Paste the lyrics there and set the start and end of each line, or load an LRC or SRT file that already has the times. Then add a lyrics layer to the picture.'],
  ['Can I use it without internet?', 'Yes, after you have opened it once. Only a few things need a connection the first time, such as making a GIF.'],
  ['Which music may I use?', 'Only music, pictures and videos that you made or have permission for. You are responsible for what you share.'],
];

export function HelpPage() {
  const setShortcutsOpen = useEditorStore((s) => s.setShortcutsDialogOpen);
  return (
    <Page
      narrow
      title="Help"
      intro="From a song to a finished video in four steps, and answers to what people ask most."
      actions={<Button variant="outline" size="lg" className="max-lg:hidden" onClick={() => setShortcutsOpen(true)}>Keyboard shortcuts</Button>}
    >
      <ol className="help-text grid gap-x-10 gap-y-7 border-y border-[var(--border-subtle)] py-8 sm:grid-cols-2">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex gap-4">
            <span className="font-display text-2xl leading-7 font-semibold text-[var(--accent)] tabular-nums" aria-hidden="true">{i + 1}</span>
            <div>
              <h2 className="text-base leading-7 font-semibold">{title}</h2>
              <p className="mt-0.5 text-sm leading-relaxed text-[var(--text-secondary)]">{text}</p>
            </div>
          </li>
        ))}
      </ol>
      <section aria-labelledby="questions" className="help-text">
        <h2 id="questions" className="font-display mb-2 text-lg font-semibold">Questions</h2>
        {QUESTIONS.map(([question, answer]) => (
          <details key={question} className="group border-b border-[var(--border-subtle)]">
            <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
              {question}
              <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-open:rotate-180" />
            </summary>
            <p className="max-w-prose pb-5 text-sm leading-relaxed text-[var(--text-secondary)]">{answer}</p>
          </details>
        ))}
      </section>
      <SiteLinks />
    </Page>
  );
}
