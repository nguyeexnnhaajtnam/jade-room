/**
 * Four real browsers (isolated contexts = separate guest sessions) create and join a room
 * through the UI, ready up, and play a complete one-round match by clicking tiles and the
 * server-provided action buttons. One player reloads mid-match and must get their seat back.
 * Every WebSocket frame a client receives is checked for hidden-information leaks.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { MatchDiagnostics, traceActions, type StepOutcome } from './diagnostics';

const NAMES = ['Ann', 'Bo', 'Cy', 'Di'];

async function openPlayer(browser: Browser, name: string, path: string) {
  const context = await browser.newContext();
  await context.addInitScript((n) => localStorage.setItem('jade.name.v1', n), name);
  const page = await context.newPage();
  const frames: string[] = [];
  const errors: string[] = [];
  page.on('websocket', (ws) => ws.on('framereceived', (f) => frames.push(typeof f.payload === 'string' ? f.payload : f.payload.toString())));
  page.on('pageerror', (e) => {
    errors.push(`pageerror: ${e.message}`);
    console.log(`[${name}] page error:`, e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`.slice(0, 300));
  });
  const trace = traceActions(page);
  await page.goto(path);
  return { name, page, frames, context, errors, trace };
}

type Player = Awaited<ReturnType<typeof openPlayer>>;

const visible = (p: Page, id: string) => p.getByTestId(id).isVisible().catch(() => false);

/** Clicks the right-most tile of the own hand in the 3D scene, then the Discard button. */
async function discardFromScene(page: Page): Promise<StepOutcome> {
  const pts = await page.evaluate(() => (window as unknown as { __jade?: { handScreen: { id: number; x: number; y: number }[] } }).__jade?.handScreen ?? []);
  if (!pts.length) return 'discard:noHandTilesOnScreen';
  const t = pts[pts.length - 1]!;
  await page.mouse.click(t.x, t.y);
  const btn = page.getByTestId('discard');
  try {
    await expect(btn).toBeEnabled({ timeout: 1500 });
  } catch {
    return 'discard:buttonNotEnabled';
  }
  return btn.click({ timeout: 2000 }).then(
    () => 'discard' as const,
    () => 'discard:clickFailed' as const,
  );
}

/** Clicks if still present: buttons legitimately disappear when the server moves on. */
const tryClick = (p: Page, id: string, ok: StepOutcome): Promise<StepOutcome> =>
  p
    .getByTestId(id)
    .click({ timeout: 2000 })
    .then(
      () => ok,
      () => 'click:failed' as const,
    );

const ACTED: ReadonlySet<StepOutcome> = new Set(['claimWin', 'pass', 'discard', 'continue']);

/**
 * The player's legal actions, read once from the client's own state, so one decision never mixes
 * two server versions. (Phase 03A.1: checking the buttons one by one raced with incoming updates.
 * A player whose update arrived between the "win?" and "discard?" checks discarded a winning
 * tile, the deterministic match went off-script and ran past the 200 s budget.)
 */
async function legalNow(page: Page): Promise<string[] | null> {
  return page.evaluate(() => {
    const j = (window as unknown as { __jade?: { net: { getState(): { update: { view: { legal: { type: string }[] } } | null } } } }).__jade;
    return j ? (j.net.getState().update?.view.legal.map((l) => l.type) ?? []) : null;
  });
}

/** One decision for this player if any is pending, and why it did or did not act. */
async function step(p: Player): Promise<StepOutcome> {
  const page = p.page;
  const legal = await legalNow(page);
  if (legal === null) return 'noDebugHooks';
  if (legal.includes('CLAIM_WIN')) return tryClick(page, 'act-CLAIM_WIN', 'claimWin');
  if (legal.includes('PASS')) return tryClick(page, 'act-PASS', 'pass');
  if (legal.includes('DISCARD_TILE')) return discardFromScene(page);
  if (await visible(page, 'continue')) return tryClick(page, 'continue', 'continue');
  return 'idle';
}

test('four browsers play a complete match through the real server', async ({ browser }, info) => {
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

  const diag = new MatchDiagnostics(players);
  diag.note('all four ready; match loop starts');
  let reloaded = false;
  const deadline = Date.now() + 200_000;
  while (!(await visible(host.page, 'match-result'))) {
    await diag.sample();
    if (Date.now() >= deadline) await diag.report(info, 'match did not finish within 200 s');
    expect(Date.now(), 'match should finish').toBeLessThan(deadline);
    let acted = false;
    for (const p of players) {
      const o = await step(p);
      if (o !== 'idle') diag.count(p.name, o);
      acted = ACTED.has(o) || acted;
    }

    // Mid-match refresh: the player must get the same seat back with a fresh snapshot.
    if (!reloaded && (await host.page.getByTestId('scoreboard').textContent())?.includes('hand 2')) {
      reloaded = true;
      const cy = players[2]!;
      diag.note('reloading Cy');
      await cy.page.reload();
      await expect(cy.page.getByTestId('scoreboard')).toBeVisible();
      await expect(cy.page.getByTestId('scoreboard')).toContainText('hand 2');
      // The reload keeps every URL parameter (debug hooks, graphics preset), not just the room.
      expect(new URL(cy.page.url()).searchParams.has('debug'), 'reload keeps ?debug').toBe(true);
      expect(new URL(cy.page.url()).searchParams.get('quality')).toBe('low');
    }
    if (!acted) await host.page.waitForTimeout(250);
  }
  await diag.report(info, 'match finished');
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
