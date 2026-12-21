/**
 * BrandIcon — displays a brand logo via Brandfetch CDN.
 *
 * Two modes:
 *   1. domain-mode  — pass `domain` directly, stable hotlink CDN URL is built client-side.
 *   2. lookup-mode  — pass `query` (a description / merchant name), the component calls
 *                     the backend to fuzzy-search Brandfetch and returns the best match.
 *
 * Falls back to a coloured lettermark div if the image fails to load.
 */

import { useState, useEffect } from 'react'
import { brandfetchUrl, brandsApi } from '@/lib/api'

// Simple in-module cache shared across all BrandIcon instances in the session
const lookupCache = new Map<string, string | null>()
// Pending promises to avoid duplicate inflight requests for the same key
const pendingLookups = new Map<string, Promise<string | null>>()

async function fetchIconUrl(query: string): Promise<string | null> {
  const key = query.toLowerCase().trim()
  if (lookupCache.has(key)) return lookupCache.get(key)!
  if (pendingLookups.has(key)) return pendingLookups.get(key)!

  const p = brandsApi.lookup(query)
    .then(r => {
      const url = r?.iconUrl ?? null
      lookupCache.set(key, url)
      return url
    })
    .catch(() => {
      lookupCache.set(key, null)
      return null
    })
    .finally(() => pendingLookups.delete(key))

  pendingLookups.set(key, p)
  return p
}

interface BrandIconProps {
  /** Known domain — uses stable CDN URL directly, no API call needed */
  domain?: string | null
  /** Description / merchant name to fuzzy-match. Used when domain is unknown. */
  query?: string
  /** Display name used for the fallback lettermark */
  name: string
  /** Pixel size (width = height). Default 32. */
  size?: number
  /** Optional accent color for the fallback lettermark background */
  color?: string | null
  className?: string
}

export function BrandIcon({
  domain,
  query,
  name,
  size = 32,
  color = null,
  className = '',
}: BrandIconProps) {
  const [imgSrc, setImgSrc] = useState<string | null>(domain ? brandfetchUrl(domain, size * 2) : null)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    if (domain) {
      setImgSrc(brandfetchUrl(domain, size * 2))
      setImgFailed(false)
      return
    }
    if (!query) return

    let cancelled = false
    fetchIconUrl(query).then(url => {
      if (!cancelled) {
        setImgSrc(url)
        setImgFailed(false)
      }
    })
    return () => { cancelled = true }
  }, [domain, query, size])

  // Fallback: coloured lettermark
  const initials = name
    .split(/[\s\-_]+/)
    .map(w => w[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase()
  const fallbackBg = color || '#6366f1'

  const sizeStyle: React.CSSProperties = {
    width: size,
    height: size,
    minWidth: size,
    minHeight: size,
    borderRadius: Math.max(4, size * 0.2),
  }

  if (imgSrc && !imgFailed) {
    return (
      <img
        src={imgSrc}
        alt={name}
        width={size}
        height={size}
        onError={() => setImgFailed(true)}
        className={`object-contain bg-white border border-border/60 ${className}`}
        style={{ ...sizeStyle, padding: size > 24 ? 2 : 1 }}
      />
    )
  }

  return (
    <div
      className={`flex items-center justify-center text-white font-semibold flex-shrink-0 select-none ${className}`}
      style={{
        ...sizeStyle,
        backgroundColor: fallbackBg,
        fontSize: size * 0.35,
      }}
    >
      {initials}
    </div>
  )
}
