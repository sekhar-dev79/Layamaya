import { expect, test, type Page } from '@playwright/test';

const dbAction = (page: Page, kind: 'clear' | 'names') =>
  page.evaluate(
    (what) =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('visualizer_studio_db');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['projects', 'tracks', 'blobs', 'kv'], what === 'clear' ? 'readwrite' : 'readonly');
          const names: string[] = [];
          for (const store of ['projects', 'tracks', 'blobs', 'kv']) {
            if (what === 'clear') tx.objectStore(store).clear();
            else if (store === 'projects' || store === 'tracks') {
              const all = tx.objectStore(store).getAll();
              all.onsuccess = () => names.push(...all.result.map((r: { name: string }) => `${store}: ${r.name}`));
            }
          }
          tx.oncomplete = () => (db.close(), resolve(names.sort()));
          tx.onerror = () => reject(tx.error);
        };
      }),
    kind,
  );

test('old links, page titles, previews for search engines, and a missing page', async ({ page, request }) => {
  await page.goto('/#/tools?tool=vocal-eq');
  await expect(page).toHaveURL(/\/tools\/karaoke-maker$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Karaoke Maker' })).toBeVisible();
  await expect(page).toHaveTitle('Karaoke Maker online | Layamaya');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Karaoke Maker' })).toBeVisible();
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: 'There is no page here' })).toBeVisible();

  const html = await (await request.get('/tools/karaoke-maker/')).text();
  expect(html).toContain('<title>Karaoke Maker online | Layamaya</title>');
  expect(html).toMatch(/og:image" content="https:\/\/[^"]+\/preview\.jpg"/);
  expect(html).toMatch(/canonical" href="https:\/\/[^"]+\/tools\/karaoke-maker"/);
  expect((await request.get('/preview.jpg')).headers()['content-type']).toBe('image/jpeg');
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/tools/stem-mixer</loc>');
});

test('a backup brings everything back into an empty browser, and never replaces newer work', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/library');
  const wav = Buffer.alloc(44 + 88200);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + 88200, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(44100, 24); wav.writeUInt32LE(88200, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(88200, 40);
  for (let i = 0; i < 44100; i++) wav.writeInt16LE(Math.round(Math.sin(i / 16) * 9000), 44 + i * 2);
  await page.locator('input[type="file"][accept*="audio"]').first().setInputFiles({ name: 'backup_song.wav', mimeType: 'audio/wav', buffer: wav });
  await expect(page.getByText('backup_song').first()).toBeVisible();
  const before = await dbAction(page, 'names');
  expect(before.join()).toContain('tracks: backup_song');

  await page.goto('/settings');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download a backup' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^Layamaya backup \d{4}-\d\d-\d\d\.layamaya$/);
  const file = await download.path();

  // The same browser: nothing is added twice
  await page.getByLabel('Backup file').setInputFiles(file);
  await expect(page.getByText('Everything in this backup is already here').first()).toBeVisible();
  expect(await dbAction(page, 'names')).toEqual(before);

  // An empty browser: the song comes back and plays
  await dbAction(page, 'clear');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Restore a backup' })).toBeVisible();
  await page.waitForTimeout(800);
  expect((await dbAction(page, 'names')).join()).not.toContain('backup_song');
  await page.getByLabel('Backup file').setInputFiles(file);
  await expect(page.getByText(/^Restored 1 project and 1 song$/).first()).toBeVisible();
  for (const name of before) expect(await dbAction(page, 'names')).toContain(name);
  const size = await page.evaluate(
    () => new Promise<number>((resolve) => {
      const open = indexedDB.open('visualizer_studio_db');
      open.onsuccess = () => {
        const all = open.result.transaction('blobs').objectStore('blobs').getAll();
        all.onsuccess = () => { open.result.close(); resolve(all.result.filter((b) => b.blob.size === 88244).length); };
      };
    }),
  );
  expect(size).toBe(1);

  // A newer version here stays, and the older one arrives as a copy, once
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Add to favorites' }).first().click();
  await page.goto('/settings');
  await page.evaluate(
    () => new Promise<void>((resolve) => {
      const open = indexedDB.open('visualizer_studio_db');
      open.onsuccess = () => {
        const tx = open.result.transaction('projects', 'readwrite');
        const store = tx.objectStore('projects');
        const all = store.getAll();
        all.onsuccess = () => all.result.forEach((p) => store.put({ ...p, name: `${p.name} newer`, updatedAt: Date.now() + 5000 }));
        tx.oncomplete = () => { open.result.close(); resolve(); };
      };
    }),
  );
  for (const title of [/^Restored 1 project and 0 songs$/, /^Everything in this backup/]) {
    await page.getByLabel('Backup file').setInputFiles(file);
    await expect(page.getByText(title).last()).toBeVisible();
  }
  const after = (await dbAction(page, 'names')).filter((n) => n.startsWith('projects'));
  expect(after.filter((n) => n.endsWith('(from backup)'))).toHaveLength(1);
  expect(after.some((n) => n.endsWith('newer'))).toBe(true);

  // A wrong file changes nothing and says so
  await page.getByLabel('Backup file').setInputFiles({ name: 'x.layamaya', mimeType: 'application/octet-stream', buffer: Buffer.from('not a backup at all, really') });
  await expect(page.getByText('This file is incomplete or damaged.').first()).toBeVisible();
});
