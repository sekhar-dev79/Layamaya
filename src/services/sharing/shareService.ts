export interface ShareCapabilityResult {
  canShareFile: boolean;
  reason?: string;
}

export function canShareExportFile(blob: Blob, filename: string, mimeType: string): ShareCapabilityResult {
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.share !== 'function') {
    return { canShareFile: false, reason: 'Web Share API is not supported in this browser.' };
  }
  if (typeof nav.canShare !== 'function') {
    return { canShareFile: false, reason: 'File sharing is not supported in this browser.' };
  }
  try {
    const file = new File([blob], filename, { type: mimeType });
    const supported = nav.canShare({ files: [file] });
    return supported
      ? { canShareFile: true }
      : { canShareFile: false, reason: 'Your device does not support sharing this video format directly.' };
  } catch {
    return { canShareFile: false, reason: 'Direct file sharing is unavailable.' };
  }
}

export async function shareExportFile(
  blob: Blob,
  filename: string,
  mimeType: string,
  title: string,
  text: string,
): Promise<{ shared: boolean; cancelled?: boolean; error?: string }> {
  const check = canShareExportFile(blob, filename, mimeType);
  if (!check.canShareFile) {
    return { shared: false, error: check.reason };
  }
  try {
    const file = new File([blob], filename, { type: mimeType });
    await navigator.share({ files: [file], title, text });
    return { shared: true };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { shared: false, cancelled: true };
    }
    return { shared: false, error: err instanceof Error ? err.message : 'Sharing failed.' };
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}

export const SOCIAL_SHARE_GUIDES = [
  { id: 'whatsapp', name: 'WhatsApp status', aspect: '9:16', steps: 'Download the MP4. In WhatsApp, open Updates, then your status, and choose the video.' },
  { id: 'instagram-reels', name: 'Instagram Reels and Stories', aspect: '9:16', steps: 'Download the MP4 to your phone. In Instagram, tap plus, then Reel or Story.' },
  { id: 'instagram-post', name: 'Instagram post', aspect: '4:5 or 1:1', steps: 'Download the video. In Instagram, tap plus, then Post.' },
  { id: 'youtube-shorts', name: 'YouTube Shorts', aspect: '9:16', steps: 'Download the MP4. In the YouTube app, tap plus, then upload it as a Short.' },
  { id: 'youtube', name: 'YouTube video', aspect: '16:9', steps: 'Upload the MP4 in YouTube Studio. 4K gives the sharpest picture there.' },
  { id: 'facebook', name: 'Facebook and Telegram', aspect: 'any shape', steps: 'Download the file and attach it from your gallery.' },
] as const;
