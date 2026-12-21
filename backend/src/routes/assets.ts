import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'
import { z } from 'zod'

const router = Router()
const prisma = new PrismaClient()

const assetSchema = z.object({
  name: z.string().min(1),
  assetType: z.enum(['property', 'vehicle', 'stock', 'crypto', 'investment', 'other']).default('other'),
  currentValue: z.number().default(0),
  currency: z.string().default('NZD'),
  growthRate: z.number().nullable().optional(),
  notes: z.string().nullable().optional(),
  isLiability: z.boolean().default(false),
})

router.get('/', async (_req: Request, res: Response) => {
  try {
    const assets = await prisma.asset.findMany({ orderBy: { createdAt: 'desc' } })
    res.json(assets)
  } catch {
    res.status(500).json({ error: 'Failed to fetch assets' })
  }
})

// GET /api/assets/net-worth — combined net worth summary
router.get('/net-worth', async (_req: Request, res: Response) => {
  try {
    const assets = await prisma.asset.findMany()
    const akahuAccounts = await prisma.akahuAccount.findMany({
      where: { budgetAccount: { not: null } },
    })

    const assetTotal = assets
      .filter(a => !a.isLiability)
      .reduce((sum, a) => sum + a.currentValue, 0)

    const liabilityTotal = assets
      .filter(a => a.isLiability)
      .reduce((sum, a) => sum + a.currentValue, 0)

    const bankTotal = akahuAccounts
      .filter(a => a.balance != null)
      .reduce((sum, a) => sum + (a.balance ?? 0), 0)

    res.json({
      assets,
      akahuAccounts,
      assetTotal,
      liabilityTotal,
      bankTotal,
      netWorth: assetTotal + bankTotal - liabilityTotal,
    })
  } catch {
    res.status(500).json({ error: 'Failed to calculate net worth' })
  }
})

router.post('/', async (req: Request, res: Response) => {
  try {
    const parsed = assetSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error })
    const asset = await prisma.asset.create({ data: parsed.data })
    res.json(asset)
  } catch {
    res.status(500).json({ error: 'Failed to create asset' })
  }
})

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string)
    const parsed = assetSchema.partial().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error })
    const asset = await prisma.asset.update({ where: { id }, data: parsed.data })
    res.json(asset)
  } catch {
    res.status(500).json({ error: 'Failed to update asset' })
  }
})

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string)
    await prisma.asset.delete({ where: { id } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Failed to delete asset' })
  }
})

export { router as assetsRouter }
