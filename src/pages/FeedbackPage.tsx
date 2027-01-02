import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Copy, Mail } from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import { Page } from '@/components/common/Page';
import { Button } from '@/components/common/ui';
import { useEditorStore } from '@/stores/useEditorStore';

/** What helps to find a fault. Shown before it is sent, and nothing in it names the person or their songs. */
function deviceDetails(from: string | null, error: string | null): string {
  return [
    `Version: ${APP_CONFIG.version}`,
    from && `Page: ${from.slice(0, 80)}`,
    error && `Error: ${error.slice(0, 200)}`,
    `Browser: ${navigator.userAgent}`,
    `Screen: ${window.innerWidth}x${window.innerHeight}`,
    `Processor threads: ${navigator.hardwareConcurrency || 'unknown'}`,
  ].filter(Boolean).join('\n');
}

export function FeedbackPage() {
  const [params] = useSearchParams();
  const pushToast = useEditorStore((s) => s.pushToast);
  const [text, setText] = useState('');
  const [withDetails, setWithDetails] = useState(true);
  const [details] = useState(() => deviceDetails(params.get('from'), params.get('error')));
  const message = withDetails ? `${text.trim()}\n\n---\n${details}` : text.trim();
  const ready = text.trim().length > 0;
  // Long mail links are cut off or ignored by some phones
  const mail = `mailto:${APP_CONFIG.contactEmail}?subject=${encodeURIComponent(`${APP_CONFIG.name} feedback`)}&body=${encodeURIComponent(message)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      pushToast({ kind: 'success', title: 'Message copied' });
    } catch {
      pushToast({ kind: 'error', title: 'The browser did not allow copying' });
    }
  };

  if (!APP_CONFIG.contactEmail) return <Page narrow title="Send feedback" intro="There is no address for feedback yet. Please come back soon."><span /></Page>;
  return (
    <Page narrow title="Send feedback" intro="Something broken, missing or confusing? Tell us what you did and what happened.">
      <div className="max-w-prose space-y-4">
        <label className="block space-y-2">
          <span className="text-sm font-medium">Your message</span>
          <textarea
            value={text}
            maxLength={1200}
            rows={7}
            onChange={(e) => setText(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] p-3.5 text-[15px] leading-relaxed"
          />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--accent)]" checked={withDetails} onChange={(e) => setWithDetails(e.target.checked)} />
          Add details about my browser, which helps to find the fault
        </label>
        {withDetails && <pre className="overflow-x-auto rounded-xl bg-[var(--bg-surface)] p-3.5 text-xs leading-relaxed whitespace-pre-wrap text-[var(--text-secondary)]">{details}</pre>}
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" size="lg" disabled={!ready} onClick={() => { window.location.href = mail; }}>
            <Mail className="h-4 w-4" /> Open in my email app
          </Button>
          <Button variant="outline" size="lg" disabled={!ready} onClick={() => void copy()}>
            <Copy className="h-4 w-4" /> Copy the message
          </Button>
        </div>
        <p className="text-sm text-[var(--text-secondary)]">No email app on this device? Copy the message and send it to {APP_CONFIG.contactEmail}.</p>
      </div>
    </Page>
  );
}
