import { getSetting, setSetting, deleteSetting } from './routes/settings';
import { performSync } from './services/akahuSync';

// How often the heartbeat checks whether today's sync is due (ms)
const HEARTBEAT_MS = 5 * 60 * 1000; // every 5 minutes

let heartbeat: ReturnType<typeof setInterval> | null = null;
let syncInProgress = false;

/** Return the current date string (YYYY-MM-DD) in Pacific/Auckland timezone. */
function todayNZT(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
}

/** Return the current hour (0-23) in Pacific/Auckland timezone. */
function hourNZT(): number {
  return parseInt(
    new Date().toLocaleString('en-US', { timeZone: 'Pacific/Auckland', hour: 'numeric', hour12: false }),
    10,
  );
}

async function runScheduledSync() {
  const enabled = (await getSetting('AKAHU_DAILY_SYNC_ENABLED')) ?? 'false';
  if (enabled !== 'true') return;

  console.log('[Scheduler] Running daily Akahu sync…');
  try {
    const result = await performSync();
    const summary = `Imported ${result.imported}, matched ${result.autoMatched}, review ${result.needsReview}`;
    console.log(`[Scheduler] Done — ${summary}`);
    await setSetting('AKAHU_LAST_AUTO_SYNC', new Date().toISOString());
    await deleteSetting('AKAHU_LAST_AUTO_SYNC_ERROR');
  } catch (err) {
    const msg = (err as Error).message;
    console.error('[Scheduler] Sync failed:', msg);
    await setSetting('AKAHU_LAST_AUTO_SYNC_ERROR', msg);
  }
}

/**
 * Heartbeat: fires every HEARTBEAT_MS and runs the sync if:
 *   1. Sync is enabled
 *   2. Current NZT hour >= target hour
 *   3. Today's sync hasn't already completed (AKAHU_LAST_AUTO_SYNC is not today)
 *
 * This catches up after container sleeps, CPU throttling, or event-loop
 * delays that cause node-cron "missed execution" warnings.
 */
async function checkAndSync() {
  if (syncInProgress) return;
  try {
    const enabled = (await getSetting('AKAHU_DAILY_SYNC_ENABLED')) ?? 'false';
    if (enabled !== 'true') return;

    const targetHour = parseInt((await getSetting('AKAHU_SYNC_HOUR')) ?? '6', 10);
    const currentHour = hourNZT();
    if (currentHour < (isNaN(targetHour) ? 6 : targetHour)) return;

    const lastSync = await getSetting('AKAHU_LAST_AUTO_SYNC');
    const lastSyncDate = lastSync
      ? new Date(lastSync).toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' })
      : null;

    if (lastSyncDate === todayNZT()) return; // already synced today

    syncInProgress = true;
    await runScheduledSync();
  } catch (err) {
    console.error('[Scheduler] Heartbeat error:', (err as Error).message);
  } finally {
    syncInProgress = false;
  }
}

/** (Re)start the heartbeat. Safe to call multiple times. */
export async function restartScheduler() {
  if (heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }

  const targetHour = parseInt((await getSetting('AKAHU_SYNC_HOUR')) ?? '6', 10);
  console.log(
    `[Scheduler] Heartbeat started — will sync at ${isNaN(targetHour) ? 6 : targetHour}:00 NZT` +
    ` (checking every ${HEARTBEAT_MS / 60000} min)`,
  );

  // Run an immediate check on (re)start — catches up if the sync was due while the server was down
  checkAndSync().catch(() => {});

  heartbeat = setInterval(() => {
    checkAndSync().catch(() => {});
  }, HEARTBEAT_MS);
}

export async function startScheduler() {
  await restartScheduler();
}
