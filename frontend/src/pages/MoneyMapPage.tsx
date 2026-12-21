import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { insightsApi } from '@/lib/api'
import { formatCurrencyCompact, cn } from '@/lib/utils'
import { useAccountLookups } from '@/hooks/useAccounts'
import type { CategorySpend } from '@/types'

interface MoneyMapPageProps {
  year: number
}

// ─── Palette ──────────────────────────────────────────────────────────────────

// Account colours come from each household's own account list (set per render)
let ACCOUNT_COLORS: Record<string, string> = {}
const FALLBACK_COLORS = ['#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#64748b']

function colorFor(key: string, idx: number): string {
  return ACCOUNT_COLORS[key] ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]
}

// ─── Sankey layout helpers ────────────────────────────────────────────────────

interface SankeyNode {
  id: string; label: string; value: number
  x: number; y: number; h: number; color: string
}

interface SankeyLink {
  sourceId: string; targetId: string; value: number
  sy: number; ty: number // offset within source/target node
}

interface SankeyData {
  leftNodes: SankeyNode[]; rightNodes: SankeyNode[]; links: SankeyLink[]
  W: number; H: number
}

const COL_W = 160   // node width
const GAP   = 8     // gap between nodes in same column

function layoutSankey(
  leftRaw: { id: string; label: string; value: number }[],
  rightRaw: { id: string; label: string; value: number }[],
  links: { sourceId: string; targetId: string; value: number }[],
  height: number,
  colSpacing: number,
): SankeyData {
  const total = leftRaw.reduce((s, n) => s + n.value, 0)
  if (total === 0) return { leftNodes: [], rightNodes: [], links: [], W: colSpacing + COL_W * 2, H: height }

  const usableH = height - GAP * (Math.max(leftRaw.length, rightRaw.length) - 1)

  function layoutColumn(nodes: { id: string; label: string; value: number }[], x: number, colorStart: number): SankeyNode[] {
    let cursor = 0
    return nodes.map((n, i) => {
      const h = Math.max(4, (n.value / total) * usableH)
      const node: SankeyNode = { ...n, x, y: cursor, h, color: colorFor(n.id, colorStart + i) }
      cursor += h + GAP
      return node
    })
  }

  const leftNodes  = layoutColumn(leftRaw,  0, 0)
  const rightNodes = layoutColumn(rightRaw, colSpacing, leftRaw.length)

  // Track vertical offsets within each node for link stacking
  const leftOffsets  = new Map(leftNodes.map(n => [n.id, 0]))
  const rightOffsets = new Map(rightNodes.map(n => [n.id, 0]))

  const laidOutLinks: SankeyLink[] = links
    .filter(l => l.value > 0)
    .sort((a, b) => b.value - a.value)
    .map(l => {
      const src = leftNodes.find(n => n.id === l.sourceId)
      const tgt = rightNodes.find(n => n.id === l.targetId)
      if (!src || !tgt) return null

      const linkH = Math.max(1, (l.value / total) * usableH)

      const sy = (leftOffsets.get(l.sourceId) ?? 0)
      const ty = (rightOffsets.get(l.targetId) ?? 0)
      leftOffsets.set(l.sourceId, sy + linkH)
      rightOffsets.set(l.targetId, ty + linkH)

      return { ...l, sy: src.y + sy, ty: tgt.y + ty }
    })
    .filter((l): l is SankeyLink => l !== null)

  return {
    leftNodes, rightNodes, links: laidOutLinks,
    W: colSpacing + COL_W, H: height,
  }
}

// ─── Bezier link path ─────────────────────────────────────────────────────────

function linkPath(link: SankeyLink, sankey: SankeyData, linkValue: number, total: number) {
  const linkH = Math.max(1, (linkValue / total) * (sankey.H - GAP * 10))
  const x1 = COL_W
  const x2 = sankey.W - COL_W
  const mx = (x1 + x2) / 2

  const y1t = link.sy
  const y1b = link.sy + linkH
  const y2t = link.ty
  const y2b = link.ty + linkH

  return [
    `M ${x1} ${y1t}`,
    `C ${mx} ${y1t}, ${mx} ${y2t}, ${x2} ${y2t}`,
    `L ${x2} ${y2b}`,
    `C ${mx} ${y2b}, ${mx} ${y1b}, ${x1} ${y1b}`,
    'Z',
  ].join(' ')
}

