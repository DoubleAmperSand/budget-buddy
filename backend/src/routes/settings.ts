import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';

const router = Router();
const prisma = new PrismaClient();

const AKAHU_BASE = 'https://api.akahu.io/v1';

// ─── DB helpers ───────────────────────────────────────────────────────────────

async function getSetting(key: string): Promise<string | null> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

async function setSetting(key: string, value: string): Promise<void> {
  await prisma.appSetting.upsert({
    where:  { key },
    update: { value },
    create: { key, value },
  });
}

async function deleteSetting(key: string): Promise<void> {
  await prisma.appSetting.deleteMany({ where: { key } });
}

// ─── Connection test ──────────────────────────────────────────────────────────

interface TestResult {
  success: boolean;
  accountCount?: number;
  error?: string;
}

async function testAkahuConnection(appToken: string, userToken: string): Promise<TestResult> {
  try {
    const resp = await fetch(`${AKAHU_BASE}/accounts`, {
      headers: {
        'Authorization': `Bearer ${userToken}`,
        'X-Akahu-Id': appToken,
      },
    });

    if (resp.status === 401 || resp.status === 403) {
      return { success: false, error: 'Invalid tokens — check your App Token and User Token.' };
    }

    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      return { success: false, error: `Akahu returned ${resp.status}: ${text.slice(0, 120)}` };
    }

    const data = await resp.json() as { items?: unknown[] };
    return { success: true, accountCount: data.items?.length ?? 0 };
  } catch (err) {
    return { success: false, error: `Network error: ${(err as Error).message}` };
  }
}

// Mask a token for display: show first 16 chars + "..." + last 4
function maskToken(token: string): string {
  if (!token) return '';
  if (token.length <= 20) return '●'.repeat(token.length);
  return token.slice(0, 16) + '…' + token.slice(-4);
}

// ─── GET /api/settings/akahu ──────────────────────────────────────────────────
// Returns the current configuration status (tokens masked, never raw).
router.get('/akahu', async (_req: Request, res: Response) => {
  try {
    // DB takes priority over env vars
    const dbAppToken  = await getSetting('AKAHU_APP_TOKEN');
    const dbUserToken = await getSetting('AKAHU_USER_TOKEN');
    const appToken    = dbAppToken  ?? process.env.AKAHU_APP_TOKEN  ?? '';
    const userToken   = dbUserToken ?? process.env.AKAHU_USER_TOKEN ?? '';

    const status        = await getSetting('AKAHU_STATUS')         ?? 'unconfigured';
    const lastConnected = await getSetting('AKAHU_LAST_CONNECTED');
    const lastError     = await getSetting('AKAHU_LAST_ERROR');
    const accountCount  = await getSetting('AKAHU_ACCOUNT_COUNT');

    res.json({
      appTokenConfigured:  !!appToken,
      userTokenConfigured: !!userToken,
      appTokenMasked:      maskToken(appToken),
      userTokenMasked:     maskToken(userToken),
      status,         // 'connected' | 'disconnected' | 'unconfigured'
      lastConnected,
      lastError,
      accountCount: accountCount ? parseInt(accountCount) : null,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ─── POST /api/settings/akahu ─────────────────────────────────────────────────
// Save new credentials and immediately test the connection.
// Omit a field (or send empty string) to keep the existing value.
router.post('/akahu', async (req: Request, res: Response) => {
  try {
    const { appToken: newApp, userToken: newUser } = req.body as {
      appToken?: string;
      userToken?: string;
    };

    // Only update if a non-empty value was provided
    if (newApp?.trim())  await setSetting('AKAHU_APP_TOKEN',  newApp.trim());
    if (newUser?.trim()) await setSetting('AKAHU_USER_TOKEN', newUser.trim());

    // Resolve the tokens we'll actually test (DB → env fallback)
    const appToken  = (await getSetting('AKAHU_APP_TOKEN'))  ?? process.env.AKAHU_APP_TOKEN  ?? '';
    const userToken = (await getSetting('AKAHU_USER_TOKEN')) ?? process.env.AKAHU_USER_TOKEN ?? '';

    if (!appToken || !userToken) {
      return res.status(400).json({
        success: false,
        error: 'Both App Token and User Token are required.',
      });
    }

    const result = await testAkahuConnection(appToken, userToken);

    // Persist status
    await setSetting('AKAHU_STATUS', result.success ? 'connected' : 'disconnected');
    if (result.success) {
      await setSetting('AKAHU_LAST_CONNECTED', new Date().toISOString());
      await setSetting('AKAHU_ACCOUNT_COUNT',  String(result.accountCount ?? 0));
      await deleteSetting('AKAHU_LAST_ERROR');
    } else {
      await setSetting('AKAHU_LAST_ERROR', result.error ?? 'Unknown error');
    }

    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message });
  }
});

// ─── POST /api/settings/akahu/test ───────────────────────────────────────────
// Re-test with the currently saved credentials (the "Reconnect" button).
router.post('/akahu/test', async (_req: Request, res: Response) => {
  try {
    const appToken  = (await getSetting('AKAHU_APP_TOKEN'))  ?? process.env.AKAHU_APP_TOKEN  ?? '';
    const userToken = (await getSetting('AKAHU_USER_TOKEN')) ?? process.env.AKAHU_USER_TOKEN ?? '';

    if (!appToken || !userToken) {
      return res.status(400).json({
        success: false,
        error: 'No credentials saved yet.',
      });
    }

    const result = await testAkahuConnection(appToken, userToken);

    await setSetting('AKAHU_STATUS', result.success ? 'connected' : 'disconnected');
    if (result.success) {
      await setSetting('AKAHU_LAST_CONNECTED', new Date().toISOString());
      await setSetting('AKAHU_ACCOUNT_COUNT',  String(result.accountCount ?? 0));
      await deleteSetting('AKAHU_LAST_ERROR');
    } else {
      await setSetting('AKAHU_LAST_ERROR', result.error ?? 'Unknown error');
    }

    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message });
  }
});

// ─── GET /api/settings/sync-schedule ─────────────────────────────────────────
router.get('/sync-schedule', async (_req: Request, res: Response) => {
  try {
    const enabled = (await getSetting('AKAHU_DAILY_SYNC_ENABLED')) ?? 'false';
    const hour    = (await getSetting('AKAHU_SYNC_HOUR'))          ?? '6';
    const lastRun = await getSetting('AKAHU_LAST_AUTO_SYNC');
    const lastErr = await getSetting('AKAHU_LAST_AUTO_SYNC_ERROR');
    res.json({ enabled: enabled === 'true', hour: parseInt(hour), lastRun, lastError: lastErr });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ─── POST /api/settings/sync-schedule ────────────────────────────────────────
router.post('/sync-schedule', async (req: Request, res: Response) => {
  try {
    const { enabled, hour } = req.body as { enabled: boolean; hour: number };
    await setSetting('AKAHU_DAILY_SYNC_ENABLED', enabled ? 'true' : 'false');
    if (hour >= 0 && hour <= 23) {
      await setSetting('AKAHU_SYNC_HOUR', String(hour));
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

export { router as settingsRouter };
// also export helpers so other modules can reuse them
export { getSetting, setSetting, deleteSetting };
