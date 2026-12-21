import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';

const router = Router();
const prisma = new PrismaClient();

// GET /api/reconciliation/pending - transactions needing review
// Returns: no reconciliation record OR reconciliation with status='unmatched'
router.get('/pending', async (req: Request, res: Response) => {
  try {
    const { account, year, month } = req.query;

    // Base filter: no reconciliation record, OR exists but unmatched
    const baseWhere = {
      OR: [
        { reconciliation: null },
        { reconciliation: { is: { status: 'unmatched' } } }
      ]
    };

    const andClauses: Record<string, unknown>[] = [baseWhere];

    if (account && account !== 'all') {
      andClauses.push({ account });
    }

    // Date filter is optional — if not provided, return ALL pending regardless of period
    if (year) {
      const y = parseInt(year as string);
      if (month) {
        const m = parseInt(month as string);
        andClauses.push({ date: { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) } });
      } else {
        andClauses.push({ date: { gte: new Date(y, 0, 1), lt: new Date(y + 1, 0, 1) } });
      }
    }

    const transactions = await prisma.transaction.findMany({
      where: { AND: andClauses },
      include: {
        import: true,
        reconciliation: true
      },
      orderBy: { date: 'desc' }
    });

    res.json(transactions);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch pending transactions' });
  }
});

// POST /api/reconciliation/match - manually match a transaction to a category
const matchSchema = z.object({
  transactionId: z.number(),
  categoryId: z.number().nullable(),
  status: z.enum(['matched', 'unmatched', 'ignored']),
  notes: z.string().optional()
});

router.post('/match', async (req: Request, res: Response) => {
  try {
    const parsed = matchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error });

    const { transactionId, categoryId, status, notes } = parsed.data;

    const rec = await prisma.transactionReconciliation.upsert({
      where: { transactionId },
      update: { categoryId, status, notes: notes ?? null },
      create: { transactionId, categoryId, status, notes: notes ?? null }
    });

    // If matched, learn the rule
    if (status === 'matched' && categoryId) {
      const tx = await prisma.transaction.findUnique({ where: { id: transactionId } });
      const cat = await prisma.budgetCategory.findUnique({ where: { id: categoryId } });

      if (tx && cat) {
        // Auto-create a rule based on the description
        const keyword = extractKeyword(tx.description);
        if (keyword) {
          await prisma.categoryRule.upsert({
            where: {
              id: -1 // force create
            },
            update: {},
            create: {
              pattern: keyword,
              patternType: 'contains',
              categoryName: cat.name,
              account: tx.account
            }
          }).catch(() => {
            // Rule might already exist, that's fine
          });
        }
      }
    }

    res.json(rec);
  } catch (err) {
    res.status(500).json({ error: 'Failed to match transaction' });
  }
});

// POST /api/reconciliation/bulk-match - match multiple transactions at once
router.post('/bulk-match', async (req: Request, res: Response) => {
  try {
    const { transactionIds, categoryId, status } = req.body as {
      transactionIds: number[];
      categoryId: number | null;
      status: string;
    };

    const results = await prisma.$transaction(
      transactionIds.map(txId =>
        prisma.transactionReconciliation.upsert({
          where: { transactionId: txId },
          update: { categoryId, status },
          create: { transactionId: txId, categoryId, status }
        })
      )
    );

    res.json({ updated: results.length });
  } catch (err) {
    res.status(500).json({ error: 'Failed to bulk match transactions' });
  }
});

