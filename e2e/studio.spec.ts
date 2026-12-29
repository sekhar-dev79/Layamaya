import { test, expect } from '@playwright/test';

function createTestWavBuffer(durationSec = 2, sampleRate = 44100): Buffer {
  const numFrames = durationSec * sampleRate;
  const dataSize = numFrames * 4;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numFrames; i++) {
    const t = i / sampleRate;
    const sample = Math.sin(2 * Math.PI * 110 * t) * 0.55 + Math.sin(2 * Math.PI * 440 * t) * 0.25;
    const s16 = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
    buf.writeInt16LE(s16, 44 + i * 4);
    buf.writeInt16LE(s16, 46 + i * 4);
  }
  return buf;
}

test('full studio workflow: home, upload, rename, visualize, save, reload, real export, gallery, and mobile layout', async ({ page }) => {
  test.setTimeout(90_000);
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. Open Home page & verify clean visual render
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Layamaya' })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/01-home.png' });

  // 2. Enter Studio workspace
  await page.getByRole('button', { name: /Open Studio/i }).click();
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(page.getByText('1080×1920')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/02-studio-desktop.png' });

  // 3. Upload a real synthetic WAV file in Audio panel
  const toolsNav = page.getByRole('navigation', { name: 'Studio tools' });
  await toolsNav.getByRole('button', { name: 'Audio', exact: true }).click();
  const wav = createTestWavBuffer(3);
  await page.locator('input[type="file"][accept*="audio"]').setInputFiles({
    name: 'e2e_test_track.wav',
    mimeType: 'audio/wav',
    buffer: wav,
  });
  await expect(page.getByText('e2e_test_track').first()).toBeVisible({ timeout: 10_000 });

  // 4. Switch to Styles and pick Neon Spectrum Bars
  await toolsNav.getByRole('button', { name: 'Styles', exact: true }).click();
  await page.getByText('Neon Spectrum Bars').first().click();

  // 5. Switch to Play briefly so live audio analysis updates canvas
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 8_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/03-studio-playing.png' });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  // 6. Save project & reload to verify IndexedDB persistence
  await page.getByLabel('Save project (Ctrl+S)').click();
  await page.waitForTimeout(450);
  await page.reload();
  await expect(page.locator('canvas').first()).toBeVisible();

  // Select the 3s uploaded track & open Export Dialog
  await page.getByRole('navigation', { name: 'Studio tools' }).getByRole('button', { name: 'Audio', exact: true }).click();
  await page.getByText('e2e_test_track').first().click();
  await page.waitForTimeout(300);

  // 7. Export Dialog: test PNG snapshot AND real WebM video export (VP8 + Opus via WebCodecs)
  await page.getByRole('button', { name: /Export/i }).first().click();
  await expect(page.getByText('Export Composition')).toBeVisible();

  await page.getByLabel('Container / Format').selectOption('png');
  await page.getByRole('button', { name: /Start Export/i }).click();
  await expect(page.getByText(/Valid output verified/i)).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: /Export Again/i }).click();
  await page.getByLabel('Container / Format').selectOption('webm');
  await page.getByLabel('Resolution').selectOption('480x854');
  await page.getByLabel('Video Codec').selectOption('vp8');
  await page.getByLabel('Audio Codec').selectOption('opus');
  await page.getByLabel('Frame Rate (FPS)').selectOption('24');
  await page.getByRole('button', { name: /Start Export/i }).click();
  await expect(page.getByText(/Valid output verified/i)).toBeVisible({ timeout: 45_000 });
  const exportVideo = page.locator('video');
  await expect(exportVideo).toBeVisible({ timeout: 5_000 });
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    return Boolean(v && v.readyState >= 1 && v.videoWidth === 480 && v.videoHeight === 854 && Number.isFinite(v.duration) && v.duration > 2.5);
  }, { timeout: 10_000 });
  await page.screenshot({ path: 'test-results/04-export-verified.png' });

  // 8. Navigate to Gallery page and confirm all 136 distinct visualizers are shown
  await page.getByRole('button', { name: /Return to Editor/i }).click();
  await page.getByRole('link', { name: 'Gallery' }).first().click();
  await expect(page.getByText(/136 distinct real-time algorithms/i)).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/05-gallery.png' });

  // 9. Navigate to Settings & check browser capability matrix
  await page.getByLabel('Settings').click();
  await expect(page.getByText('Detected Browser Capabilities')).toBeVisible();

  // 10. Verify responsive mobile viewport (390x844): zero horizontal overflow + aspect ratio switcher works!
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/studio');
  await page.waitForTimeout(500);
  const mobileAspect = page.getByLabel('Canvas aspect ratio');
  await expect(mobileAspect).toBeVisible();
  await mobileAspect.selectOption('16:9');
  await expect(mobileAspect).toHaveValue('16:9');
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflowX).toBeLessThanOrEqual(1);
  // Open mobile Canvas bottom sheet to confirm visual aspect ratio grid
  await page.getByRole('navigation', { name: 'Mobile studio navigation' }).getByRole('button', { name: 'Canvas' }).click();
  await expect(page.getByText('Export / Canvas Resolution')).toBeVisible();
  await page.screenshot({ path: 'test-results/06-studio-mobile.png' });

  // Zero unexpected console errors (ignore offline/Google Fonts network notices)
  const realErrors = consoleErrors.filter(
    (e) => !e.includes('fonts.googleapis') && !e.includes('fonts.gstatic') && !e.includes('Failed to load resource'),
  );
  expect(realErrors).toEqual([]);
});
