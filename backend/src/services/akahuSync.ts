/**
 * akahuSync.ts
 * Core sync logic — called by the HTTP route AND the daily scheduler.
 */
import { PrismaClient } from '@prisma/client';
import { createHash } from 'crypto';
import { getSetting } from '../routes/settings';
import { autoReconcileTransactions } from './autoReconcile';

const prisma = new PrismaClient();
const AKAHU_BASE = 'https://api.akahu.io/v1';

// ─── Auth helpers ─────────────────────────────────────────────────────────────

export async function getAkahuHeaders(): Promise<Record<string, string>> {
  const appToken  = (await getSetting('AKAHU_APP_TOKEN'))  ?? process.env.AKAHU_APP_TOKEN  ?? '';
  const userToken = (await getSetting('AKAHU_USER_TOKEN')) ?? process.env.AKAHU_USER_TOKEN ?? '';
  if (!appToken || !userToken) throw new Error('AKAHU_NOT_CONFIGURED');
  return {
    'Authorization': `Bearer ${userToken}`,
    'X-Akahu-Id': appToken,
  };
}

async function akahuFetch<T>(
  path: string,
  headers: Record<string, string>,
  params?: Record<string, string>
): Promise<T> {
  const url = new URL(`${AKAHU_BASE}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }
  const resp = await fetch(url.toString(), { headers });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`Akahu ${resp.status}: ${body.slice(0, 200)}`);
  }
  return resp.json() as Promise<T>;
}

interface PagedResponse<T> {
  success: boolean;
  items: T[];
  cursor?: { next?: string };
}

async function akahuGetAll<T>(
  path: string,
  headers: Record<string, string>,
  params?: Record<string, string>
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await akahuFetch<PagedResponse<T>>(path, headers, {
      ...params,
      ...(cursor ? { cursor } : {}),
    });
    all.push(...page.items);
    cursor = page.cursor?.next;
  } while (cursor);
  return all;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Account types that support standard transaction history via /transactions
const TRANSACTION_TYPES = new Set(['CHECKING', 'SAVINGS', 'CREDITCARD']);

// ─── Akahu account shape (the bits we care about) ─────────────────────────────

interface AkahuAccountApi {
  _id: string;
  name: string;
  status?: string;
  connection?: { _id?: string; name?: string };
  refreshed?: {
    balance?:      string;
    meta?:         string;
    transactions?: string;
    party?:        string;
  };
}

async function fetchAkahuAccounts(headers: Record<string, string>): Promise<AkahuAccountApi[]> {
  const resp = await akahuFetch<PagedResponse<AkahuAccountApi>>('/accounts', headers);
  return resp.items;
}

// ─── Refreshing the bank connection ───────────────────────────────────────────
//
// This is the part that makes "Sync" mean what the user expects. GET
// /transactions only ever returns Akahu's *cached* copy of the bank data, and
// Akahu refreshes an official connection on its own schedule (roughly daily).
// Without an explicit POST /refresh, pressing Sync re-reads the same stale
// snapshot — transactions visible in internet banking simply aren't there yet,
// however many times you press it.
//
// POST /refresh is asynchronous: it returns {success:true} immediately and the
// data lands some seconds later. There is no completion event we can subscribe
// to on a personal app, so we poll GET /accounts and watch each account's
// `refreshed` timestamp move. Akahu applies a rest period (~15 min) between
// manual refreshes and answers 429 inside it — that is not an error, it means
// the cache is already as fresh as Akahu will make it.

const REFRESH_POLL_MS    = 4000;
const REFRESH_TIMEOUT_MS = 60_000;
const REST_PERIOD_MS     = 15 * 60_000; // Akahu's documented default between manual refreshes

export interface RefreshOutcome {
  /** A refresh was accepted by Akahu and we waited for it. */
  triggered: boolean;
  /** Akahu declined because one was requested very recently (429). */
  cooldown: boolean;
  /** We gave up waiting — some accounts never reported fresh data. */
  timedOut: boolean;
  waitedMs: number;
  /** Accounts whose data did not refresh in time (connection likely needs attention). */
  stale: { accountId: string; name: string; refreshedAt: string | null }[];
}

/**
 * Ask Akahu to re-read the bank, then wait until the accounts we're about to
 * sync report newer data. Never throws — a refresh problem must not stop us
 * importing whatever Akahu already has.
 *
 * @param watch  Akahu account IDs to wait on, and which `refreshed` field
 *               signals completion for each (transaction accounts advance
 *               `transactions`; balance-only accounts advance `balance`).
 */
async function refreshAndWait(
  headers: Record<string, string>,
  watchIn: { id: string; field: 'transactions' | 'balance' }[],
  singleAccountId?: string
): Promise<RefreshOutcome> {
  const idle: RefreshOutcome = {
    triggered: false, cooldown: false, timedOut: false, waitedMs: 0, stale: [],
  };
  let watch = watchIn;
  if (watch.length === 0) return idle;

  // Snapshot the "before" timestamps so we can tell a real refresh from a no-op.
  const before      = new Map<string, string | null>();
  const names       = new Map<string, string>();
  const connections = new Set<string>();
  const watched     = new Set(watch.map(w => w.id));
  try {
    for (const a of await fetchAkahuAccounts(headers)) {
      const field = watch.find(w => w.id === a._id)?.field ?? 'transactions';
      before.set(a._id, a.refreshed?.[field] ?? null);
      names.set(a._id, a.name);
      if (watched.has(a._id) && a.connection?._id) connections.add(a.connection._id);
    }
  } catch (err) {
    console.warn('[Akahu] Could not read account freshness:', (err as Error).message);
    return idle;
  }

  // Only wait on accounts Akahu still lists. A mapped account whose connection
  // was removed (e.g. an old card) will never report fresh data, and would
  // otherwise make every sync sit out the full timeout.
  watch = watch.filter(w => names.has(w.id));
  if (watch.length === 0) return idle;

  // Inside Akahu's rest period a manual refresh is accepted (200) but silently
  // ignored, so waiting would just burn the timeout. If everything was
  // refreshed in the last REST_PERIOD_MS, the cache is already current.
  const oldest = Math.max(...watch.map(w => {
    const t = before.get(w.id);
    return t ? Date.now() - new Date(t).getTime() : Infinity;
  }));
  if (oldest < REST_PERIOD_MS) {
    console.log('[Akahu] All accounts refreshed within the rest period — using cached data');
    return { ...idle, cooldown: true };
  }

  // Refresh each bank connection explicitly. Observed 2026-11-21: the global
  // POST /refresh refreshed some connections but left others untouched, while
  // POST /refresh/{connection} brought them current within ~10 seconds.
  // A single-account sync refreshes by account ID (covers its siblings too).
  const targets = singleAccountId ? [singleAccountId] : [...connections];
  if (targets.length === 0) targets.push(''); // unknown connections — fall back to global
  const statuses: number[] = [];
  for (const id of targets) {
    try {
      const resp = await fetch(`${AKAHU_BASE}/refresh${id ? `/${id}` : ''}`, { method: 'POST', headers });
      statuses.push(resp.status);
    } catch (err) {
      console.warn('[Akahu] Refresh request failed:', (err as Error).message);
    }
  }

  const accepted = statuses.some(s => s >= 200 && s < 300);
  if (!accepted && statuses.includes(429)) {
    console.log('[Akahu] Refresh skipped — Akahu is inside its rest period');
    return { ...idle, cooldown: true };
  }
  if (!accepted) {
    console.warn(`[Akahu] Refresh not accepted (${statuses.join(',') || 'no response'}) — syncing cached data`);
    return idle;
  }

  const started = Date.now();
  const waiting = new Map(watch.map(w => [w.id, w.field] as const));

  while (waiting.size > 0 && Date.now() - started < REFRESH_TIMEOUT_MS) {
    await sleep(REFRESH_POLL_MS);
    let accounts: AkahuAccountApi[];
    try {
      accounts = await fetchAkahuAccounts(headers);
    } catch {
      continue; // transient — keep waiting
    }
    for (const a of accounts) {
      const field = waiting.get(a._id);
      if (!field) continue;
      const now = a.refreshed?.[field] ?? null;
      if (now && now !== before.get(a._id)) waiting.delete(a._id);
    }
  }

  const waitedMs = Date.now() - started;
  const stale = [...waiting.keys()].map(id => ({
    accountId:   id,
    name:        names.get(id) ?? id,
    refreshedAt: before.get(id) ?? null,
  }));

  if (stale.length > 0) {
    console.warn(`[Akahu] ${stale.length} account(s) did not refresh in ${Math.round(waitedMs / 1000)}s:`,
      stale.map(s => s.name).join(', '));
  } else {
    console.log(`[Akahu] Refresh completed in ${Math.round(waitedMs / 1000)}s`);
  }

  return { triggered: true, cooldown: false, timedOut: stale.length > 0, waitedMs, stale };
}

// ─── Transaction shapes ───────────────────────────────────────────────────────

interface AkahuTx {
  _id:         string;
  _account:    string;
  date:        string;
  description: string;
  amount:      number;
  type?:       string;
  meta?: {
    particulars?: string;
    code?:        string;
    reference?:   string;
    logo?:        string;
  };
  merchant?: {
    name?:    string;
    website?: string;
  };
}

/**
 * Pending transactions have no `_id` — Akahu says they are "not stable (eg. the
 * date or description may change)". We therefore key them on their content so
 * the same pending item maps to the same row across syncs, and treat the whole
 * set as a mirror that is rebuilt every time.
 */
type AkahuPendingTx = Omit<AkahuTx, '_id'>;

function pendingKey(tx: AkahuPendingTx): string {
  const h = createHash('sha1')
    .update(`${tx._account}|${tx.date}|${tx.amount}|${tx.description}`)
    .digest('hex')
    .slice(0, 24);
  return `pending:${h}`;
}

// ─── Sync result shape ────────────────────────────────────────────────────────

export interface SyncResult {
  imported:        number;
  duplicates:      number;
  autoMatched:     number;
  needsReview:     number;
  balancesUpdated: number;
  /** Pending (unsettled) transactions currently mirrored from Akahu. */
  pendingTracked:  number;
  /** Pending rows that became settled this sync (kept, with any categorisation). */
  pendingSettled:  number;
  refresh:         RefreshOutcome;
  /** Active Akahu accounts with no budget account — their transactions never import. */
  unmapped:        { accountId: string; name: string; bankName: string }[];
  accounts: { accountId: string; name: string; imported: number; duplicates: number; balance?: number }[];
}

// ─── Main sync function ───────────────────────────────────────────────────────

export async function performSync(accountId?: string): Promise<SyncResult> {
  const headers = await getAkahuHeaders();

  // Load accounts to sync (all mapped, or just one)
  const accountsToSync = await prisma.akahuAccount.findMany({
    where: {
      budgetAccount: { not: null },
      ...(accountId ? { id: accountId } : {}),
    },
  });

  if (accountsToSync.length === 0) {
    throw new Error(
      accountId
        ? 'Account not found or not mapped to a budget account'
        : 'No accounts mapped — set a budget account for each Akahu account first'
    );
  }

  // Split: transaction accounts use /transactions; others (KiwiSaver, investment) use balance sync
  const txAccounts      = accountsToSync.filter(a => TRANSACTION_TYPES.has(a.type ?? ''));
  const balanceAccounts = accountsToSync.filter(a => !TRANSACTION_TYPES.has(a.type ?? ''));

  // Pull fresh data out of the bank BEFORE reading anything. Without this the
  // sync just re-reads a cache that can be a day old.
  const refresh = await refreshAndWait(
    headers,
    [
      ...txAccounts.map(a      => ({ id: a.id, field: 'transactions' as const })),
      ...balanceAccounts.map(a => ({ id: a.id, field: 'balance'      as const })),
    ],
    accountId
  );

  // Accounts Akahu knows about that will never import because nothing is mapped.
  const unmapped = (await prisma.akahuAccount.findMany({
    where:  { budgetAccount: null },
    select: { id: true, name: true, bankName: true },
    orderBy: [{ bankName: 'asc' }, { name: 'asc' }],
  })).map(a => ({ accountId: a.id, name: a.name, bankName: a.bankName }));

  const now = new Date();

  let totalImported   = 0;
  let totalDuplicates = 0;
  let balancesUpdated = 0;
  let pendingSettled  = 0;
  const accountResults: SyncResult['accounts'] = [];
  const allNewTxIds: number[] = [];

  // ── Balance sync (KiwiSaver, investment, etc.) ───────────────────────────────
  for (const account of balanceAccounts) {
    try {
      const resp = await akahuFetch<{ success: boolean; item: { balance?: { current?: number | null } } }>(
        `/accounts/${account.id}`, headers
      );
      const balance = resp.item?.balance?.current ?? null;
      if (balance !== null) {
        await prisma.akahuAccount.update({
          where: { id: account.id },
          data:  { balance, balanceUpdatedAt: now, lastSyncedAt: now },
        });
        balancesUpdated++;
        accountResults.push({ accountId: account.id, name: account.name, imported: 0, duplicates: 0, balance });
      } else {
        accountResults.push({ accountId: account.id, name: account.name, imported: 0, duplicates: 0 });
      }
    } catch {
      accountResults.push({ accountId: account.id, name: account.name, imported: 0, duplicates: 0 });
    }
  }

  // ── Transaction sync (checking, savings, credit card) ────────────────────────
  if (txAccounts.length === 0) {
    return {
      imported: 0, duplicates: 0, autoMatched: 0, needsReview: 0, balancesUpdated,
      pendingTracked: 0, pendingSettled: 0, refresh, unmapped, accounts: accountResults,
    };
  }

  // Credit cards and banks often post/settle transactions days after they occur.
  // Akahu adds these retroactively with new IDs, so a narrow window misses them.
  // Fix: never-synced accounts get a 365-day backfill; established accounts always
  // look back 60 days so late-settling transactions are never permanently missed.
  // The externalId dedup prevents re-importing anything we already have.
  const neverSynced = txAccounts.filter(a => !a.lastSyncedAt);
  const hasNeverSynced = neverSynced.length > 0;

  const start = hasNeverSynced
    ? new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000)
    : new Date(now.getTime() - 60  * 24 * 60 * 60 * 1000);

  // Fetch all settled transactions from Akahu (single paginated call)
  const allTxns = await akahuGetAll<AkahuTx>('/transactions', headers, {
    start: start.toISOString(),
    end:   now.toISOString(),
  });

  // Pending transactions live on a separate endpoint and are NOT included above.
  // These are the ones already visible in internet banking but not yet settled.
  let allPending: AkahuPendingTx[] = [];
  try {
    const resp = await akahuFetch<PagedResponse<AkahuPendingTx>>('/transactions/pending', headers);
    allPending = resp.items ?? [];
  } catch (err) {
    console.warn('[Akahu] Could not read pending transactions:', (err as Error).message);
  }

  // Group by account
  const txnsByAccount = new Map<string, AkahuTx[]>();
  for (const tx of allTxns) {
    const list = txnsByAccount.get(tx._account) ?? [];
    list.push(tx);
    txnsByAccount.set(tx._account, list);
  }

  const pendingByAccount = new Map<string, AkahuPendingTx[]>();
  for (const tx of allPending) {
    const list = pendingByAccount.get(tx._account) ?? [];
    list.push(tx);
    pendingByAccount.set(tx._account, list);
  }

  let pendingTracked = 0;

  for (const account of txAccounts) {
    const budgetAccount = account.budgetAccount!;
    const txns = txnsByAccount.get(account.id) ?? [];

    // Rows we previously mirrored from the pending feed for this account.
    const pendingRows = await prisma.transaction.findMany({
      where:  { account: budgetAccount, pending: true },
      select: { id: true, externalId: true, date: true, amount: true },
    });

    // ── Settled transactions ────────────────────────────────────────────────
    let imported = 0;
    let dupCount = 0;

    if (txns.length > 0) {
      // Bulk dedup check — by externalId
      const ids = txns.map(t => t._id);
      const existing = await prisma.transaction.findMany({
        where:  { externalId: { in: ids } },
        select: { externalId: true },
      });
      const existingIds = new Set(existing.map(e => e.externalId));

      // Also dedup by fingerprint against manually-imported transactions (which have no externalId)
      // This prevents re-importing transactions that were already manually imported via OFX/Excel
      const manualExisting = await prisma.transaction.findMany({
        where: { account: budgetAccount, externalId: null },
        select: { date: true, amount: true, description: true },
      });
      const fingerprintSet = new Set(
        manualExisting.map(t => {
          const day = new Date(t.date).toISOString().slice(0, 10);
          return `${day}|${t.amount}|${t.description.slice(0, 50).toLowerCase()}`;
        })
      );

      const newTxns = txns.filter(t => {
        if (existingIds.has(t._id)) return false;
        const day = new Date(t.date).toISOString().slice(0, 10);
        // Check raw description fingerprint
        const rawFp = `${day}|${t.amount}|${t.description.slice(0, 50).toLowerCase()}`;
        if (fingerprintSet.has(rawFp)) return false;
        // Also check enriched merchant name fingerprint (Akahu may use merchant.name as description)
        if (t.merchant?.name) {
          const enrichedFp = `${day}|${t.amount}|${t.merchant.name.slice(0, 50).toLowerCase()}`;
          if (fingerprintSet.has(enrichedFp)) return false;
        }
        return true;
      });
      dupCount = txns.length - newTxns.length;

      // A pending row whose transaction has now settled must be UPDATED, not
      // re-inserted, or the user sees it twice and loses any categorisation
      // they already did. Pending items carry no stable ID, so match on amount
      // and a nearby date — the description is exactly what the bank rewrites
      // on settlement, so it cannot be part of the key.
      const claimable = pendingRows.slice();
      const claimed   = new Map<string, { id: number }>();   // settled _id -> pending row
      for (const tx of newTxns) {
        const txDate = new Date(tx.date).getTime();
        let bestIdx = -1;
        let bestGap = Infinity;
        for (let i = 0; i < claimable.length; i++) {
          const row = claimable[i];
          if (row.amount !== tx.amount) continue;
          const gap = Math.abs(new Date(row.date).getTime() - txDate);
          if (gap <= 6 * 24 * 60 * 60 * 1000 && gap < bestGap) {
            bestGap = gap;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          claimed.set(tx._id, { id: claimable[bestIdx].id });
          claimable.splice(bestIdx, 1);
        }
      }

      const toCreate = newTxns.filter(t => !claimed.has(t._id));

      // Promote the settled ones in place — keeps id, reconciliation, notes.
      for (const tx of newTxns) {
        const row = claimed.get(tx._id);
        if (!row) continue;
        await prisma.transaction.update({
          where: { id: row.id },
          data: {
            externalId:  tx._id,
            pending:     false,
            date:        new Date(tx.date),
            amount:      tx.amount,
            description: tx.merchant?.name ?? tx.description,
            reference:   tx.meta?.particulars ?? null,
            memo:        tx.meta?.reference   ?? null,
            logoUrl:     tx.meta?.logo        ?? null,
          },
        });
        pendingSettled++;
        allNewTxIds.push(row.id);   // auto-reconcile skips it if already categorised
      }

      if (toCreate.length > 0) {
        const dateStr = now.toISOString().slice(0, 10);
        const importRecord = await prisma.transactionImport.create({
          data: {
            filename:   `Akahu sync — ${account.name} — ${dateStr}`,
            account:    budgetAccount,
            fileFormat: 'akahu',
          },
        });

        const created = await prisma.$transaction(
          toCreate.map(tx =>
            prisma.transaction.create({
              data: {
                externalId:  tx._id,
                date:        new Date(tx.date),
                amount:      tx.amount,
                description: tx.merchant?.name ?? tx.description,
                reference:   tx.meta?.particulars ?? null,
                memo:        tx.meta?.reference   ?? null,
                logoUrl:     tx.meta?.logo        ?? null,
                account:     budgetAccount,
                importId:    importRecord.id,
              },
            })
          )
        );

        allNewTxIds.push(...created.map(t => t.id));
      }

      imported = newTxns.length;
    }

    // ── Pending transactions ────────────────────────────────────────────────
    // Treat the pending feed as a mirror: anything we hold that Akahu no longer
    // lists has either settled (claimed above) or been withdrawn by the bank.
    const livePending = pendingByAccount.get(account.id) ?? [];
    const liveKeys    = new Set(livePending.map(pendingKey));

    const stillPending = await prisma.transaction.findMany({
      where:  { account: budgetAccount, pending: true },
      select: { id: true, externalId: true },
    });
    const orphans = stillPending.filter(r => !r.externalId || !liveKeys.has(r.externalId));
    if (orphans.length > 0) {
      await prisma.transaction.deleteMany({ where: { id: { in: orphans.map(o => o.id) } } });
    }

    const heldKeys = new Set(stillPending.map(r => r.externalId).filter(Boolean) as string[]);
    const newPending = livePending.filter(t => !heldKeys.has(pendingKey(t)));

    if (newPending.length > 0) {
      // One long-lived import record per account — pending rows churn, so we
      // don't want a new TransactionImport every single sync.
      const label = `Akahu pending — ${account.name}`;
      const importRecord =
        (await prisma.transactionImport.findFirst({ where: { filename: label, account: budgetAccount } }))
        ?? (await prisma.transactionImport.create({
          data: { filename: label, account: budgetAccount, fileFormat: 'akahu-pending' },
        }));

      const created = await prisma.$transaction(
        newPending.map(tx =>
          prisma.transaction.create({
            data: {
              externalId:  pendingKey(tx),
              pending:     true,
              date:        new Date(tx.date),
              amount:      tx.amount,
              description: tx.merchant?.name ?? tx.description,
              reference:   tx.meta?.particulars ?? null,
              memo:        tx.meta?.reference   ?? null,
              logoUrl:     tx.meta?.logo        ?? null,
              account:     budgetAccount,
              importId:    importRecord.id,
            },
          })
        )
      );
      allNewTxIds.push(...created.map(t => t.id));
    }

    pendingTracked += livePending.length;

    // Update last sync time
    await prisma.akahuAccount.update({
      where: { id: account.id },
      data:  { lastSyncedAt: now },
    });

    totalImported   += imported;
    totalDuplicates += dupCount;
    accountResults.push({
      accountId:  account.id,
      name:       account.name,
      imported,
      duplicates: dupCount,
    });
  }

  // Auto-reconcile new transactions
  let autoMatched = 0;
  let needsReview = 0;
  if (allNewTxIds.length > 0) {
    const r = await autoReconcileTransactions(allNewTxIds);
    autoMatched = r.matched;
    needsReview = r.unmatched;
  }

  return {
    imported: totalImported,
    duplicates: totalDuplicates,
    autoMatched,
    needsReview,
    balancesUpdated,
    pendingTracked,
    pendingSettled,
    refresh,
    unmapped,
    accounts: accountResults,
  };
}
