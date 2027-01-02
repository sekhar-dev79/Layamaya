import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { APP_CONFIG } from '@/config/app';
import { Page } from '@/components/common/Page';

const UPDATED = '2 January 2027';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="max-w-prose space-y-3 text-[15px] leading-relaxed text-[var(--text-secondary)]">
      <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">{title}</h2>
      {children}
    </section>
  );
}

function Contact() {
  if (!APP_CONFIG.contactEmail) return null;
  return (
    <Section title="Contact">
      <p>Write to <a href={`mailto:${APP_CONFIG.contactEmail}`}>{APP_CONFIG.contactEmail}</a>.</p>
    </Section>
  );
}

const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

export function PrivacyPage() {
  return (
    <Page narrow title="Privacy" intro={`Last changed on ${UPDATED}.`}>
      <div className="help-text space-y-8">
        <Section title="In short">
          <p>{APP_CONFIG.name} works inside your browser. Your songs, recordings, pictures, projects and videos are not uploaded to us. There are no accounts, no ads and no tracking cookies.</p>
        </Section>
        <Section title="What is saved on your device">
          <p>Your songs, projects, exports and settings are saved in this browser's own storage, so they are there when you come back. Anyone who uses the same browser can see them. You can remove them in the app, or all at once by clearing this site's data in your browser.</p>
        </Section>
        <Section title="Microphone and folders">
          <p>The recorder and the tuner use the microphone only after you allow it. A recording stays on your device. If you connect a music folder, songs are read from it and not copied elsewhere.</p>
        </Section>
        <Section title="Services your browser contacts">
          <p>To load the app, your browser asks these services for files. Like every website visit, this shows them your IP address and browser type. Your songs are never part of it.</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Vercel hosts the app and keeps short-lived technical logs.</li>
            <li>Google Fonts provides the letter shapes.</li>
            <li>Hugging Face provides the AI models for the Karaoke Maker and Stem Mixer, when you use them.</li>
            <li>unpkg and jsDelivr provide the video converter, when a format needs it.</li>
          </ul>
        </Section>
        {APP_CONFIG.contactEmail && (
          <Section title="When you write to us">
            <p>A feedback message goes through your own email app. We get your address and what you wrote, and use them only to answer and to fix the problem.</p>
          </Section>
        )}
        <Contact />
      </div>
    </Page>
  );
}

export function TermsPage() {
  return (
    <Page narrow title="Terms of use" intro={`Last changed on ${UPDATED}. By using ${APP_CONFIG.name} you agree to them.`}>
      <div className="help-text space-y-8">
        <Section title="Your music and videos">
          <p>What you make is yours. We claim no rights to it.</p>
          <p>Use only songs, recordings, pictures and videos that you made or have permission to use. Removing the singer from a song, or changing its speed or key, does not make it yours. You are responsible for what you publish.</p>
        </Section>
        <Section title="Fair use of the app">
          <p>Do not use {APP_CONFIG.name} to break the law, to imitate a real person in order to deceive, or to harm the service or other people.</p>
        </Section>
        <Section title="Keep your own copies">
          <p>Your work is saved only in your browser, and we have no copy. If the browser's data is cleared, we cannot bring it back. Make a backup in <Link to="/settings">Settings</Link> and download what matters.</p>
        </Section>
        <Section title="No guarantee">
          <p>The app is provided as it is. It may have faults, change or stop. As far as the law allows, we are not liable for lost work or other damage that comes from using it.</p>
        </Section>
        <Section title="Changes">
          <p>When these terms change, the new version and its date appear on this page.</p>
        </Section>
        <Contact />
      </div>
    </Page>
  );
}

const CREDITS: Array<[name: string, href: string, what: string, license: string]> = [
  ['Spleeter by Deezer', 'https://github.com/deezer/spleeter', 'The fast way of splitting a song', 'MIT'],
  ['Spleeter 4 stems ONNX by Best-Practice', 'https://huggingface.co/Best-Practice/spleeter-4stems-onnx', 'The form of that model that runs in a browser', 'Apache 2.0'],
  ['Demucs by Meta', 'https://github.com/facebookresearch/demucs', 'The best quality way of splitting a song', 'MIT (code)'],
  ['Demucs 6 stems ONNX by AnjaneyaTurai', 'https://huggingface.co/AnjaneyaTurai/stemdeck-models', 'The form of that model that runs in a browser', 'MIT'],
  ['ONNX Runtime by Microsoft', 'https://github.com/microsoft/onnxruntime', 'Runs the AI models', 'MIT'],
  ['FFmpeg', 'https://ffmpeg.org', 'Converts some video and audio formats', 'LGPL and GPL'],
  ['ffmpeg.wasm', 'https://github.com/ffmpegwasm/ffmpeg.wasm', 'FFmpeg for the browser', 'MIT'],
  ['mp4-muxer and webm-muxer', 'https://github.com/Vanilagy/mp4-muxer', 'Write video files', 'MIT'],
  ['wasm-media-encoders', 'https://github.com/arseneyr/wasm-media-encoders', 'Writes MP3 and OGG files', 'MIT'],
  ['three.js', 'https://threejs.org', 'Draws the 3D styles', 'MIT'],
  ['React', 'https://react.dev', 'The base of the app', 'MIT'],
  ['Lucide', 'https://lucide.dev', 'Icons', 'ISC'],
  ['Inter, Space Grotesk, JetBrains Mono and Noto Sans', 'https://fonts.google.com', 'Fonts', 'SIL Open Font License'],
];

export function CreditsPage() {
  return (
    <Page narrow title="Credits" intro={`${APP_CONFIG.name} is built on the work of many people. Thank you.`}>
      <ul className="help-text border-t border-[var(--border-subtle)]">
        {CREDITS.map(([name, href, what, license]) => (
          <li key={name} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-[var(--border-subtle)] py-4">
            <div className="min-w-0">
              <Out href={href}>{name}</Out>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{what}</p>
            </div>
            <span className="text-sm text-[var(--text-secondary)]">{license}</span>
          </li>
        ))}
      </ul>
    </Page>
  );
}

export function NotFoundPage() {
  return (
    <Page narrow title="There is no page here" intro="The link may be old or mistyped.">
      <p className="help-text text-[15px]"><Link to="/">Go to the start page</Link>, or <Link to="/tools">see all audio tools</Link>.</p>
    </Page>
  );
}
