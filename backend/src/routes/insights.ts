import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';

const router = Router();
const prisma = new PrismaClient();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Normalise a transaction description to a canonical vendor key. */
function normalizeVendor(description: string): string {
  return description
    .toLowerCase()
    // strip long digit runs (card numbers, references)
    .replace(/\d{5,}/g, '')
    // strip common bank prefixes / noise words
    .replace(/\b(visa|mastercard|eftpos|ap|dd|deb|credit|debit|payment|purchase|transfer|internet|online|nz|ltd|limited|pty)\b/g, '')
    .replace(/[*/\\|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // take first 3 words to form the key
    .split(' ')
    .filter(Boolean)
    .slice(0, 3)
    .join(' ')
}

function toTitleCase(s: string): string {
  return s.replace(/\b\w/g, c => c.toUpperCase())
}

// ---------------------------------------------------------------------------
// GET /api/insights/spending
// Query: year (required), account (optional), categoryId (optional)
// Returns actual spending grouped by category × month, plus budget amounts.
// ---------------------------------------------------------------------------
router.get('/spending', async (req: Request, res: Response) => {
  try {
    const year = parseInt(req.query.year as string);
    if (isNaN(year)) return res.status(400).json({ error: 'year is required' });

    const account   = req.query.account    as string | undefined;
    const catIdRaw  = req.query.categoryId as string | undefined;
    const categoryId = catIdRaw ? parseInt(catIdRaw) : undefined;

    const startDate = new Date(year, 0, 1);
    const endDate   = new Date(year + 1, 0, 1);

    // Fetch matched reconciliations with their transaction + category (+ budget entries)
    const recs = await prisma.transactionReconciliation.findMany({
      where: {
        status: 'matched',
        category: {
          isActive: true,
          ...(categoryId ? { id: categoryId } : account ? { account } : {}),
        },
        transaction: {
          date: { gte: startDate, lt: endDate },
        },
      },
      include: {
        transaction: true,
        category: {
          include: { entries: true },
        },
      },
    });

    type CategorySpend = {
      categoryId: number;
      categoryName: string;
      account: string;
      budgetByMonth: Record<number, number>;
      actualByMonth: Record<number, number>;
      totalBudget: number;
      totalActual: number;
      transactionCount: number;
    };

    const byCategory = new Map<number, CategorySpend>();

    for (const rec of recs) {
      if (!rec.categoryId || !rec.category) continue;
      const month = new Date(rec.transaction.date).getMonth() + 1;

      if (!byCategory.has(rec.categoryId)) {
        // Seed budget entries
        const budgetByMonth: Record<number, number> = {};
        let totalBudget = 0;
        for (const entry of rec.category.entries) {
          if (entry.amount !== null) {
            budgetByMonth[entry.month] = entry.amount;
            totalBudget += entry.amount;
          }
        }

        byCategory.set(rec.categoryId, {
          categoryId: rec.categoryId,
          categoryName: rec.category.name,
          account: rec.category.account,
          budgetByMonth,
          actualByMonth: {},
          totalBudget,
          totalActual: 0,
          transactionCount: 0,
        });
      }

      const cat = byCategory.get(rec.categoryId)!;
      const amt = Math.abs(rec.transaction.amount);
      cat.actualByMonth[month] = (cat.actualByMonth[month] ?? 0) + amt;
      cat.totalActual += amt;
      cat.transactionCount++;
    }

    const result = Array.from(byCategory.values())
      .sort((a, b) => b.totalActual - a.totalActual);

    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch spending insights' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/insights/vendors
// Query: year (required), account?, categoryId?, month?
// Returns vendor groups (normalised description) with their transactions.
// ---------------------------------------------------------------------------
router.get('/vendors', async (req: Request, res: Response) => {
  try {
    const year = parseInt(req.query.year as string);
    if (isNaN(year)) return res.status(400).json({ error: 'year is required' });

    const account    = req.query.account    as string | undefined;
    const catIdRaw   = req.query.categoryId as string | undefined;
    const monthRaw   = req.query.month      as string | undefined;
    const categoryId = catIdRaw ? parseInt(catIdRaw) : undefined;
    const month      = monthRaw ? parseInt(monthRaw) : undefined;

    const startDate = month ? new Date(year, month - 1, 1) : new Date(year, 0, 1);
    const endDate   = month ? new Date(year, month, 1)     : new Date(year + 1, 0, 1);

    const categoryFilter =
      categoryId ? { id: categoryId }
      : account  ? { account }
      : {};

    const recs = await prisma.transactionReconciliation.findMany({
      where: {
        status: 'matched',
        category: { isActive: true, ...categoryFilter },
        transaction: { date: { gte: startDate, lt: endDate } },
      },
      include: {
        transaction: true,
        category: true,
      },
      orderBy: { transaction: { date: 'desc' } },
    });

    type VendorTx = {
      id: number;
      date: string | Date;
      amount: number;
      description: string;
      categoryId: number | null;
      categoryName: string | null;
      account: string;
      notes: string | null;
    };

    type VendorGroup = {
      vendorKey: string;
      vendorLabel: string;
      totalAmount: number;
      transactionCount: number;
      avgAmount: number;
      categoryId: number | null;
      categoryName: string | null;
      account: string;
      transactions: VendorTx[];
    };

    const byVendor = new Map<string, VendorGroup>();

    for (const rec of recs) {
      const key = normalizeVendor(rec.transaction.description);
      if (!key) continue;

      if (!byVendor.has(key)) {
        byVendor.set(key, {
          vendorKey: key,
          vendorLabel: toTitleCase(key),
          totalAmount: 0,
          transactionCount: 0,
          avgAmount: 0,
          categoryId: rec.categoryId,
          categoryName: rec.category?.name ?? null,
          account: rec.transaction.account,
          transactions: [],
        });
      }

      const g = byVendor.get(key)!;
      const amt = Math.abs(rec.transaction.amount);
      g.totalAmount += amt;
      g.transactionCount++;
      g.transactions.push({
        id: rec.transaction.id,
        date: rec.transaction.date,
        amount: rec.transaction.amount,
        description: rec.transaction.description,
        categoryId: rec.categoryId,
        categoryName: rec.category?.name ?? null,
        account: rec.transaction.account,
        notes: rec.notes,
      });
    }

    // Compute averages and sort by total descending
    const result = Array.from(byVendor.values())
      .map(g => ({ ...g, avgAmount: g.totalAmount / g.transactionCount }))
      .sort((a, b) => b.totalAmount - a.totalAmount);

    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch vendor insights' });
  }
});

export { router as insightsRouter };
