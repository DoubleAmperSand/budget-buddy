import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'
import { z } from 'zod'

const router = Router()
const prisma = new PrismaClient()

const recurringSchema = z.object({
  name: z.string().min(1),
  amount: z.number().positive(),
  transType: z.enum(['debit', 'credit']).default('debit'),
  frequency: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'semiannual', 'yearly']).default('monthly'),
  dayOfMonth: z.number().min(1).max(31).nullable().optional(),
  startDate: z.string(),
  endDate: z.string().nullable().optional(),
  account: z.string().nullable().optional(),
  categoryName: z.string().nullable().optional(),
  isActive: z.boolean().default(true),
  autoGenerate: z.boolean().default(false),
  weekendAdjust: z.enum(['none', 'previous_friday', 'next_monday']).nullable().optional(),
  notes: z.string().nullable().optional(),
})

router.get('/', async (_req: Request, res: Response) => {
  try {
    const items = await prisma.recurringTransaction.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    })
    res.json(items)
  } catch {
    res.status(500).json({ error: 'Failed to fetch recurring transactions' })
  }
})

router.post('/', async (req: Request, res: Response) => {
  try {
    const parsed = recurringSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error })
    const { startDate, endDate, ...rest } = parsed.data
    const item = await prisma.recurringTransaction.create({
      data: {
        ...rest,
        startDate: new Date(startDate),
        endDate: endDate ? new Date(endDate) : null,
      },
    })
    res.json(item)
  } catch {
    res.status(500).json({ error: 'Failed to create recurring transaction' })
  }
})

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string)
    const parsed = recurringSchema.partial().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error })
    const { startDate, endDate, ...rest } = parsed.data
    const item = await prisma.recurringTransaction.update({
      where: { id },
      data: {
        ...rest,
        ...(startDate ? { startDate: new Date(startDate) } : {}),
        ...(endDate !== undefined ? { endDate: endDate ? new Date(endDate) : null } : {}),
      },
    })
    res.json(item)
  } catch {
    res.status(500).json({ error: 'Failed to update recurring transaction' })
  }
})

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string)
    await prisma.recurringTransaction.update({ where: { id }, data: { isActive: false } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Failed to delete recurring transaction' })
  }
})

export { router as recurringRouter }
