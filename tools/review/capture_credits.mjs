// Screenshots and keyboard checks of the Credits and Licences dialog on the production build.
// Build first (npm run build -w @jade/web), then:
//   node tools/review/capture_credits.mjs [outDir=docs/review/credits]
// Uses the installed Chrome with D3D11 (Windows); prints the accessibility checks as JSON.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const out = path.resolve(root, process.argv[2] ?? 'docs/review/credits');
const require = createRequire(path.join(root, 'package.json'));
const { chromium } = require('@playwright/test');
mkdirSync(out, { recursive: true });
const PORT = 4190;
const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: path.join(root, 'apps/web'),
  stdio: 'ignore',
});
const results = {};
try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`http://127.0.0.1:${PORT}/?quality=low`);
  await page.getByTestId('open-settings').click();
  await page.getByTestId('open-credits').waitFor();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, 'menu_with_credits_button.png') });

  // Open with the keyboard: focus the button, press Enter.
  await page.getByTestId('open-credits').focus();
  await page.keyboard.press('Enter');
  const dlg = page.getByTestId('credits');
  await dlg.waitFor();
  results.role = await dlg.getAttribute('role');
  results.ariaModal = await dlg.getAttribute('aria-modal');
  results.labelledBy = await page.locator('#credits-title').textContent();
  results.focusOnOpen = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  await page.screenshot({ path: path.join(out, 'credits_top.png') });

  // Tab through every control; focus must stay inside the dialog and wrap back to Close.
  const count = await dlg.locator('a[href], button').count();
  let inside = true;
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    inside &&= await page.evaluate(() => !!document.activeElement?.closest('[data-testid="credits"]'));
  }
  results.focusableControls = count;
  results.tabStaysInside = inside;
  results.afterOneFullTabCycle = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  await page.keyboard.press('Shift+Tab');
  results.shiftTabFromFirstGoesToLast = await page.evaluate(() => document.activeElement?.textContent?.trim());

  await dlg.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, 'credits_bottom.png') });

  // The menu closes when opening Credits, so Escape returns focus to Settings.
  await page.keyboard.press('Escape');
  results.closedByEscape = (await page.getByTestId('credits').count()) === 0;
  results.focusReturnedTo = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));

  // Narrow viewport (mobile-sized) to check it stays usable.
  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('open-credits').click();
  await page.getByTestId('credits').waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, 'credits_narrow_390.png') });
  await browser.close();
} finally {
  server.kill();
}
console.log(JSON.stringify(results, null, 2));