// GET /api/reconciliation/category/:categoryId/transactions
// Returns matched transactions for a specific category, optionally filtered by year+month
router.get('/category/:categoryId/transactions', async (req: Request, res: Response) => {
  try {
    const categoryId = parseInt(req.params.categoryId as string);
    const { year, month } = req.query;

    const txnFilter: Record<string, unknown> = {};
    if (year) {
      const y = parseInt(year as string);
      if (month) {
        const m = parseInt(month as string);
        txnFilter.date = { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) };
      } else {
        txnFilter.date = { gte: new Date(y, 0, 1), lt: new Date(y + 1, 0, 1) };
      }
    }

    const recs = await prisma.transactionReconciliation.findMany({
      where: {
        categoryId,
        status: 'matched',
        ...(Object.keys(txnFilter).length > 0 ? { transaction: txnFilter } : {}),
      },
      include: { transaction: true },
      orderBy: { transaction: { date: 'desc' } },
    });

    res.json(recs.map(r => ({ ...r.transaction, notes: r.notes })));
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// GET /api/reconciliation/actuals/:year/:month - actual spending per category for a month
router.get('/actuals/:year/:month', async (req: Request, res: Response) => {
  try {
    const year = parseInt(req.params.year as string);
    const month = parseInt(req.params.month as string);

    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 1);

    const reconciled = await prisma.transactionReconciliation.findMany({
      where: {
        status: 'matched',
        transaction: {
          date: { gte: startDate, lt: endDate }
        }
      },
      include: {
        transaction: true,
        category: true
      }
    });

    // Group by category
    const actuals: Record<number, { categoryId: number; categoryName: string; account: string; total: number; count: number }> = {};

    for (const rec of reconciled) {
      if (!rec.categoryId || !rec.category) continue;
      if (!actuals[rec.categoryId]) {
        actuals[rec.categoryId] = {
          categoryId: rec.categoryId,
          categoryName: rec.category.name,
          account: rec.category.account,
          total: 0,
          count: 0
        };
      }
      actuals[rec.categoryId].total += Math.abs(rec.transaction.amount);
      actuals[rec.categoryId].count++;
    }

    res.json(Object.values(actuals));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch actuals' });
  }
});

// GET /api/reconciliation/transfer-candidates?transactionId=X
// Returns transactions from OTHER accounts that could be the other side of a transfer.
// Sorted: exact amount match first, then by date proximity. Excludes already-finalised records.
router.get('/transfer-candidates', async (req: Request, res: Response) => {
  try {
    const txId = parseInt(req.query.transactionId as string);
    if (isNaN(txId)) return res.status(400).json({ error: 'transactionId required' });

    const source = await prisma.transaction.findUnique({ where: { id: txId } });
    if (!source) return res.status(404).json({ error: 'Transaction not found' });

    const absAmount = Math.abs(source.amount);
    const tolerance = Math.max(1, absAmount * 0.05); // 5% tolerance, min $1

    // Date window: ±7 days
    const dateMin = new Date(source.date);
    dateMin.setDate(dateMin.getDate() - 7);
    const dateMax = new Date(source.date);
    dateMax.setDate(dateMax.getDate() + 7);

    // Find candidates: different account, similar amount, nearby date.
    // Include ignored transactions — credit card payments are often ignored before
    // being properly matched as transfers. Exclude only confirmed transfer pairs.
    const candidates = await prisma.transaction.findMany({
      where: {
        account: { not: source.account },
        date:    { gte: dateMin, lte: dateMax },
        NOT: { reconciliation: { is: { status: 'transfer' } } },
      },
      include: { reconciliation: true },
      orderBy: { date: 'asc' },
    });

    // Filter by amount tolerance and sort: exact match first, then by date gap
    const filtered = candidates
      .filter(t => Math.abs(Math.abs(t.amount) - absAmount) <= tolerance)
      .sort((a, b) => {
        const aDiff = Math.abs(Math.abs(a.amount) - absAmount);
        const bDiff = Math.abs(Math.abs(b.amount) - absAmount);
        if (aDiff !== bDiff) return aDiff - bDiff;
        const aDate = Math.abs(new Date(a.date).getTime() - source.date.getTime());
        const bDate = Math.abs(new Date(b.date).getTime() - source.date.getTime());
        return aDate - bDate;
      });

    res.json(filtered);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch transfer candidates' });
  }
});

// POST /api/reconciliation/transfer
// Links two transactions as the two sides of a transfer.
// Both get status='transfer' and point at each other via transferPairId.
router.post('/transfer', async (req: Request, res: Response) => {
  try {
    const { fromTransactionId, toTransactionId, notes } = req.body as {
      fromTransactionId: number;
      toTransactionId: number;
      notes?: string;
    };

    if (!fromTransactionId || !toTransactionId) {
      return res.status(400).json({ error: 'fromTransactionId and toTransactionId required' });
    }

    // Create/update both reconciliation records and link them
    const [fromRec, toRec] = await prisma.$transaction(async (tx) => {
      // Upsert the "from" side first (no pair link yet)
      const from = await tx.transactionReconciliation.upsert({
        where:  { transactionId: fromTransactionId },
        create: { transactionId: fromTransactionId, status: 'transfer', categoryId: null, notes: notes ?? null },
        update: { status: 'transfer', categoryId: null, transferPairId: null, notes: notes ?? null },
      });

      // Upsert the "to" side, pointing at the "from" record
      const to = await tx.transactionReconciliation.upsert({
        where:  { transactionId: toTransactionId },
        create: { transactionId: toTransactionId, status: 'transfer', categoryId: null, transferPairId: from.id, notes: notes ?? null },
        update: { status: 'transfer', categoryId: null, transferPairId: from.id, notes: notes ?? null },
      });

      // Update the "from" side to point back at "to"
      const fromUpdated = await tx.transactionReconciliation.update({
        where: { id: from.id },
        data:  { transferPairId: to.id },
      });

      return [fromUpdated, to];
    });

    res.json({ from: fromRec, to: toRec });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark transfer' });
  }
});

// POST /api/reconciliation/auto-detect-transfers
// Scans all transactions and auto-pairs obvious transfer matches.
// Both sides must have transfer-looking descriptions to avoid pairing real purchases.
router.post('/auto-detect-transfers', async (req: Request, res: Response) => {
  try {
    // Only consider unreconciled, unmatched, or ignored transactions.
    // Never touch transactions already matched to a budget category.
    const txns = await prisma.transaction.findMany({
      where: {
        OR: [
          { reconciliation: null },
          { reconciliation: { is: { status: 'unmatched' } } },
          { reconciliation: { is: { status: 'ignored'   } } },
        ],
      },
      include: { reconciliation: true },
      orderBy: { date: 'asc' },
    });

    const paired = new Set<number>();
    let matched = 0;

    for (const source of txns) {
      if (paired.has(source.id)) continue;
      if (!looksLikeTransfer(source.description)) continue;

      const absAmount = Math.abs(source.amount);
      const tolerance = Math.max(0.10, absAmount * 0.01); // 1% or 10c — tight to avoid false positives

      const dateMin = new Date(source.date); dateMin.setDate(dateMin.getDate() - 7);
      const dateMax = new Date(source.date); dateMax.setDate(dateMax.getDate() + 7);

      const candidates = txns.filter(t => {
        if (t.id === source.id || paired.has(t.id))  return false;
        if (t.account === source.account)             return false;
        if (Math.sign(t.amount) === Math.sign(source.amount)) return false;
        if (!looksLikeTransfer(t.description))       return false;
        if (Math.abs(Math.abs(t.amount) - absAmount) > tolerance) return false;
        const tDate = new Date(t.date).getTime();
        return tDate >= dateMin.getTime() && tDate <= dateMax.getTime();
      });

      if (candidates.length === 0) continue;

      const best = candidates.sort((a, b) => {
        const aDiff = Math.abs(Math.abs(a.amount) - absAmount);
        const bDiff = Math.abs(Math.abs(b.amount) - absAmount);
        if (aDiff !== bDiff) return aDiff - bDiff;
        return Math.abs(new Date(a.date).getTime() - source.date.getTime())
             - Math.abs(new Date(b.date).getTime() - source.date.getTime());
      })[0];

      await prisma.$transaction(async (tx) => {
        const from = await tx.transactionReconciliation.upsert({
          where:  { transactionId: source.id },
          create: { transactionId: source.id, status: 'transfer', categoryId: null },
          update: { status: 'transfer', categoryId: null, transferPairId: null },
        });
        const to = await tx.transactionReconciliation.upsert({
          where:  { transactionId: best.id },
          create: { transactionId: best.id, status: 'transfer', categoryId: null, transferPairId: from.id },
          update: { status: 'transfer', categoryId: null, transferPairId: from.id },
        });
        await tx.transactionReconciliation.update({
          where: { id: from.id },
          data:  { transferPairId: to.id },
        });
      });

      paired.add(source.id);
      paired.add(best.id);
      matched++;
    }

    res.json({ matched });
  } catch (err) {
    res.status(500).json({ error: 'Failed to auto-detect transfers' });
  }
});

// Descriptions that indicate an inter-account transfer rather than a retail transaction.
// Both sides of a candidate pair must match before auto-pairing.
function looksLikeTransfer(description: string): boolean {
  const d = description.toLowerCase();
  return (
    d.includes('transfer') ||
    d.includes(' trf ') || d.startsWith('trf ') ||
    d.includes(' tfr ') || d.startsWith('tfr ') ||
    d.includes('anz credit card') ||
    d.includes('direct credit payment') ||
    d.includes('credit card payment') ||
    d.includes('internet banking') ||
    d.includes('from mr ') || d.includes('from ms ') || d.includes('from mrs ') ||
    d.includes('to mr ')   || d.includes('to ms ')   || d.includes('to mrs ')   ||
    /^fc\d{2}-/.test(d)    // NZ Fastcash reference numbers (FC12-, FC06-, etc.)
  );
}

function extractKeyword(description: string): string | null {
  // Take the first meaningful word(s) as a rule keyword
  const words = description.trim().split(/\s+/).slice(0, 3).join(' ');
  return words.length >= 3 ? words.toLowerCase() : null;
}

export { router as reconciliationRouter };
