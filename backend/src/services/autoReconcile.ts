import { PrismaClient, Transaction } from '@prisma/client';

const prisma = new PrismaClient();

interface CategoryRule {
  id: number;
  pattern: string;
  patternType: string;
  amountMin: number | null;
  amountMax: number | null;
  categoryName: string;
  account: string;
  priority: number;
}

interface Category {
  id: number;
  name: string;
  account: string;
}

export async function autoReconcileTransactions(transactionIds: number[]): Promise<{
  matched: number;
  unmatched: number;
}> {
  // Load rules ordered by priority DESC — most specific rules first
  const rules = await prisma.categoryRule.findMany({
    where: { isActive: true },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }]
  });

  const categories = await prisma.budgetCategory.findMany({
    where: { isActive: true }
  });

  let matched = 0;
  let unmatched = 0;

  for (const txId of transactionIds) {
    const tx = await prisma.transaction.findUnique({ where: { id: txId } });
    if (!tx) continue;

    // Skip if already reconciled (even as unmatched — those are handled by reApplyRulesToUnmatched)
    const existing = await prisma.transactionReconciliation.findUnique({
      where: { transactionId: txId }
    });
    if (existing) continue;

    const category = findMatchingCategory(tx, rules, categories);

    await prisma.transactionReconciliation.create({
      data: {
        transactionId: txId,
        categoryId: category?.id ?? null,
        status: category ? 'matched' : 'unmatched'
      }
    });

    if (category) matched++;
    else unmatched++;
  }

  return { matched, unmatched };
}

/**
 * Re-runs rule matching against all currently-MATCHED transactions and updates
 * the category if the rules now suggest a different one.  Useful after editing
 * rules (e.g. splitting one broad rule into several amount-specific ones).
 *
 * Conservative: if no rule matches a transaction we leave it as-is (don't
 * unlink manually-set matches).  Only updates when there is a rule that
 * points to a *different* category than the current one.
 *
 * Optionally restrict to a specific bank account.
 */
export async function reApplyRulesToMatched(account?: string): Promise<{
  updated: number;
  unchanged: number;
}> {
  const rules = await prisma.categoryRule.findMany({
    where: { isActive: true },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }]
  });

  const categories = await prisma.budgetCategory.findMany({
    where: { isActive: true }
  });

  const matchedRecs = await prisma.transactionReconciliation.findMany({
    where: {
      status: 'matched',
      ...(account ? { transaction: { account } } : {})
    },
    include: { transaction: true }
  });

  let updated = 0;
  let unchanged = 0;

  for (const rec of matchedRecs) {
    const category = findMatchingCategory(rec.transaction, rules, categories);
    if (category && category.id !== rec.categoryId) {
      await prisma.transactionReconciliation.update({
        where: { id: rec.id },
        data: { categoryId: category.id, status: 'matched' }
      });
      updated++;
    } else {
      unchanged++;
    }
  }

  return { updated, unchanged };
}

/**
 * Re-runs rule matching against all currently-unmatched transactions.
 * Call this after creating or editing a rule so existing transactions
 * can be picked up immediately without needing to re-import.
 *
 * Optionally restrict to a specific bank account.
 */
export async function reApplyRulesToUnmatched(account?: string): Promise<{
  matched: number;
  unchanged: number;
}> {
  const rules = await prisma.categoryRule.findMany({
    where: { isActive: true },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }]
  });

  const categories = await prisma.budgetCategory.findMany({
    where: { isActive: true }
  });

  // Find all reconciliation records with status='unmatched'
  const unmatchedRecs = await prisma.transactionReconciliation.findMany({
    where: {
      status: 'unmatched',
      ...(account ? { transaction: { account } } : {})
    },
    include: { transaction: true }
  });

  let matched = 0;
  let unchanged = 0;

  for (const rec of unmatchedRecs) {
    const category = findMatchingCategory(rec.transaction, rules, categories);
    if (category) {
      await prisma.transactionReconciliation.update({
        where: { id: rec.id },
        data: { categoryId: category.id, status: 'matched' }
      });
      matched++;
    } else {
      unchanged++;
    }
  }

  return { matched, unchanged };
}

function findMatchingCategory(
  tx: Transaction,
  rules: CategoryRule[],
  categories: Category[]
): Category | null {
  const description = `${tx.description} ${tx.memo ?? ''}`.toLowerCase().trim();
  const absAmount = Math.abs(tx.amount);

  // Rules are already sorted priority DESC.
  // Among rules with the same priority, amount-constrained rules are naturally
  // more specific so we further sort: amount-constrained before unconstrained.
  const sortedRules = [...rules].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const aHasAmount = a.amountMin != null || a.amountMax != null ? 1 : 0;
    const bHasAmount = b.amountMin != null || b.amountMax != null ? 1 : 0;
    return bHasAmount - aHasAmount;
  });

  for (const rule of sortedRules) {
    // Must match the same account
    if (rule.account !== tx.account) continue;

    // Check description pattern
    if (!matchesPattern(description, rule.pattern, rule.patternType)) continue;

    // Check amount range (if specified)
    if (rule.amountMin != null && absAmount < rule.amountMin) continue;
    if (rule.amountMax != null && absAmount > rule.amountMax) continue;

    const cat = findCategory(categories, rule.categoryName, rule.account);
    if (cat) return cat;
  }

  return null;
}

function matchesPattern(description: string, pattern: string, patternType: string): boolean {
  const p = pattern.toLowerCase();
  switch (patternType) {
    case 'contains':
      return description.includes(p);
    case 'startsWith':
      return description.startsWith(p);
    case 'regex':
      try {
        return new RegExp(pattern, 'i').test(description);
      } catch {
        return false;
      }
    default:
      return description.includes(p);
  }
}

function findCategory(
  categories: Category[],
  categoryName: string,
  account: string,
): Category | null {
  const nameLower = categoryName.toLowerCase();
  // 1. Prefer exact match on same bank account (expense → expense category)
  const sameAccount = categories.find(
    c => c.account === account && c.name.toLowerCase() === nameLower
  );
  if (sameAccount) return sameAccount;
  // 2. Fall back to any account — allows income/savings categories to be
  //    matched from any bank account's transactions (e.g. pay credits)
  return categories.find(c => c.name.toLowerCase() === nameLower) ?? null;
}
