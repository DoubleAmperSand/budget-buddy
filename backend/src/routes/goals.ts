import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'
import { z } from 'zod'

const router = Router()
const prisma = new PrismaClient()

const goalSchema = z.object({
  name: z.string().min(1),
  targetAmount: z.number().positive(),
  currentAmount: z.number().default(0),
  targetDate: z.string().nullable().optional(),
  icon: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
  status: z.enum(['active', 'paused', 'completed', 'archived']).default('active'),
  trackingType: z.enum(['manual', 'account']).default('manual'),
  linkedAccount: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
})

router.get('/', async (_req: Request, res: Response) => {
  try {
    const goals = await prisma.goal.findMany({ orderBy: { createdAt: 'desc' } })
    res.json(goals)
  } catch {
    res.status(500).json({ error: 'Failed to fetch goals' })
  }
})

router.post('/', async (req: Request, res: Response) => {
  try {
    const parsed = goalSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error })
    const { targetDate, ...rest } = parsed.data
    const goal = await prisma.goal.create({
      data: { ...rest, targetDate: targetDate ? new Date(targetDate) : null },
    })
    res.json(goal)
  } catch {
    res.status(500).json({ error: 'Failed to create goal' })
  }
})

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string)
    const parsed = goalSchema.partial().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error })
    const { targetDate, ...rest } = parsed.data
    const goal = await prisma.goal.update({
      where: { id },
      data: {
        ...rest,
        ...(targetDate !== undefined ? { targetDate: targetDate ? new Date(targetDate) : null } : {}),
      },
    })
    res.json(goal)
  } catch {
    res.status(500).json({ error: 'Failed to update goal' })
  }
})

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string)
    await prisma.goal.delete({ where: { id } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Failed to delete goal' })
  }
})

export { router as goalsRouter }
