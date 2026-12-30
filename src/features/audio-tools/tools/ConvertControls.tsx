import { Choice, Fields, Note, Pick, Slider } from '../controls';
import { BITRATES, FORMATS, isLossless } from '../saveFormats';
import type { ControlProps } from '../types';
import { bitrateForSize, type ConvertParams } from './bitrate';

export function ConvertControls({ params: p, set, source, range }: ControlProps<ConvertParams>) {
  const seconds = source?.buffer ? range.end - range.start : 0;
  const best = seconds ? bitrateForSize(p.sizeMb, seconds) : undefined;
  return (
    <>
      <Choice label="What matters" value={p.goal} options={[['quality', 'Format and quality'], ['size', 'A file size limit']]} onChange={(goal) => set({ goal })} />
      {p.goal === 'size' ? (
        <>
          <div className="tool-presets" role="group" aria-label="Common limits">
            {([['Discord', 10], ['WhatsApp', 16], ['Email', 20]] as const).map(([name, mb]) => (
              <button key={name} type="button" aria-pressed={p.sizeMb === mb} onClick={() => set({ sizeMb: mb })}>{name}, {mb} MB</button>
            ))}
          </div>
          <Fields>
            <Slider label="At most" value={p.sizeMb} min={1} max={100} step={1} unit="MB" onChange={(sizeMb) => set({ sizeMb })} />
          </Fields>
          {best !== undefined && (
            <Note>{best ? `Fits as an MP3 at ${best} kbps${best <= 64 ? ' in mono' : ''}.` : 'This is too long to fit. Split it into parts, or allow a larger size.'}</Note>
          )}
        </>
      ) : (
        <Fields>
          <Pick label="Format" value={p.format} options={FORMATS} onChange={(format) => set({ format })} />
          {!isLossless(p.format) && <Pick label="Quality" value={p.bitrate} options={BITRATES} onChange={(bitrate) => set({ bitrate })} />}
          <Pick label="Sample rate" value={p.sampleRate} options={[[48000, '48 kHz, video'], [44100, '44.1 kHz, music'], [22050, '22 kHz, speech']]} onChange={(sampleRate) => set({ sampleRate })} />
          <Pick<1 | 2> label="Channels" value={p.channels} options={[[2, 'Stereo'], [1, 'Mono']]} onChange={(channels) => set({ channels })} />
        </Fields>
      )}
    </>
  );
}
