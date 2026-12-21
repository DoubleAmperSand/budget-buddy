import { Router } from 'express'
import { PrismaClient } from '@prisma/client'

const router = Router()
const prisma = new PrismaClient()

// --------------------------------------------------------------------------
// Helper: compute the next renewal date from billing day/cycle/month
// --------------------------------------------------------------------------
function computeNextRenewal(
  billingCycle: string,
  billingDay: number | null,
  billingMonth: number | null,
): string | null {
  if (!billingDay) return null
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())

  if (billingCycle === 'monthly') {
    // Find the next occurrence of billingDay
    let candidate = new Date(today.getFullYear(), today.getMonth(), billingDay)
    if (candidate <= today) {
      candidate = new Date(today.getFullYear(), today.getMonth() + 1, billingDay)
    }
    return candidate.toISOString().slice(0, 10)
  }

  if (billingCycle === 'annual') {
    const month = (billingMonth ?? 1) - 1 // 0-based
    let candidate = new Date(today.getFullYear(), month, billingDay)
    if (candidate <= today) {
      candidate = new Date(today.getFullYear() + 1, month, billingDay)
    }
    return candidate.toISOString().slice(0, 10)
  }

  return null
}

function enrichSubscription(sub: Record<string, unknown>) {
  return {
    ...sub,
    nextRenewal: computeNextRenewal(
      sub.billingCycle as string,
      sub.billingDay as number | null,
      sub.billingMonth as number | null,
    ),
  }
}

// --------------------------------------------------------------------------
// GET /subscriptions
// --------------------------------------------------------------------------
router.get('/', async (_req, res) => {
  try {
    const subs = await prisma.subscription.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    })
    res.json(subs.map(enrichSubscription))
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message })
  }
})

// --------------------------------------------------------------------------
// POST /subscriptions
// --------------------------------------------------------------------------
router.post('/', async (req, res) => {
  try {
    const {
      name, provider, domain, plan, amount, billingCycle,
      billingDay, billingMonth, account, categoryName, url,
      isActive, notes, color,
    } = req.body

    const sub = await prisma.subscription.create({
      data: {
        name,
        provider: provider || null,
        domain: domain || null,
        plan: plan || null,
        amount: Number(amount),
        billingCycle: billingCycle || 'monthly',
        billingDay: billingDay ? Number(billingDay) : null,
        billingMonth: billingMonth ? Number(billingMonth) : null,
        account: account || null,
        categoryName: categoryName || null,
        url: url || null,
        isActive: isActive !== false,
        notes: notes || null,
        color: color || null,
        autoDetected: false,
      },
    })
    res.json(enrichSubscription(sub as unknown as Record<string, unknown>))
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message })
  }
})

// --------------------------------------------------------------------------
// PATCH /subscriptions/:id
// --------------------------------------------------------------------------
router.patch('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id as string)
    const {
      name, provider, domain, plan, amount, billingCycle,
      billingDay, billingMonth, account, categoryName, url,
      isActive, notes, color,
    } = req.body

    const data: Record<string, unknown> = {}
    if (name !== undefined) data.name = name
    if (provider !== undefined) data.provider = provider || null
    if (domain !== undefined) data.domain = domain || null
    if (plan !== undefined) data.plan = plan || null
    if (amount !== undefined) data.amount = Number(amount)
    if (billingCycle !== undefined) data.billingCycle = billingCycle
    if (billingDay !== undefined) data.billingDay = billingDay ? Number(billingDay) : null
    if (billingMonth !== undefined) data.billingMonth = billingMonth ? Number(billingMonth) : null
    if (account !== undefined) data.account = account || null
    if (categoryName !== undefined) data.categoryName = categoryName || null
    if (url !== undefined) data.url = url || null
    if (isActive !== undefined) data.isActive = isActive
    if (notes !== undefined) data.notes = notes || null
    if (color !== undefined) data.color = color || null

    const sub = await prisma.subscription.update({ where: { id }, data })
    res.json(enrichSubscription(sub as unknown as Record<string, unknown>))
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message })
  }
})

// --------------------------------------------------------------------------
// DELETE /subscriptions/:id
// --------------------------------------------------------------------------
router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id as string)
    await prisma.subscription.delete({ where: { id } })
    res.json({ success: true })
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message })
  }
})

