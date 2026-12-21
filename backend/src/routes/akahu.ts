import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { getSetting } from './settings';
import { getAccounts } from './accounts';
import { performSync, getAkahuHeaders } from '../services/akahuSync';

const router = Router();
const prisma = new PrismaClient();
const AKAHU_BASE = 'https://api.akahu.io/v1';

// ─── Shared fetch helper ──────────────────────────────────────────────────────

interface PagedResponse<T> { success: boolean; items: T[]; cursor?: { next?: string } }

async function akahuGet<T>(path: string, headers: Record<string, string>): Promise<PagedResponse<T>> {
  const resp = await fetch(`${AKAHU_BASE}${path}`, { headers });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`Akahu API ${resp.status}: ${body.slice(0, 200)}`);
  }
  return resp.json() as Promise<PagedResponse<T>>;
}

// ─── GET /api/akahu/status ────────────────────────────────────────────────────
router.get('/status', async (_req: Request, res: Response) => {
  const dbApp  = await getSetting('AKAHU_APP_TOKEN');
  const dbUser = await getSetting('AKAHU_USER_TOKEN');
  const configured = !!(
    (dbApp  ?? process.env.AKAHU_APP_TOKEN) &&
    (dbUser ?? process.env.AKAHU_USER_TOKEN)
  );
  res.json({ configured });
});

// ─── GET /api/akahu/accounts ──────────────────────────────────────────────────
// Fetches live accounts from Akahu, upserts to DB (preserving mapping),
// stores bank logo URLs, returns DB records.
router.get('/accounts', async (_req: Request, res: Response) => {
  try {
    const headers = await getAkahuHeaders();

    const data = await akahuGet<{
      _id:                string;
      name:               string;
      status?:            string;
      type?:              string;
      formatted_account?: string;
      connection?: {
        name?: string;
        logo?: string;
      };
    }>('/accounts', headers);

    const active = data.items.filter(a => a.status !== 'INACTIVE');

    for (const acc of active) {
      await prisma.akahuAccount.upsert({
        where:  { id: acc._id },
        update: {
          name:            acc.name,
          bankName:        acc.connection?.name ?? 'Unknown Bank',
          formattedAccount: acc.formatted_account ?? null,
          type:            acc.type ?? null,
          logoUrl:         acc.connection?.logo ?? null,
        },
        create: {
          id:              acc._id,
          name:            acc.name,
          bankName:        acc.connection?.name ?? 'Unknown Bank',
          formattedAccount: acc.formatted_account ?? null,
          type:            acc.type ?? null,
          logoUrl:         acc.connection?.logo ?? null,
        },
      });
    }

    const dbAccounts = await prisma.akahuAccount.findMany({
      orderBy: [{ bankName: 'asc' }, { name: 'asc' }],
    });

    res.json({ configured: true, accounts: dbAccounts });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'AKAHU_NOT_CONFIGURED') {
      return res.json({ configured: false, accounts: [] });
    }
    console.error('Akahu accounts error:', err);
    res.status(500).json({ error: msg });
  }
});

// ─── POST /api/akahu/accounts/:id/map ────────────────────────────────────────
router.post('/accounts/:id/map', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const { budgetAccount } = req.body as { budgetAccount: string | null };

    if (budgetAccount !== null) {
      const accounts = await getAccounts();
      if (!accounts.some(a => a.id === budgetAccount)) {
        return res.status(400).json({ error: 'Invalid budgetAccount value' });
      }
    }

    const updated = await prisma.akahuAccount.update({
      where: { id },
      data:  { budgetAccount },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ─── POST /api/akahu/sync ─────────────────────────────────────────────────────
router.post('/sync', async (req: Request, res: Response) => {
  try {
    const { accountId } = req.body as { accountId?: string };
    const result = await performSync(accountId);
    res.json(result);
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'AKAHU_NOT_CONFIGURED') {
      return res.status(400).json({
        error: 'Akahu tokens not configured. Add them via Settings → Akahu Bank Connection.',
      });
    }
    if (msg.startsWith('No accounts mapped')) {
      return res.status(400).json({ error: msg });
    }
    console.error('Akahu sync error:', err);
    res.status(500).json({ error: msg });
  }
});

export { router as akahuRouter };
