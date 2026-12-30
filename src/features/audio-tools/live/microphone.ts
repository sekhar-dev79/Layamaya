import { useCallback, useEffect, useState } from 'react';

/** Turns the browser's error names into something a person can act on */
export function microphoneProblem(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The microphone is blocked. Allow it from the icon next to the web address, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Connect one and try again.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.';
  return 'The microphone could not be opened.';
}

export async function openMicrophone(opts: { deviceId?: string; clean?: boolean } = {}): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the microphone here. Open the app over https in a recent browser.');
  const clean = opts.clean ?? false;
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(opts.deviceId ? { deviceId: { exact: opts.deviceId } } : {}),
        echoCancellation: clean, noiseSuppression: clean, autoGainControl: clean, channelCount: { ideal: 2 },
      },
    });
  } catch (err) {
    throw new Error(microphoneProblem(err));
  }
}

/** Names appear only after the microphone was allowed once, so call refresh() afterwards. */
export function useMicrophones() {
  const [list, setList] = useState<MediaDeviceInfo[]>([]);
  const refresh = useCallback(async () => {
    const all = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) ?? [];
    setList(all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.label));
  }, []);
  useEffect(() => {
    void refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
  }, [refresh]);
  return { list, refresh };
}
