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
  {
    id: 'whatsapp',
    name: 'WhatsApp Status',
    aspect: '9:16 (1080×1920)',
    steps: 'Download the MP4, open WhatsApp -> Updates -> My Status -> select the saved video and post.',
  },
  {
    id: 'instagram-reels',
    name: 'Instagram Reels & Stories',
    aspect: '9:16 (1080×1920)',
    steps: 'Save the MP4 to your device, open Instagram -> + -> Reel or Story -> choose the video.',
  },
  {
    id: 'instagram-post',
    name: 'Instagram Post',
    aspect: '4:5 (1080×1350) or 1:1 (1080×1080)',
    steps: 'Download the video and upload via Instagram -> + -> Post.',
  },
  {
    id: 'youtube-shorts',
    name: 'YouTube Shorts',
    aspect: '9:16 (1080×1920)',
    steps: 'Download the MP4 and upload via YouTube app -> + -> Upload a video / Short.',
  },
  {
    id: 'youtube',
    name: 'YouTube Video',
    aspect: '16:9 (1920×1080 or 3840×2160)',
    steps: 'Upload the exported MP4 via YouTube Studio.',
  },
  {
    id: 'facebook',
    name: 'Facebook & Telegram',
    aspect: '16:9, 1:1, or 9:16',
    steps: 'Download the file and attach it directly from your gallery or file picker.',
  },
] as const;
