import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { getAccounts } from './accounts';

const router = Router();
const prisma = new PrismaClient();

// GET /api/budget/years - list all budget years
router.get('/years', async (_req: Request, res: Response) => {
  try {
    const years = await prisma.budgetYear.findMany({
      orderBy: { year: 'desc' }
    });
    res.json(years);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch years' });
  }
});

// GET /api/budget/:year - get full budget for a year
router.get('/:year', async (req: Request, res: Response) => {
  try {
    const year = parseInt(req.params.year as string);
    const budgetYear = await prisma.budgetYear.findUnique({
      where: { year },
      include: {
        categories: {
          where: { isActive: true },
          orderBy: [{ account: 'asc' }, { displayOrder: 'asc' }],
          include: {
            entries: { orderBy: { month: 'asc' } }
          }
        }
      }
    });

    if (!budgetYear) {
      return res.status(404).json({ error: 'Budget year not found' });
    }

    res.json(budgetYear);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch budget' });
  }
});

// POST /api/budget/:year - create or init a budget year
router.post('/:year', async (req: Request, res: Response) => {
  try {
    const year = parseInt(req.params.year as string);
    const budgetYear = await prisma.budgetYear.upsert({
      where: { year },
      update: {},
      create: { year }
    });
    res.json(budgetYear);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create budget year' });
  }
});

// PUT /api/budget/:year/entry - update a budget entry amount
const entrySchema = z.object({
  categoryId: z.number(),
  month: z.number().min(1).max(12),
  amount: z.number().nullable()
});

router.put('/:year/entry', async (req: Request, res: Response) => {
  try {
    const parsed = entrySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error });

    const { categoryId, month, amount } = parsed.data;

    const entry = await prisma.budgetEntry.upsert({
      where: { categoryId_month: { categoryId, month } },
      update: { amount },
      create: { categoryId, month, amount }
    });
    res.json(entry);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update entry' });
  }
});

// PUT /api/budget/:year/fill-all - set same amount for all 12 months
router.put('/:year/fill-all', async (req: Request, res: Response) => {
  try {
    const { categoryId, amount } = req.body as { categoryId: number; amount: number | null };
    if (typeof categoryId !== 'number') return res.status(400).json({ error: 'categoryId required' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const amountVal = (amount == null || (amount as any) === '') ? null : Number(amount);

    await Promise.all(
      Array.from({ length: 12 }, (_, i) => i + 1).map(month =>
        prisma.budgetEntry.upsert({
          where: { categoryId_month: { categoryId, month } },
          update: { amount: amountVal },
          create: { categoryId, month, amount: amountVal }
        })
      )
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fill entries' });
  }
});

// POST /api/budget/:year/category - add a new category
const categorySchema = z.object({
  name: z.string().min(1),
  account: z.string().min(1),
  comment: z.string().optional(),
  displayOrder: z.number().optional()
});

router.post('/:year/category', async (req: Request, res: Response) => {
  try {
    const year = parseInt(req.params.year as string);
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error });

    const budgetYear = await prisma.budgetYear.upsert({
      where: { year },
      update: {},
      create: { year }
    });

    const maxOrder = await prisma.budgetCategory.aggregate({
      where: { yearId: budgetYear.id, account: parsed.data.account },
      _max: { displayOrder: true }
    });

    const category = await prisma.budgetCategory.create({
      data: {
        ...parsed.data,
        yearId: budgetYear.id,
        displayOrder: parsed.data.displayOrder ?? (maxOrder._max.displayOrder ?? 0) + 1
      }
    });
    res.json(category);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create category' });
  }
});

// PATCH /api/budget/category/:id - rename or update comment
router.patch('/category/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const { name, comment } = req.body as { name?: string; comment?: string };

    if (!name && comment === undefined) {
      return res.status(400).json({ error: 'Provide name or comment to update' });
    }

    const updateData: Record<string, string> = {};
    if (name?.trim()) updateData.name = name.trim();
    if (comment !== undefined) updateData.comment = comment;

    const updated = await prisma.budgetCategory.update({
      where: { id },
      data: updateData
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update category' });
  }
});

// DELETE /api/budget/category/:id - soft delete a category
// Also unreconciles all transactions that were matched to this category
// so they appear back in the pending queue for re-assignment.
router.delete('/category/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);

    // Run both operations in a transaction so they succeed or fail together
    const [, unreconciled] = await prisma.$transaction([
      // Soft-delete the category
      prisma.budgetCategory.update({
        where: { id },
        data: { isActive: false }
      }),
      // Reset any reconciliation records that pointed at this category
      prisma.transactionReconciliation.updateMany({
        where: { categoryId: id },
        data: { categoryId: null, status: 'unmatched' }
      }),
    ]);

    res.json({ success: true, unreconciled: unreconciled.count });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete category' });
  }
});

// GET /api/budget/:year/summary - monthly summary with actuals vs budget
router.get('/:year/summary', async (req: Request, res: Response) => {
  try {
    const year = parseInt(req.params.year as string);
    const budgetYear = await prisma.budgetYear.findUnique({
      where: { year },
      include: {
        categories: {
          where: { isActive: true },
          include: {
            entries: true,
            reconciliations: {
              where: {
                status: 'matched',
                transaction: {
                  date: {
                    gte: new Date(`${year}-01-01`),
                    lt: new Date(`${year + 1}-01-01`)
                  }
                }
              },
              include: { transaction: true }
            }
          }
        }
      }
    });

    if (!budgetYear) return res.status(404).json({ error: 'Budget year not found' });

    // Build summary per account per month
    const summary: Record<string, Record<number, { budget: number; actual: number }>> = {};
    const bankAccounts = await getAccounts();
    const accounts = bankAccounts.map(a => a.id);

    accounts.forEach(account => {
      summary[account] = {};
      for (let m = 1; m <= 12; m++) {
        summary[account][m] = { budget: 0, actual: 0 };
      }
    });

    budgetYear.categories.forEach(cat => {
      cat.entries.forEach(entry => {
        if (entry.amount !== null) {
          summary[cat.account][entry.month].budget += entry.amount;
        }
      });
      cat.reconciliations.forEach(rec => {
        const month = new Date(rec.transaction.date).getMonth() + 1;
        if (summary[cat.account][month]) {
          summary[cat.account][month].actual += Math.abs(rec.transaction.amount);
        }
      });
    });

    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch summary' });
  }
});

export { router as budgetRouter };
