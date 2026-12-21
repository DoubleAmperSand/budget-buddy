import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'
import { z } from 'zod'

const router = Router()
const prisma = new PrismaClient()

const payeeSchema = z.object({
  name: z.string().min(1),
  pattern: z.string().min(1),
  patternType: z.enum(['contains', 'startsWith', 'regex']).default('contains'),
  categoryName: z.string().nullable().optional(),
  account: z.string().nullable().optional(),
  domain: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  isActive: z.boolean().default(true),
})

router.get('/', async (_req: Request, res: Response) => {
  try {
    const payees = await prisma.payee.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    })
    res.json(payees)
  } catch {
    res.status(500).json({ error: 'Failed to fetch payees' })
  }
})

router.post('/', async (req: Request, res: Response) => {
  try {
    const parsed = payeeSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error })

    // Skip if identical active payee exists
    const existing = await prisma.payee.findFirst({
      where: { pattern: parsed.data.pattern, isActive: true },
    })
    if (existing) return res.json({ ...existing, skipped: true })

    const payee = await prisma.payee.create({ data: parsed.data })
    res.json(payee)
  } catch {
    res.status(500).json({ error: 'Failed to create payee' })
  }
})

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string)
    const parsed = payeeSchema.partial().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error })
    const payee = await prisma.payee.update({ where: { id }, data: parsed.data })
    res.json(payee)
  } catch {
    res.status(500).json({ error: 'Failed to update payee' })
  }
})

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string)
    await prisma.payee.update({ where: { id }, data: { isActive: false } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Failed to delete payee' })
  }
})

export { router as payeesRouter }
