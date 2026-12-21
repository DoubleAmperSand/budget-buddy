import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';

const router = Router();
const prisma = new PrismaClient();

// GET /api/transactions - list transactions with filters
router.get('/', async (req: Request, res: Response) => {
  try {
    const { account, year, month, status } = req.query;

    const where: Record<string, unknown> = {};

    if (account) where.account = account;

    if (year || month) {
      const y = year ? parseInt(year as string) : new Date().getFullYear();
      if (month) {
        const m = parseInt(month as string);
        where.date = {
          gte: new Date(y, m - 1, 1),
          lt: new Date(y, m, 1)
        };
      } else {
        where.date = {
          gte: new Date(y, 0, 1),
          lt: new Date(y + 1, 0, 1)
        };
      }
    }

    if (status === 'unreconciled') {
      where.reconciliation = null;
    } else if (status === 'reconciled') {
      where.reconciliation = { isNot: null };
    }

    const transactions = await prisma.transaction.findMany({
      where,
      include: {
        reconciliation: {
          include: { category: true }
        },
        import: true
      },
      orderBy: { date: 'desc' }
    });

    res.json(transactions);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
});

// GET /api/transactions/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const transaction = await prisma.transaction.findUnique({
      where: { id },
      include: {
        reconciliation: { include: { category: true } },
        import: true
      }
    });
    if (!transaction) return res.status(404).json({ error: 'Transaction not found' });
    res.json(transaction);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch transaction' });
  }
});

// DELETE /api/transactions/import/:importId - delete an import and its transactions
router.delete('/import/:importId', async (req: Request, res: Response) => {
  try {
    const importId = parseInt(req.params.importId as string);
    await prisma.transactionImport.delete({ where: { id: importId } });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete import' });
  }
});

// GET /api/transactions/imports/list
router.get('/imports/list', async (_req: Request, res: Response) => {
  try {
    const imports = await prisma.transactionImport.findMany({
      orderBy: { importedAt: 'desc' },
      include: {
        _count: { select: { transactions: true } }
      }
    });
    res.json(imports);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch imports' });
  }
});

// GET /api/transactions/export — download as CSV
router.get('/export', async (req: Request, res: Response) => {
  try {
    const { account, year, month, status } = req.query
    const where: Record<string, unknown> = {}

    if (account) where.account = account
    if (year || month) {
      const y = year ? parseInt(year as string) : new Date().getFullYear()
      if (month) {
        const m = parseInt(month as string)
        where.date = { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) }
      } else {
        where.date = { gte: new Date(y, 0, 1), lt: new Date(y + 1, 0, 1) }
      }
    }
    if (status === 'unreconciled') where.reconciliation = null
    else if (status === 'reconciled') where.reconciliation = { isNot: null }

    const txs = await prisma.transaction.findMany({
      where,
      include: { reconciliation: { include: { category: true } } },
      orderBy: { date: 'desc' },
    })

    const header = 'Date,Description,Amount,Account,Category,Status,Reference,Memo'
    const rows = txs.map(t => {
      const cat = t.reconciliation?.category?.name ?? ''
      const status = t.reconciliation?.status ?? ''
      const fields = [
        t.date.toISOString().slice(0, 10),
        `"${(t.description ?? '').replace(/"/g, '""')}"`,
        t.amount.toFixed(2),
        t.account,
        `"${cat.replace(/"/g, '""')}"`,
        status,
        `"${(t.reference ?? '').replace(/"/g, '""')}"`,
        `"${(t.memo ?? '').replace(/"/g, '""')}"`,
      ]
      return fields.join(',')
    })

    const csv = [header, ...rows].join('\n')
    const filename = `transactions-${year ?? 'all'}${month ? `-${String(month).padStart(2, '0')}` : ''}.csv`
    res.setHeader('Content-Type', 'text/csv')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(csv)
  } catch (err) {
    res.status(500).json({ error: 'Failed to export transactions' })
  }
})

export { router as transactionRouter };
