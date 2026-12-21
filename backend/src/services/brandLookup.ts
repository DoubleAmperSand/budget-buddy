/**
 * Brandfetch brand lookup service.
 *
 * Uses the Brandfetch MCP HTTP endpoint to search for brand icons by name.
 * Results are cached in memory for the lifetime of the process.
 *
 * CDN URL format (stable, browser-hotlink-safe):
 *   https://cdn.brandfetch.io/{domain}/w/48/h/48/theme/dark/fallback/lettermark?c={CLIENT_ID}
 */

const BRANDFETCH_API_KEY = process.env.BRANDFETCH_API_KEY ?? ''
const BRANDFETCH_CLIENT_ID_ENV = process.env.BRANDFETCH_CLIENT_ID ?? ''

const MCP_URL =
  'https://mcp.brandfetch.io/mcp' +
  `?apiKey=${BRANDFETCH_API_KEY}` +
  `&clientId=${BRANDFETCH_CLIENT_ID_ENV}`

export const BRANDFETCH_CLIENT_ID = BRANDFETCH_CLIENT_ID_ENV

// Stable CDN URL that works from browser <img> tags (hotlinking allowed)
export function brandfetchLogoUrl(
  domain: string,
  size = 80,
  type: 'icon' | 'logo' = 'icon',
): string {
  return `https://cdn.brandfetch.io/${domain}/w/${size}/h/${size}/theme/dark/fallback/lettermark?c=${BRANDFETCH_CLIENT_ID}`
}

// --------------------------------------------------------------------------
// In-memory cache: normalised query → { iconUrl, domain } | null
// --------------------------------------------------------------------------
const cache = new Map<string, { iconUrl: string; domain: string } | null>()

// Normalise a transaction description or brand name for cache keying + search
function normalise(text: string): string {
  return text
    .replace(/\b(eftpos|visa|mastercard|ap\s|dd\s|direct debit|payment|purchase|nz|ltd|limited|pty|inc|llc)\b/gi, '')
    .replace(/\b\d{4,}\b/g, '')
    .replace(/[^a-z0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .split(' ')
    .slice(0, 3)
    .join(' ')
}

// Call the Brandfetch brand_search MCP tool
async function searchBrand(
  query: string,
): Promise<{ iconUrl: string; domain: string } | null> {
  try {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'tools/call',
        params: {
          name: 'brand_search',
          arguments: { query },
        },
        id: Date.now(),
      }),
    })

    const text = await res.text()
    // SSE stream — find the first data line
    const dataLine = text.split('\n').find((l) => l.startsWith('data:'))
    if (!dataLine) return null

    const data = JSON.parse(dataLine.slice(5).trim())
    if (data.result?.isError) return null

    const contentText = data.result?.content?.[0]?.text
    if (!contentText) return null

    const brands: Array<{
      domain: string
      icon: string
      qualityScore: number
      claimed: boolean
    }> = JSON.parse(contentText)

    if (!brands.length) return null

    // Pick the top result — already sorted by relevance
    const top = brands[0]
    return { iconUrl: top.icon, domain: top.domain }
  } catch {
    return null
  }
}

// --------------------------------------------------------------------------
// Public API
// --------------------------------------------------------------------------

/**
 * Look up a brand by description or name.
 * Returns { iconUrl, domain } or null if not found.
 * Results are cached permanently for the process lifetime.
 */
export async function lookupBrand(
  rawQuery: string,
): Promise<{ iconUrl: string; domain: string } | null> {
  const key = normalise(rawQuery)
  if (!key || key.length < 2) return null

  if (cache.has(key)) return cache.get(key)!

  const result = await searchBrand(key)
  cache.set(key, result)
  return result
}

/**
 * Bulk-lookup many brand names.
 * Returns a map from original input → result.
 */
export async function lookupBrands(
  queries: string[],
): Promise<Map<string, { iconUrl: string; domain: string } | null>> {
  const results = new Map<string, { iconUrl: string; domain: string } | null>()
  // Deduplicate by normalised key to avoid redundant API calls
  const unique = [...new Set(queries.map((q) => ({ raw: q, key: normalise(q) })))]
  await Promise.all(
    unique.map(async ({ raw, key }) => {
      if (!key || key.length < 2) { results.set(raw, null); return }
      if (cache.has(key)) { results.set(raw, cache.get(key)!); return }
      const r = await searchBrand(key)
      cache.set(key, r)
      results.set(raw, r)
    }),
  )
  return results
}