// --------------------------------------------------------------------------
// POST /subscriptions/detect
// Scan reconciled transactions for recurring payment patterns
// --------------------------------------------------------------------------
router.post('/detect', async (_req, res) => {
  try {
    // Fetch matched transactions from the last 18 months
    const since = new Date()
    since.setMonth(since.getMonth() - 18)

    const txns = await prisma.transaction.findMany({
      where: {
        date: { gte: since },
        reconciliation: { is: { status: 'matched' } },
        amount: { lt: 0 }, // expenses only
      },
      orderBy: { date: 'asc' },
      select: {
        id: true,
        date: true,
        amount: true,
        description: true,
        account: true,
        reconciliation: {
          select: { categoryId: true, category: { select: { name: true } } },
        },
      },
    })

    // Normalise description for grouping
    function normaliseDesc(desc: string): string {
      return desc
        .replace(/\b(eftpos|visa|mastercard|ap\s|dd\s|direct debit|payment|purchase)\b/gi, '')
        .replace(/\b\d{4,}\b/g, '')       // strip long numbers
        .replace(/[^a-z0-9\s]/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
        .split(' ')
        .slice(0, 4)
        .join(' ')
    }

    // Group by normalised description
    const groups = new Map<string, typeof txns>()
    for (const t of txns) {
      const key = normaliseDesc(t.description)
      if (!key || key.length < 3) continue
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(t)
    }

    interface Candidate {
      key: string
      description: string
      count: number
      amount: number
      account: string
      categoryName: string | null
      billingCycle: 'monthly' | 'annual'
      billingDay: number | null
      billingMonth: number | null
      confidence: 'high' | 'medium'
    }

    const candidates: Candidate[] = []

    for (const [key, group] of groups) {
      if (group.length < 2) continue

      // Check amount consistency (within 15%)
      const amounts = group.map(t => Math.abs(t.amount))
      const avgAmount = amounts.reduce((a, b) => a + b, 0) / amounts.length
      const maxDev = Math.max(...amounts.map(a => Math.abs(a - avgAmount) / avgAmount))
      if (maxDev > 0.15) continue

      // Compute intervals between consecutive dates
      const dates = group.map(t => new Date(t.date))
      const intervals: number[] = []
      for (let i = 1; i < dates.length; i++) {
        intervals.push(
          (dates[i].getTime() - dates[i - 1].getTime()) / (1000 * 60 * 60 * 24),
        )
      }
      const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length

      let billingCycle: 'monthly' | 'annual' | null = null
      if (avgInterval >= 25 && avgInterval <= 40) billingCycle = 'monthly'
      else if (avgInterval >= 340 && avgInterval <= 400) billingCycle = 'annual'

      if (!billingCycle) continue

      // Billing day = median day-of-month from the transactions
      const days = dates.map(d => d.getDate())
      days.sort((a, b) => a - b)
      const billingDay = days[Math.floor(days.length / 2)]

      // For annual: billing month from the most recent transaction
      const billingMonth =
        billingCycle === 'annual' ? dates[dates.length - 1].getMonth() + 1 : null

      // Category from most common reconciliation
      const catCounts = new Map<string, number>()
      for (const t of group) {
        const cat = t.reconciliation?.category?.name
        if (cat) catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1)
      }
      let categoryName: string | null = null
      if (catCounts.size > 0) {
        categoryName = [...catCounts.entries()].sort((a, b) => b[1] - a[1])[0][0]
      }

      // Skip if we already have a subscription that looks like this
      // SQLite doesn't support case-insensitive mode — do JS-side check instead
      const firstWord = key.split(' ')[0].toLowerCase()
      const allSubs = await prisma.subscription.findMany({ select: { name: true } })
      const alreadyExists = allSubs.some(s => s.name.toLowerCase().includes(firstWord))
      if (alreadyExists) continue

      candidates.push({
        key,
        description: group[group.length - 1].description, // most recent raw description
        count: group.length,
        amount: Math.round(avgAmount * 100) / 100,
        account: group[0].account,
        categoryName,
        billingCycle,
        billingDay,
        billingMonth,
        confidence: maxDev < 0.05 && group.length >= 3 ? 'high' : 'medium',
      })
    }

    // Sort: high confidence first, then by amount descending
    candidates.sort((a, b) => {
      if (a.confidence !== b.confidence) return a.confidence === 'high' ? -1 : 1
      return b.amount - a.amount
    })

    res.json(candidates)
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message })
  }
})

export { router as subscriptionRouter }
