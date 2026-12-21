import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { reApplyRulesToUnmatched, reApplyRulesToMatched } from '../services/autoReconcile';

const router = Router();
const prisma = new PrismaClient();

router.get('/', async (_req: Request, res: Response) => {
  try {
    const rules = await prisma.categoryRule.findMany({
      where: { isActive: true },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }]
    });
    res.json(rules);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch rules' });
  }
});

const ruleSchema = z.object({
  pattern: z.string().min(1),
  patternType: z.enum(['contains', 'startsWith', 'regex']).default('contains'),
  amountMin: z.number().nullable().optional(),
  amountMax: z.number().nullable().optional(),
  categoryName: z.string().min(1),
  // account = the bank account whose transactions this rule applies to
  account: z.string().min(1),
  priority: z.number().optional(),
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const parsed = ruleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error });

    const { amountMin, amountMax, priority, ...rest } = parsed.data;

    // Skip if an identical active rule already exists (same pattern+type+account+category)
    const existing = await prisma.categoryRule.findFirst({
      where: {
        pattern: rest.pattern,
        patternType: rest.patternType,
        account: rest.account,
        categoryName: rest.categoryName,
        isActive: true,
      }
    });
    if (existing) {
      return res.json({ ...existing, skipped: true });
    }

    // Rules with amount constraints get a higher automatic priority
    const hasAmountConstraint = amountMin != null || amountMax != null;
    const effectivePriority = priority ?? (hasAmountConstraint ? 10 : 0);

    const rule = await prisma.categoryRule.create({
      data: {
        ...rest,
        amountMin: amountMin ?? null,
        amountMax: amountMax ?? null,
        priority: effectivePriority,
      }
    });

    // Immediately apply the new rule to all existing unmatched transactions
    // so the user sees results right away without needing to re-import
    const applyResult = await reApplyRulesToUnmatched(rest.account);

    res.json({ ...rule, applied: applyResult });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create rule' });
  }
});

// POST /api/rules/apply — manually re-run all rules against unmatched transactions
// Optional body: { account: string } to restrict to one bank account
router.post('/apply', async (req: Request, res: Response) => {
  try {
    const { account } = req.body as { account?: string };
    const result = await reApplyRulesToUnmatched(account);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to apply rules' });
  }
});

// POST /api/rules/reapply-matched — re-run rules against already-matched transactions
// Updates category when a rule now points to a different one; leaves manually-matched ones alone
// Optional body: { account: string } to restrict to one bank account
router.post('/reapply-matched', async (req: Request, res: Response) => {
  try {
    const { account } = req.body as { account?: string };
    const result = await reApplyRulesToMatched(account);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to reapply rules to matched transactions' });
  }
});

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const parsed = ruleSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error });

    const rule = await prisma.categoryRule.update({
      where: { id },
      data: parsed.data
    });
    res.json(rule);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update rule' });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    await prisma.categoryRule.update({ where: { id }, data: { isActive: false } });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete rule' });
  }
});

export { router as rulesRouter };
