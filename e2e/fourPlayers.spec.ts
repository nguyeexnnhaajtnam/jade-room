/**
 * Four real browsers (isolated contexts = separate guest sessions) create and join a room
 * through the UI, ready up, and play a complete one-round match by clicking tiles and the
 * server-provided action buttons. One player reloads mid-match and must get their seat back.
 * Every WebSocket frame a client receives is checked for hidden-information leaks.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';

const NAMES = ['Ann', 'Bo', 'Cy', 'Di'];

async function openPlayer(browser: Browser, name: string, path: string) {
  const context = await browser.newContext();
  await context.addInitScript((n) => localStorage.setItem('jade.name.v1', n), name);
  const page = await context.newPage();
  const frames: string[] = [];
  page.on('websocket', (ws) => ws.on('framereceived', (f) => frames.push(typeof f.payload === 'string' ? f.payload : f.payload.toString())));
  page.on('pageerror', (e) => console.log(`[${name}] page error:`, e.message));
  await page.goto(path);
  return { name, page, frames, context };
}

type Player = Awaited<ReturnType<typeof openPlayer>>;

const visible = (p: Page, id: string) => p.getByTestId(id).isVisible().catch(() => false);

/** Clicks the right-most tile of the own hand in the 3D scene, then the Discard button. */
async function discardFromScene(page: Page): Promise<boolean> {
  const pts = await page.evaluate(() => (window as unknown as { __jade?: { handScreen: { id: number; x: number; y: number }[] } }).__jade?.handScreen ?? []);
  if (!pts.length) return false;
  const t = pts[pts.length - 1]!;
  await page.mouse.click(t.x, t.y);
  const btn = page.getByTestId('discard');
  try {
    await expect(btn).toBeEnabled({ timeout: 1500 });
  } catch {
    return false;
  }
  return btn.click({ timeout: 2000 }).then(
    () => true,
    () => false,
  );
}

/** Clicks if still present: buttons legitimately disappear when the server moves on. */
const tryClick = (p: Page, id: string) =>
  p
    .getByTestId(id)
    .click({ timeout: 2000 })
    .then(
      () => true,
      () => false,
    );

/** One decision for this player if any is pending. Returns true if it acted. */
async function step(p: Player): Promise<boolean> {
  const page = p.page;
  if (await visible(page, 'act-CLAIM_WIN')) return tryClick(page, 'act-CLAIM_WIN');
  if (await visible(page, 'act-PASS')) return tryClick(page, 'act-PASS');
  if (await visible(page, 'discard')) return discardFromScene(page);
  if (await visible(page, 'continue')) return tryClick(page, 'continue');
  return false;
}

test('four browsers play a complete match through the real server', async ({ browser }) => {
  const host = await openPlayer(browser, NAMES[0]!, '/?debug&quality=low');
  await host.page.getByTestId('create-room').click();
  const code = (await host.page.getByTestId('room-code').textContent())!.trim();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

  // The others arrive through the invite link.
  const guests: Player[] = [];
  for (const n of NAMES.slice(1)) guests.push(await openPlayer(browser, n, `/?room=${code}&debug&quality=low`));
  const players = [host, ...guests];
  for (const p of players) await expect(p.page.getByTestId('lobby')).toBeVisible();
  for (const p of players) await expect(p.page.getByTestId('seat-3')).toContainText(/Ann|Bo|Cy|Di/);

  for (const p of players) await p.page.getByTestId('ready').click();
  for (const p of players) await expect(p.page.getByTestId('scoreboard')).toBeVisible();

  let reloaded = false;
  const deadline = Date.now() + 200_000;
  while (!(await visible(host.page, 'match-result'))) {
    expect(Date.now(), 'match should finish').toBeLessThan(deadline);
    let acted = false;
    for (const p of players) acted = (await step(p)) || acted;

    // Mid-match refresh: the player must get the same seat back with a fresh snapshot.
    if (!reloaded && (await host.page.getByTestId('scoreboard').textContent())?.includes('hand 2')) {
      reloaded = true;
      const cy = players[2]!;
      await cy.page.reload();
      await expect(cy.page.getByTestId('scoreboard')).toBeVisible();
      await expect(cy.page.getByTestId('scoreboard')).toContainText('hand 2');
    }
    if (!acted) await host.page.waitForTimeout(250);
  }
  expect(reloaded).toBe(true);

  for (const p of players) {
    await expect(p.page.getByTestId('match-result')).toBeVisible();
    await expect(p.page.getByTestId('match-result')).toContainText('Match complete');
  }
  const totals = await host.page.getByTestId('match-result').locator('li b').allTextContents();
  expect(totals.map(Number).reduce((a, b) => a + b, 0)).toBe(0);
  await host.page.screenshot({ path: 'test-results/e2e-match-result.png' });

  // No frame may carry the wall, the RNG seed, claim internals or a session token hash.
  for (const p of players) {
    for (const f of p.frames) expect(f, `${p.name} received hidden data`).not.toMatch(/"(wall|wallOrder|seed|options|responses|eligible|privateTo|tokenHash)":/);
  }
  for (const p of players) await p.context.close();
});