// ─── Sankey SVG component ─────────────────────────────────────────────────────

function SankeyDiagram({ sankey, total }: { sankey: SankeyData; total: number }) {
  const [hovered, setHovered] = useState<string | null>(null)

  return (
    <svg
      width="100%"
      viewBox={`-4 -4 ${sankey.W + 8} ${sankey.H + 8}`}
      style={{ overflow: 'visible' }}
    >
      {/* Links */}
      {sankey.links.map((link, i) => {
        const src = sankey.leftNodes.find(n => n.id === link.sourceId)
        const path = linkPath(link, sankey, link.value, total)
        const key = `${link.sourceId}→${link.targetId}`
        const isHovered = hovered === key
        return (
          <path
            key={i}
            d={path}
            fill={src?.color ?? '#6366f1'}
            opacity={hovered ? (isHovered ? 0.6 : 0.12) : 0.28}
            onMouseEnter={() => setHovered(key)}
            onMouseLeave={() => setHovered(null)}
            style={{ cursor: 'pointer', transition: 'opacity 0.15s' }}
          />
        )
      })}

      {/* Left nodes */}
      {sankey.leftNodes.map(node => (
        <g key={node.id}>
          <rect x={node.x} y={node.y} width={COL_W} height={node.h}
            fill={node.color} rx={3} opacity={0.9} />
          {node.h >= 18 && (
            <text x={node.x + COL_W / 2} y={node.y + node.h / 2}
              dominantBaseline="middle" textAnchor="middle"
              fontSize={Math.min(12, node.h * 0.55)} fill="white" fontWeight={500}
            >
              {node.label}
            </text>
          )}
        </g>
      ))}

      {/* Right nodes */}
      {sankey.rightNodes.map(node => (
        <g key={node.id}>
          <rect x={node.x} y={node.y} width={COL_W} height={node.h}
            fill={node.color} rx={3} opacity={0.85} />
          {node.h >= 18 && (
            <text x={node.x + COL_W / 2} y={node.y + node.h / 2}
              dominantBaseline="middle" textAnchor="middle"
              fontSize={Math.min(12, node.h * 0.55)} fill="white" fontWeight={500}
              style={{ pointerEvents: 'none' }}
            >
              {node.h >= 28 ? node.label : node.label.slice(0, 10)}
            </text>
          )}
        </g>
      ))}

      {/* Hover tooltip substitute — left label outside */}
      {sankey.leftNodes.map(node => (
        <text key={`lbl-l-${node.id}`}
          x={node.x - 8} y={node.y + node.h / 2}
          dominantBaseline="middle" textAnchor="end"
          fontSize={11} fill="currentColor" opacity={0.6}
        >
          {formatCurrencyCompact(node.value)}
        </text>
      ))}
      {sankey.rightNodes.map(node => (
        <text key={`lbl-r-${node.id}`}
          x={node.x + COL_W + 8} y={node.y + node.h / 2}
          dominantBaseline="middle" textAnchor="start"
          fontSize={11} fill="currentColor" opacity={0.6}
        >
          {formatCurrencyCompact(node.value)}
        </text>
      ))}
    </svg>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

const TOP_N = 14

export function MoneyMapPage({ year }: MoneyMapPageProps) {
  const [minAmount, setMinAmount] = useState(0)
  const { colors } = useAccountLookups()
  ACCOUNT_COLORS = colors

  const { data: spending = [], isLoading } = useQuery<CategorySpend[]>({
    queryKey: ['insights-spending', year, {}],
    queryFn: () => insightsApi.getSpending(year),
    staleTime: 60_000,
  })

  const { sankey, total, accountTotals, catTotals } = useMemo(() => {
    const threshold = minAmount * 100  // user types dollars

    // Aggregate spending per account
    const byAccount = new Map<string, number>()
    const byCat     = new Map<number, { name: string; account: string; total: number }>()

    for (const c of spending) {
      if (c.totalActual < threshold) continue
      byAccount.set(c.account, (byAccount.get(c.account) ?? 0) + c.totalActual)
      byCat.set(c.categoryId, {
        name: c.categoryName, account: c.account,
        total: (byCat.get(c.categoryId)?.total ?? 0) + c.totalActual,
      })
    }

    const total = [...byAccount.values()].reduce((s, v) => s + v, 0)

    const leftRaw = [...byAccount.entries()]
      .map(([id, value]) => ({ id, label: id.replace(/_/g, ' '), value }))
      .sort((a, b) => b.value - a.value)

    const rightRaw = [...byCat.entries()]
      .map(([id, { name, total }]) => ({ id: String(id), label: name, value: total }))
      .sort((a, b) => b.value - a.value)
      .slice(0, TOP_N)

    const rightSet = new Set(rightRaw.map(n => n.id))

    const links = spending
      .filter(c => c.totalActual >= threshold && rightSet.has(String(c.categoryId)))
      .map(c => ({ sourceId: c.account, targetId: String(c.categoryId), value: c.totalActual }))

    const sankeyH = Math.max(400, Math.min(700, leftRaw.length * 60))
    const sankey = layoutSankey(leftRaw, rightRaw, links, sankeyH, 480)

    return {
      sankey,
      total,
      accountTotals: leftRaw,
      catTotals: rightRaw,
    }
  }, [spending, minAmount])

  return (
    <div className="flex-1 overflow-auto bg-background">
      <div className="p-6 space-y-6 max-w-6xl mx-auto">

        {/* Controls */}
        <div className="bg-white rounded-2xl border border-border p-4 shadow-sm flex items-center gap-4">
          <span className="text-sm text-muted-foreground">Min category spend</span>
          <div className="flex items-center gap-2">
            {[0, 100, 500, 1000].map(v => (
              <button
                key={v}
                onClick={() => setMinAmount(v)}
                className={cn(
                  'px-3 py-1.5 text-xs rounded-lg font-medium transition-colors',
                  minAmount === v
                    ? 'bg-primary text-white'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                )}
              >
                {v === 0 ? 'All' : `$${v}+`}
              </button>
            ))}
          </div>
          <span className="ml-auto text-xs text-muted-foreground">
            Showing top {TOP_N} categories by spend · {year}
          </span>
        </div>

        {/* Summary row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {accountTotals.slice(0, 4).map((acc, i) => (
            <div key={acc.id} className="bg-white rounded-2xl border border-border p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: colorFor(acc.id, i) }} />
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide capitalize">
                  {acc.label}
                </p>
              </div>
              <p className="text-lg font-bold text-foreground">{formatCurrencyCompact(acc.value)}</p>
            </div>
          ))}
        </div>

        {/* Sankey */}
        <div className="bg-white rounded-2xl border border-border p-6 shadow-sm">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Money Flow — {year}</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Accounts (left) → spending categories (right)
              </p>
            </div>
            <div className="flex flex-wrap gap-2 justify-end max-w-xs">
              {accountTotals.map((acc, i) => (
                <span key={acc.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="w-2 h-2 rounded-full inline-block" style={{ background: colorFor(acc.id, i) }} />
                  <span className="capitalize">{acc.label}</span>
                </span>
              ))}
            </div>
          </div>

          {isLoading ? (
            <div className="h-64 flex items-center justify-center">
              <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
          ) : total === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-muted-foreground">
              No spending data for {year}
            </div>
          ) : (
            <div className="w-full overflow-x-auto" style={{ color: '#64748b' }}>
              <div style={{ minWidth: 680 }}>
                <SankeyDiagram sankey={sankey} total={total} />
              </div>
            </div>
          )}
        </div>

        {/* Top categories table */}
        {catTotals.length > 0 && (
          <div className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-border">
              <h2 className="text-sm font-semibold text-foreground">Top Categories</h2>
            </div>
            <div className="divide-y divide-border">
              {catTotals.map((cat, i) => {
                const pct = total > 0 ? (cat.value / total) * 100 : 0
                return (
                  <div key={cat.id} className="flex items-center gap-4 px-6 py-3 text-sm hover:bg-muted/20 transition-colors">
                    <span className="w-5 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                    <span className="flex-1 font-medium text-foreground truncate">{cat.label}</span>
                    <div className="w-32 h-1.5 bg-muted rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-indigo-400" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-xs text-muted-foreground w-10 text-right">{pct.toFixed(0)}%</span>
                    <span className="font-semibold text-foreground w-20 text-right tabular-nums">
                      {formatCurrencyCompact(cat.value)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
