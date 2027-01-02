// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AUDIO_TOOL_LIST, findAudioToolBySlug, toolPath } from '@/config/audioTools';
import { currentAddress, pageInfo, PUBLIC_PAGES } from '@/config/pages';
import { crc32, readStoredZip, writeStoredZip } from '@/utils/storedZip';

describe('page addresses', () => {
  it('gives every tool its own address and finds it again', () => {
    expect(new Set(AUDIO_TOOL_LIST.map((t) => toolPath(t.id))).size).toBe(AUDIO_TOOL_LIST.length);
    for (const t of AUDIO_TOOL_LIST) {
      expect(toolPath(t.id)).toMatch(/^\/tools\/[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(findAudioToolBySlug(toolPath(t.id).slice('/tools/'.length))).toBe(t);
    }
    expect(toolPath('vocal-eq')).toBe('/tools/karaoke-maker');
  });

  it('leads old links to the new addresses', () => {
    expect(currentAddress('/', '', '#/studio')).toBe('/studio');
    expect(currentAddress('/', '', '#/')).toBe('/');
    expect(currentAddress('/', '', '#/tools?tool=vocal-eq')).toBe('/tools/karaoke-maker');
    expect(currentAddress('/tools', '?tool=stem-splitter', '')).toBe('/tools/stem-mixer');
    expect(currentAddress('/', '', '#/tools?tool=gone')).toBe('/tools');
  });

  it('leaves current addresses alone and never leads to another website', () => {
    expect(currentAddress('/studio', '', '')).toBeNull();
    expect(currentAddress('/help', '', '#questions')).toBeNull();
    expect(currentAddress('/', '', '#//evil.example/x')).toBe('/evil.example/x');
  });

  it('describes every public page once', () => {
    expect(new Set(PUBLIC_PAGES.map((p) => p.path)).size).toBe(PUBLIC_PAGES.length);
    expect(new Set(PUBLIC_PAGES.map((p) => p.title)).size).toBe(PUBLIC_PAGES.length);
    for (const p of PUBLIC_PAGES) expect(p.description.length, p.path).toBeLessThanOrEqual(170);
    expect(pageInfo('/tools/karaoke-maker/').title).toBe('Karaoke Maker online');
    expect(pageInfo('/nothing').title).toBe('Page not found');
  });
});

describe('backup file', () => {
  const files = [
    { name: 'backup.json', data: new Blob(['{"name":"తెలుగు"}']) },
    { name: 'files/1', data: new Blob([new Uint8Array([0, 255, 1, 254])]) },
    { name: 'files/2', data: new Blob([]) },
  ];

  it('uses the standard ZIP checksum', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('reads back what it wrote', async () => {
    const entries = await readStoredZip(await writeStoredZip(files));
    expect(entries.map((e) => [e.name, e.size])).toEqual(files.map((f) => [f.name, f.data.size]));
    expect(await (await entries[0].read()).text()).toBe('{"name":"తెలుగు"}');
    expect([...new Uint8Array(await (await entries[1].read('audio/mpeg')).arrayBuffer())]).toEqual([0, 255, 1, 254]);
  });

  it('can be opened by other programs', async () => {
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(await (await writeStoredZip(files)).arrayBuffer(), { checkCRC32: true });
    expect(await zip.file('backup.json')?.async('string')).toBe('{"name":"తెలుగు"}');
  });

  it('refuses a file that is cut short or damaged', async () => {
    const whole = new Uint8Array(await (await writeStoredZip(files)).arrayBuffer());
    await expect(readStoredZip(new Blob([whole.slice(0, -30)]))).rejects.toThrow('incomplete or damaged');
    await expect(readStoredZip(new Blob(['hello']))).rejects.toThrow('incomplete or damaged');
    const broken = whole.slice();
    broken[30 + 'backup.json'.length + 3] ^= 1;
    const [first] = await readStoredZip(new Blob([broken]));
    await expect(first.read()).rejects.toThrow('incomplete or damaged');
  });
});
