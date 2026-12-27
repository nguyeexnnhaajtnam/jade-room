import { io } from 'socket.io-client';
import type { Ack, GameUpdate } from '@jade/game-protocol';
import { DRAW_AFTER_DISCARD_MS, DRAW_MS } from '../stores/visualStore';
import { useNetStore } from './netStore';

/** Bots wait until their draw has been seen (discard shown, then tile drawn) before discarding. */
const BOT_DISCARD_WAIT_MS = DRAW_AFTER_DISCARD_MS + DRAW_MS;
const BOT_REPLY_WAIT_MS = 600;

type BotSocket = ReturnType<typeof io>;

function request(bot: BotSocket, event: string, payload: unknown): Promise<Ack<unknown>> {
  return bot.timeout(8000).emitWithAck(event, payload);
}

function driveBot(bot: BotSocket): () => void {
  let latest: GameUpdate | undefined;
  let lastAction: string | undefined;
  let changedAt = 0;
  const accept = (update: GameUpdate) => {
    if (update.matchId !== latest?.matchId || update.view.version !== latest.view.version) changedAt = performance.now();
    latest = update;
  };
  bot.on('game:update', accept);
  bot.on('game:snapshot', accept);
  const timer = window.setInterval(async () => {
    if (!bot.connected || !latest) return;
    const { view, matchId } = latest;
    const win = view.legal.find((action) => action.type === 'CLAIM_WIN');
    const discard = view.legal.find((action) => action.type === 'DISCARD_TILE');
    const pass = view.legal.find((action) => action.type === 'PASS');
    const choice = win ?? discard ?? pass;
    const continuing = view.phase.type === 'handSettled';
    if (!choice && !continuing) return;
    if (performance.now() - changedAt < (choice?.type === 'DISCARD_TILE' ? BOT_DISCARD_WAIT_MS : BOT_REPLY_WAIT_MS)) return;
    const key = continuing ? `${matchId}:continue:${view.handNumber}` : `${matchId}:${view.version}`;
    if (lastAction === key) return;
    lastAction = key;
    try {
      if (continuing) await request(bot, 'game:continue', {});
      else if (choice) {
        await request(bot, 'game:action', {
          matchId,
          expectedStateVersion: view.version,
          actionId: crypto.randomUUID(),
          actionType: choice.type,
          actionPayload: choice.type === 'DISCARD_TILE' ? { tile: choice.tiles.at(-1) } : {},
        });
      }
    } catch {
      if (lastAction === key) lastAction = undefined;
    }
  }, 150);
  return () => {
    window.clearInterval(timer);
    bot.disconnect();
  };
}

export async function startLocalPractice(): Promise<void> {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || import.meta.env.VITE_SERVER_URL) return;
  const net = useNetStore.getState();
  if (net.room || !await net.createRoom({ rounds: 1, claimTimeoutMs: 8000 })) return;
  const roomCode = useNetStore.getState().room?.code;
  if (!roomCode) return;
  const bots = ['Bot East', 'Bot Jade', 'Bot Bamboo'].map((name) => io({
    auth: { name },
    autoConnect: false,
    reconnection: false,
  }));
  const disposers = bots.map(driveBot);
  const onRoomChange = useNetStore.subscribe((state) => {
    if (state.room?.code !== roomCode) stop();
  });
  function stop() {
    onRoomChange();
    for (const dispose of disposers) dispose();
  }
  try {
    await Promise.all(bots.map(async (bot) => {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('Bot connection timed out.')), 8000);
        bot.once('session:info', () => { window.clearTimeout(timeout); resolve(); });
        bot.once('connect_error', (error) => { window.clearTimeout(timeout); reject(error); });
        bot.connect();
      });
      const joined = await request(bot, 'room:join', { code: roomCode });
      if (!joined.ok) throw new Error(joined.error.message);
      const ready = await request(bot, 'room:ready', { ready: true });
      if (!ready.ok) throw new Error(ready.error.message);
    }));
    if (useNetStore.getState().room?.code === roomCode && !await net.setReady(true)) {
      throw new Error('Could not start the practice match.');
    }
  } catch (error) {
    stop();
    if (useNetStore.getState().room?.code === roomCode) await net.leaveRoom();
    useNetStore.setState({ notice: error instanceof Error ? error.message : 'Could not start practice.' });
  }
}
