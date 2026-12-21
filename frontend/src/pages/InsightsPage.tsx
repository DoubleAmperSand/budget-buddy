import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell, ReferenceLine,
} from 'recharts'
import {
  ChevronRight, ChevronDown, Search, TrendingUp,
  DollarSign, Tag, Store, Filter, X,
} from 'lucide-react'
import { budgetApi, insightsApi } from '@/lib/api'
import {
  formatCurrency, formatCurrencyCompact,
  MONTHS_SHORT, cn,
  DEFAULT_ACCOUNTS, buildAccountLabels, buildAccountColors, buildAccountBadge,
} from '@/lib/utils'
import { useAccounts } from '@/hooks/useAccounts'
import type { BudgetYear, CategorySpend, VendorGroup } from '@/types'

interface InsightsPageProps {
  year: number
  month: number
}

// ─── Stat card ───────────────────────────────────────────────────────────────
function StatCard({
  label, value, sub, icon: Icon, color, bg,
}: {
  label: string; value: string; sub?: string
  icon: React.ElementType; color: string; bg: string
}) {
  return (
    <div className="bg-white rounded-2xl border border-border p-5 shadow-sm flex items-start gap-4">
      <div className={`w-10 h-10 rounded-xl ${bg} flex items-center justify-center flex-shrink-0 mt-0.5`}>
        <Icon className={`w-5 h-5 ${color}`} />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
        <p className={`text-xl font-bold ${color} mt-0.5 truncate`}>{value}</p>
        {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
      </div>
    </div>
  )
}

// ─── Custom chart tooltip ─────────────────────────────────────────────────────
function ChartTooltip({ active, payload, label }: {
  active?: boolean; payload?: { name: string; value: number; fill: string }[]; label?: string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white border border-border rounded-xl shadow-lg p-3 text-sm min-w-[160px]">
      <p className="font-semibold text-foreground mb-2">{label}</p>
      {payload.map(p => (
        <div key={p.name} className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full" style={{ background: p.fill }} />
            <span className="text-muted-foreground">{p.name}</span>
          </div>
          <span className="font-medium">{formatCurrency(p.value)}</span>
        </div>
      ))}
    </div>
  )
}

// ─── Date range helpers ───────────────────────────────────────────────────────

const CURRENT_YEAR = new Date().getFullYear()
const YEAR_OPTIONS = Array.from({ length: 5 }, (_, i) => CURRENT_YEAR - i)

type RangeChip = 'ytd' | 'last12' | 'last6' | 'custom'

// ─── Main page ────────────────────────────────────────────────────────────────
export function InsightsPage({ year: propYear }: InsightsPageProps) {
  const [selectedAccount, setSelectedAccount]   = useState<string>('all')
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null)
  const [selectedMonth, setSelectedMonth]       = useState<number | null>(null)
  const [vendorSearch, setVendorSearch]         = useState('')
  const [expandedVendors, setExpandedVendors]   = useState<Set<string>>(new Set())
  const [rangeChip, setRangeChip]               = useState<RangeChip>('ytd')
  const [customYear, setCustomYear]             = useState<number>(propYear)

  // Resolve which year (and optional month clamp) to use for queries
  const year = rangeChip === 'custom' ? customYear : propYear

  // For "last 6 months" mode, restrict the trend view to last 6 months
  const last6MonthRange = useMemo(() => {
    if (rangeChip !== 'last6') return null
    const now = new Date()
    const months: number[] = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      months.push(d.getMonth() + 1)
    }
    return months
  }, [rangeChip])

  // ── Data fetching ──────────────────────────────────────────────────────────
  const { data: budget } = useQuery<BudgetYear>({
    queryKey: ['budget', year],
    queryFn: () => budgetApi.getBudget(year),
  })

  const spendingParams = {
    account: selectedAccount !== 'all' ? selectedAccount : undefined,
    categoryId: selectedCategory ?? undefined,
  }
  const { data: spending = [], isFetching: spendingLoading } = useQuery<CategorySpend[]>({
    queryKey: ['insights-spending', year, spendingParams],
    queryFn: () => insightsApi.getSpending(year, spendingParams.account, spendingParams.categoryId),
    staleTime: 30_000,
  })

  const vendorParams = {
    account: selectedAccount !== 'all' ? selectedAccount : undefined,
    categoryId: selectedCategory ?? undefined,
    month: selectedMonth ?? undefined,
  }
  const { data: vendors = [], isFetching: vendorsLoading } = useQuery<VendorGroup[]>({
    queryKey: ['insights-vendors', year, vendorParams],
    queryFn: () => insightsApi.getVendors(year, vendorParams),
    staleTime: 30_000,
  })

  const { data: accountList = DEFAULT_ACCOUNTS } = useAccounts()
  const accountLabels = useMemo(() => buildAccountLabels(accountList), [accountList])
  const accountColors = useMemo(() => buildAccountColors(accountList), [accountList])
  const accountBadge = useMemo(() => buildAccountBadge(accountList), [accountList])

  // ── Derived values ─────────────────────────────────────────────────────────

  // Categories for the dropdown, filtered by selected account
  const availableCategories = useMemo(() => {
    if (!budget) return []
    return budget.categories
      .filter(c => selectedAccount === 'all' || c.account === selectedAccount)
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [budget, selectedAccount])

  // Summary stats
  const totalActual  = spending.reduce((s, c) => s + c.totalActual, 0)
  const totalBudget  = spending.reduce((s, c) => s + c.totalBudget, 0)
  const topCategory  = spending[0]
  const vendorCount  = vendors.length

  // Monthly trend chart data (12 months)
  const trendData = useMemo(() => {
    const months = last6MonthRange
      ? MONTHS_SHORT.map((label, i) => ({ label, m: i + 1 })).filter(({ m }) => last6MonthRange.includes(m))
      : MONTHS_SHORT.map((label, i) => ({ label, m: i + 1 }))
    return months.map(({ label, m }) => {
      const actual = spending.reduce((s, c) => s + (c.actualByMonth[m] ?? 0), 0)
      const budget = spending.reduce((s, c) => s + (c.budgetByMonth[m] ?? 0), 0)
      return { month: label, Actual: Math.round(actual), Budget: Math.round(budget) }
    })
  }, [spending, last6MonthRange])

  // Category breakdown — sorted, top 10
  const categoryBreakdown = useMemo(() => {
    if (!selectedMonth) return spending.slice(0, 12)
    return spending
      .map(c => ({
        ...c,
        totalActual: c.actualByMonth[selectedMonth] ?? 0,
        totalBudget: c.budgetByMonth[selectedMonth] ?? 0,
      }))
      .filter(c => c.totalActual > 0 || c.totalBudget > 0)
      .sort((a, b) => b.totalActual - a.totalActual)
      .slice(0, 12)
  }, [spending, selectedMonth])

  // Filtered vendor list
  const filteredVendors = useMemo(() => {
    const q = vendorSearch.toLowerCase().trim()
    if (!q) return vendors
    return vendors.filter(
      v => v.vendorLabel.toLowerCase().includes(q)
        || v.vendorKey.includes(q)
        || v.categoryName?.toLowerCase().includes(q)
    )
  }, [vendors, vendorSearch])

  // ── Helpers ────────────────────────────────────────────────────────────────
  const toggleVendor = (key: string) =>
    setExpandedVendors(prev => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })

  const clearFilters = () => {
    setSelectedAccount('all')
    setSelectedCategory(null)
    setSelectedMonth(null)
    setVendorSearch('')
    setExpandedVendors(new Set())
  }

  const hasFilters = selectedAccount !== 'all' || selectedCategory !== null || selectedMonth !== null

  const pct = totalBudget > 0 ? (totalActual / totalBudget) * 100 : 0
  const variance = totalBudget - totalActual

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex-1 overflow-auto bg-background">
      <div className="p-6 space-y-6 max-w-[1400px] mx-auto">

        {/* ── Date range chips ─────────────────────────────────────────────── */}
        <div className="flex items-center gap-2 flex-wrap">
          {([
            { key: 'ytd',    label: 'This Year' },
            { key: 'last12', label: 'Last 12 Mo' },
            { key: 'last6',  label: 'Last 6 Mo' },
            { key: 'custom', label: 'Custom Year' },
          ] as { key: RangeChip; label: string }[]).map(({ key, label }) => (
            <button
              key={key}
              onClick={() => { setRangeChip(key); setSelectedMonth(null) }}
              className={cn(
                'px-3 py-1.5 text-xs rounded-lg font-medium transition-colors',
                rangeChip === key
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-white border border-border text-muted-foreground hover:text-foreground'
              )}
            >
              {label}
            </button>
          ))}
          {rangeChip === 'custom' && (
            <select
              value={customYear}
              onChange={e => setCustomYear(parseInt(e.target.value))}
              className="text-xs border border-border rounded-lg px-3 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              {YEAR_OPTIONS.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          )}
          <span className="ml-2 text-xs text-muted-foreground">
            Showing: <strong>{
              rangeChip === 'last6' ? 'Last 6 months' :
              rangeChip === 'last12' ? 'Last 12 months' :
              rangeChip === 'custom' ? String(customYear) :
              `${year} YTD`
            }</strong>
          </span>
        </div>

        {/* ── Filter bar ──────────────────────────────────────────────────── */}
        <div className="bg-white rounded-2xl border border-border p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Filter className="w-4 h-4" />
              Filter
            </div>

            {/* Account */}
            <select
              value={selectedAccount}
              onChange={e => {
                setSelectedAccount(e.target.value)
                setSelectedCategory(null)
              }}
              className="text-sm border border-border rounded-lg px-3 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="all">All Accounts</option>
              {accountList.map(a => (
                <option key={a.id} value={a.id}>{a.label}</option>
              ))}
            </select>

            {/* Category */}
            <select
              value={selectedCategory ?? ''}
              onChange={e => setSelectedCategory(e.target.value ? parseInt(e.target.value) : null)}
              className="text-sm border border-border rounded-lg px-3 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">All Categories</option>
              {availableCategories.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>

            {/* Month */}
            <select
              value={selectedMonth ?? ''}
              onChange={e => setSelectedMonth(e.target.value ? parseInt(e.target.value) : null)}
              className="text-sm border border-border rounded-lg px-3 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">Full Year</option>
              {MONTHS_SHORT.map((m, i) => (
                <option key={i + 1} value={i + 1}>{m}</option>
              ))}
            </select>

            {/* Vendor search */}
            <div className="flex items-center gap-2 border border-border rounded-lg px-3 py-1.5 bg-background flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
              <input
                type="text"
                placeholder="Search vendors…"
                value={vendorSearch}
                onChange={e => setVendorSearch(e.target.value)}
                className="text-sm bg-transparent outline-none w-full placeholder:text-muted-foreground"
              />
              {vendorSearch && (
                <button onClick={() => setVendorSearch('')}>
                  <X className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" />
                </button>
              )}
            </div>

            {hasFilters && (
              <button
                onClick={clearFilters}
                className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg hover:bg-muted transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        {/* ── Summary cards ────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Total Spent"
            value={formatCurrency(totalActual)}
            sub={selectedMonth ? MONTHS_SHORT[selectedMonth - 1] : `${year} YTD`}
            icon={DollarSign}
            color="text-indigo-600"
            bg="bg-indigo-50"
          />
          <StatCard
            label={variance >= 0 ? 'Under Budget' : 'Over Budget'}
            value={formatCurrency(Math.abs(variance))}
            sub={totalBudget > 0 ? `${pct.toFixed(0)}% of $${Math.round(totalBudget / 1000)}k budget used` : 'No budget set'}
            icon={TrendingUp}
            color={variance >= 0 ? 'text-emerald-600' : 'text-red-600'}
            bg={variance >= 0 ? 'bg-emerald-50' : 'bg-red-50'}
          />
          <StatCard
            label="Top Category"
            value={topCategory?.categoryName ?? '—'}
            sub={topCategory ? formatCurrency(topCategory.totalActual) : undefined}
            icon={Tag}
            color="text-amber-600"
            bg="bg-amber-50"
          />
          <StatCard
            label="Unique Vendors"
            value={String(vendorCount)}
            sub={`${vendors.reduce((s, v) => s + v.transactionCount, 0)} transactions`}
            icon={Store}
            color="text-purple-600"
            bg="bg-purple-50"
          />
        </div>

        {/* ── Charts row ───────────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Monthly trend */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-border p-6 shadow-sm">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Monthly Spending</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {selectedCategory
                    ? spending.find(c => c.categoryId === selectedCategory)?.categoryName
                    : selectedAccount !== 'all' ? (accountLabels[selectedAccount] ?? selectedAccount) : 'All accounts'
                  } — actual vs budget
                </p>
              </div>
              {spendingLoading && (
                <div className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              )}
            </div>
            {trendData.every(d => d.Actual === 0 && d.Budget === 0) ? (
              <div className="h-[220px] flex items-center justify-center text-sm text-muted-foreground">
                No spending data for current selection
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={trendData} barSize={10} barGap={3}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false} tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={v => v >= 1000 ? `$${(v / 1000).toFixed(0)}k` : `$${v}`}
                    axisLine={false} tickLine={false} width={48}
                  />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: '#f8fafc' }} />
                  <Bar dataKey="Budget" fill="#e2e8f0" radius={[3, 3, 0, 0]} name="Budget" />
                  <Bar dataKey="Actual" radius={[3, 3, 0, 0]} name="Actual">
                    {trendData.map((entry, i) => (
                      <Cell
                        key={i}
                        fill={entry.Actual > entry.Budget && entry.Budget > 0 ? '#ef4444' : '#6366f1'}
                      />
                    ))}
                  </Bar>
                  {selectedMonth && (
                    <ReferenceLine
                      x={MONTHS_SHORT[selectedMonth - 1]}
                      stroke="#6366f1"
                      strokeDasharray="4 2"
                      strokeWidth={1.5}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Category breakdown */}
          <div className="bg-white rounded-2xl border border-border p-6 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Category Breakdown</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {selectedMonth ? MONTHS_SHORT[selectedMonth - 1] : 'Full year'} — top {categoryBreakdown.length}
                </p>
              </div>
            </div>
            {categoryBreakdown.length === 0 ? (
              <div className="h-[200px] flex items-center justify-center text-sm text-muted-foreground">
                No data
              </div>
            ) : (
              <div className="space-y-3 overflow-y-auto max-h-[240px] pr-1">
                {categoryBreakdown.map(cat => {
                  const barPct = totalActual > 0 ? (cat.totalActual / totalActual) * 100 : 0
                  const color = accountColors[cat.account] ?? '#6366f1'
                  const isSelected = selectedCategory === cat.categoryId
                  return (
                    <button
                      key={cat.categoryId}
                      onClick={() => setSelectedCategory(isSelected ? null : cat.categoryId)}
                      className={cn(
                        'w-full text-left group transition-colors rounded-lg px-2 py-1.5',
                        isSelected ? 'bg-primary/5 ring-1 ring-primary/20' : 'hover:bg-muted/60'
                      )}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-foreground truncate pr-2">
                          {cat.categoryName}
                        </span>
                        <span className="text-xs text-muted-foreground whitespace-nowrap">
                          {formatCurrencyCompact(cat.totalActual)}
                        </span>
                      </div>
                      <div className="w-full bg-muted rounded-full h-1.5">
                        <div
                          className="h-1.5 rounded-full transition-all duration-300"
                          style={{ width: `${Math.min(barPct, 100)}%`, background: color }}
                        />
                      </div>
                      <div className="flex items-center justify-between mt-0.5">
                        <span className={cn('text-[10px]', accountBadge[cat.account] ?? '', 'px-1.5 py-0.5 rounded-full')}>
                          {accountLabels[cat.account] ?? cat.account}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {barPct.toFixed(0)}% of total
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* ── Vendor breakdown table ───────────────────────────────────────── */}
        <div className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-border">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Vendor Breakdown</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {filteredVendors.length} vendors
                {vendorSearch ? ` matching "${vendorSearch}"` : ''}
                {vendorsLoading && ' · updating…'}
              </p>
            </div>
            {vendorSearch && (
              <button
                onClick={() => setVendorSearch('')}
                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" /> Clear search
              </button>
            )}
          </div>

          {filteredVendors.length === 0 ? (
            <div className="py-16 flex flex-col items-center gap-2 text-muted-foreground">
              <Store className="w-8 h-8 opacity-30" />
              <p className="text-sm">No vendors found</p>
              {vendorSearch && <p className="text-xs">Try a different search term</p>}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {/* Header */}
              <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_40px] px-6 py-2 bg-muted/30 text-xs font-medium text-muted-foreground uppercase tracking-wide">
                <div>Vendor</div>
                <div className="text-right">Transactions</div>
                <div className="text-right">Total</div>
                <div className="text-right">Avg / txn</div>
                <div>Category</div>
                <div />
              </div>

              {filteredVendors.map(vendor => {
                const isExpanded = expandedVendors.has(vendor.vendorKey)
                const barPct = totalActual > 0 ? (vendor.totalAmount / totalActual) * 100 : 0

                return (
                  <div key={vendor.vendorKey}>
                    {/* Vendor summary row */}
                    <button
                      onClick={() => toggleVendor(vendor.vendorKey)}
                      className="w-full grid grid-cols-[2fr_1fr_1fr_1fr_1fr_40px] px-6 py-3 hover:bg-muted/40 transition-colors text-sm items-center text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Spend bar */}
                        <div className="w-16 h-1.5 bg-muted rounded-full flex-shrink-0">
                          <div
                            className="h-1.5 bg-indigo-400 rounded-full"
                            style={{ width: `${Math.min(barPct * 5, 100)}%` }}
                          />
                        </div>
                        <span className="font-medium text-foreground truncate">{vendor.vendorLabel}</span>
                      </div>
                      <div className="text-right text-muted-foreground">{vendor.transactionCount}</div>
                      <div className="text-right font-semibold">{formatCurrency(vendor.totalAmount)}</div>
                      <div className="text-right text-muted-foreground">{formatCurrency(vendor.avgAmount)}</div>
                      <div>
                        {vendor.categoryName ? (
                          <span className="text-xs bg-muted text-foreground px-2 py-0.5 rounded-full truncate block max-w-[140px]">
                            {vendor.categoryName}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </div>
                      <div className="flex justify-center">
                        {isExpanded
                          ? <ChevronDown className="w-4 h-4 text-muted-foreground" />
                          : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                      </div>
                    </button>

                    {/* Expanded transaction list */}
                    {isExpanded && (
                      <div className="bg-muted/20 border-t border-border">
                        <div className="grid grid-cols-[1fr_2fr_1fr_1fr] px-10 py-1.5 text-[11px] font-medium text-muted-foreground uppercase tracking-wide border-b border-border/50">
                          <div>Date</div>
                          <div>Description</div>
                          <div className="text-right">Amount</div>
                          <div>Notes</div>
                        </div>
                        {vendor.transactions.map(tx => (
                          <div
                            key={tx.id}
                            className="grid grid-cols-[1fr_2fr_1fr_1fr] px-10 py-2 text-xs border-b border-border/30 last:border-0 hover:bg-muted/30"
                          >
                            <div className="text-muted-foreground">
                              {new Date(tx.date).toLocaleDateString('en-NZ', {
                                day: 'numeric', month: 'short',
                              })}
                            </div>
                            <div className="text-foreground truncate pr-4">{tx.description}</div>
                            <div className={cn(
                              'text-right font-medium',
                              tx.amount < 0 ? 'text-red-600' : 'text-emerald-600'
                            )}>
                              {formatCurrency(Math.abs(tx.amount))}
                            </div>
                            <div className="text-muted-foreground truncate">
                              {tx.notes ?? '—'}
                            </div>
                          </div>
                        ))}
                        {/* Subtotal */}
                        <div className="grid grid-cols-[1fr_2fr_1fr_1fr] px-10 py-2 text-xs font-semibold bg-muted/40">
                          <div className="text-muted-foreground col-span-2">
                            {vendor.transactionCount} transaction{vendor.transactionCount !== 1 ? 's' : ''}
                          </div>
                          <div className="text-right">{formatCurrency(vendor.totalAmount)}</div>
                          <div />
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
