import { Router } from 'express'
import { lookupBrand, lookupBrands, brandfetchLogoUrl } from '../services/brandLookup'

const router = Router()

/**
 * GET /api/brands/lookup?q=Spotify
 * Single brand lookup — returns { iconUrl, domain } or 404
 */
router.get('/lookup', async (req, res) => {
  const q = req.query.q as string
  if (!q) return res.status(400).json({ error: 'q parameter required' })

  try {
    const result = await lookupBrand(q)
    if (!result) return res.status(404).json({ error: 'Brand not found' })
    res.json(result)
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message })
  }
})

/**
 * POST /api/brands/bulk-lookup
 * Body: { queries: string[] }
 * Returns: Record<string, { iconUrl, domain } | null>
 */
router.post('/bulk-lookup', async (req, res) => {
  const { queries } = req.body as { queries: string[] }
  if (!Array.isArray(queries) || queries.length === 0) {
    return res.status(400).json({ error: 'queries array required' })
  }
  if (queries.length > 50) {
    return res.status(400).json({ error: 'Max 50 queries per request' })
  }

  try {
    const map = await lookupBrands(queries)
    const out: Record<string, { iconUrl: string; domain: string } | null> = {}
    for (const [k, v] of map) out[k] = v
    res.json(out)
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message })
  }
})

/**
 * GET /api/brands/cdn-url?domain=spotify.com&size=48
 * Build a stable Brandfetch CDN URL (no API call, just URL construction)
 */
router.get('/cdn-url', (req, res) => {
  const { domain, size } = req.query as { domain?: string; size?: string }
  if (!domain) return res.status(400).json({ error: 'domain required' })
  const url = brandfetchLogoUrl(domain, size ? parseInt(size) : 80)
  res.json({ url })
})

export { router as brandsRouter }
