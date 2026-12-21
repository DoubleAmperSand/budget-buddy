import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, ReferenceDot,
} from 'recharts'
import { PiggyBank, TrendingUp, Landmark, Percent, Calculator, Clock } from 'lucide-react'
import { budgetApi, akahuApi } from '@/lib/api'
import { formatCurrency, formatCurrencyCompact, MONTHS_SHORT, DEFAULT_ACCOUNTS, COLOR_PALETTE } from '@/lib/utils'
import { useAccounts } from '@/hooks/useAccounts'
import { formatDistanceToNow } from 'date-fns'
import type { YearSummary, AkahuAccount } from '@/types'

interface Props { year: number; month: number }

// ─── Compound interest engine ─────────────────────────────────────────────────
function projectValue(principal: number, monthly: number, annualRate: number, years: number): number {
  const r = annualRate / 100 / 12 // monthly rate
  const n = years * 12
  if (n === 0) return principal
  if (r === 0) return principal + monthly * n
  const principalFV = principal * Math.pow(1 + r, n)
  const contributionFV = monthly > 0 ? monthly * (Math.pow(1 + r, n) - 1) / r : 0
  return principalFV + contributionFV
}

function totalContributed(principal: number, monthly: number, years: number): number {
  return principal + monthly * 12 * years
}

// ─── Projection milestone card ────────────────────────────────────────────────
function MilestoneCard({
  years, value, contributed, rate,
}: {
  years: number; value: number; contributed: number; rate: number
}) {
  const interest = value - contributed
  const multiple = contributed > 0 ? value / contributed : 0

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm p-6 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
            <Landmark className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Projection</p>
            <p className="text-lg font-bold text-foreground">{years} Years</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">at {rate}% p.a.</p>
          <p className="text-xs text-muted-foreground">{years === 10 ? 'Short-term' : years === 20 ? 'Medium-term' : 'Long-term'}</p>
        </div>
      </div>

      {/* Final value — the hero number */}
      <div className="bg-primary/5 rounded-xl p-4 text-center">
        <p className="text-xs text-muted-foreground mb-1">Projected value</p>
        <p className="text-2xl font-bold text-primary">{formatCurrencyCompact(value)}</p>
        {multiple > 1 && (
          <p className="text-xs text-primary/70 mt-0.5">{multiple.toFixed(1)}× your contributions</p>
        )}
      </div>

      {/* Breakdown */}
      <div className="space-y-2 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Total contributed</span>
          <span className="font-medium tabular-nums">{formatCurrencyCompact(contributed)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Interest earned</span>
          <span className="font-semibold tabular-nums text-emerald-700">+{formatCurrencyCompact(Math.max(0, interest))}</span>
        </div>
      </div>

      {/* Interest vs principal bar */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Principal</span>
          <span>Growth</span>
        </div>
        <div className="h-2 bg-muted rounded-full overflow-hidden flex">
          <div
            className="h-full bg-primary/70 transition-all duration-700"
            style={{ width: `${Math.min(100, (contributed / value) * 100)}%` }}
          />
          <div className="h-full bg-emerald-500 flex-1" />
        </div>
        <div className="flex justify-between text-xs">
          <span className="text-primary/70 font-medium">{value > 0 ? ((contributed / value) * 100).toFixed(0) : 0}%</span>
          <span className="text-emerald-700 font-medium">{value > 0 ? (((value - contributed) / value) * 100).toFixed(0) : 0}%</span>
        </div>
      </div>
    </div>
  )
}

// ─── Custom chart tooltip ─────────────────────────────────────────────────────
function ChartTooltip({ active, payload, label }: {
  active?: boolean
  payload?: { name: string; value: number; fill?: string; color?: string }[]
  label?: string | number
}) {
  if (!active || !payload?.length) return null
  const total = payload.reduce((s, p) => s + p.value, 0)
  return (
    <div className="bg-white border border-border rounded-xl shadow-lg p-3 text-sm min-w-[200px]">
      <p className="font-semibold text-foreground mb-2">Year {label}</p>
      {payload.map(p => (
        <div key={p.name} className="flex items-center justify-between gap-4 py-0.5">
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: p.fill ?? p.color }} />
            <span className="text-muted-foreground">{p.name}</span>
          </div>
          <span className="font-medium tabular-nums">{formatCurrencyCompact(p.value)}</span>
        </div>
      ))}
      <div className="mt-2 pt-2 border-t border-border flex justify-between font-semibold">
        <span>Total</span>
        <span className="text-primary tabular-nums">{formatCurrencyCompact(total)}</span>
      </div>
    </div>
  )
}

// ─── Investment account balances panel ───────────────────────────────────────
function InvestmentBalances() {
  const { data: accountList = DEFAULT_ACCOUNTS } = useAccounts()
  const savingsAccounts = accountList.filter(a => a.accountType === 'savings')

  const { data: akahuData } = useQuery({
    queryKey: ['akahu-accounts'],
    queryFn: akahuApi.accounts,
    retry: false,
  })

  // Match Akahu accounts that are mapped to savings-type budget accounts and have a balance
  const balanceRows = useMemo(() => {
    if (!akahuData?.accounts) return []
    return (akahuData.accounts as AkahuAccount[])
      .filter(a => a.budgetAccount && a.balance != null && savingsAccounts.some(s => s.id === a.budgetAccount))
      .map(a => {
        const budgetAcc = savingsAccounts.find(s => s.id === a.budgetAccount)
        return { akahu: a, budget: budgetAcc }
      })
  }, [akahuData, savingsAccounts])

  if (savingsAccounts.length === 0) return null

  const totalBalance = balanceRows.reduce((sum, r) => sum + (r.akahu.balance ?? 0), 0)

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm overflow-hidden">
      <div className="px-6 py-5 border-b border-border flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center">
          <TrendingUp className="w-5 h-5 text-emerald-600" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">Investment &amp; Savings Balances</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Current balances synced from Akahu</p>
        </div>
        {totalBalance > 0 && (
          <div className="ml-auto text-right">
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="text-xl font-bold text-emerald-700 tabular-nums">{formatCurrencyCompact(totalBalance)}</p>
          </div>
        )}
      </div>

      {balanceRows.length === 0 ? (
        <div className="px-6 py-8 text-center text-sm text-muted-foreground">
          {savingsAccounts.length > 0
            ? 'No balances synced yet — go to Import and click refresh on your savings/investment accounts.'
            : 'No savings accounts connected via Akahu.'}
        </div>
      ) : (
        <div className="divide-y divide-border/40">
          {balanceRows.map(({ akahu, budget }) => {
            const palette = COLOR_PALETTE[budget?.color ?? 'purple'] ?? COLOR_PALETTE.purple
            return (
              <div key={akahu.id} className="px-6 py-4 flex items-center gap-4">
                <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: palette.hex }} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground">{akahu.name}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${palette.badge}`}>{budget?.label}</span>
                    <span className="text-xs text-muted-foreground">{akahu.bankName}</span>
                    {akahu.balanceUpdatedAt && (
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDistanceToNow(new Date(akahu.balanceUpdatedAt), { addSuffix: true })}
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-lg font-bold text-emerald-700 tabular-nums">{formatCurrency(akahu.balance)}</p>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────
export function SavingsPage({ year, month }: Props) {
  const { data: summary } = useQuery<YearSummary>({
    queryKey: ['summary', year],
    queryFn: () => budgetApi.getSummary(year),
  })

  // Current year savings actuals (YTD)
  const savingsActuals = useMemo(() => {
    if (!summary) return { total: 0, byMonth: [] as { month: string; actual: number; budget: number }[] }
    let total = 0
    const byMonth = Array.from({ length: month }, (_, i) => {
      const m = i + 1
      const actual = summary.savings?.[m]?.actual ?? 0
      const budget = summary.savings?.[m]?.budget ?? 0
      total += actual
      return { month: MONTHS_SHORT[i], actual, budget }
    })
    return { total, byMonth }
  }, [summary, month])

  // ── Simulation state ──
  const [principal, setPrincipal]   = useState<string>('10000')
  const [monthly,   setMonthly]     = useState<string>('1000')
  const [rate,      setRate]        = useState<number>(7)

  const principalNum = parseFloat(principal.replace(/,/g, '')) || 0
  const monthlyNum   = parseFloat(monthly.replace(/,/g, ''))   || 0

  // Milestones
  const milestones = useMemo(() => [10, 20, 30].map(years => ({
    years,
    value:       projectValue(principalNum, monthlyNum, rate, years),
    contributed: totalContributed(principalNum, monthlyNum, years),
  })), [principalNum, monthlyNum, rate])

  // Full 30-year chart data (yearly points)
  const chartData = useMemo(() =>
    Array.from({ length: 31 }, (_, yr) => ({
      year:        yr,
      principal:   totalContributed(principalNum, monthlyNum, yr),
      interest:    Math.max(0, projectValue(principalNum, monthlyNum, rate, yr) - totalContributed(principalNum, monthlyNum, yr)),
    })),
    [principalNum, monthlyNum, rate]
  )

  return (
    <div className="flex-1 overflow-auto p-4 lg:p-8 space-y-8 max-w-6xl">

      {/* ── Investment & savings balances ── */}
      <InvestmentBalances />

      {/* ── Current savings activity ── */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-6 py-5 border-b border-border flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center">
            <PiggyBank className="w-5 h-5 text-purple-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Savings Activity — {year}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Reconciled amounts matched to your Savings budget categories
            </p>
          </div>
          <div className="ml-auto text-right">
            <p className="text-xs text-muted-foreground">YTD Total</p>
            <p className="text-xl font-bold text-purple-700 tabular-nums">{formatCurrencyCompact(savingsActuals.total)}</p>
          </div>
        </div>
        {savingsActuals.byMonth.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="px-6 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Month</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Budget</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Actual</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Variance</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-48">Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {savingsActuals.byMonth.map(row => {
                  const variance = row.actual - row.budget
                  const pct = row.budget > 0 ? Math.min(100, (row.actual / row.budget) * 100) : (row.actual > 0 ? 100 : 0)
                  return (
                    <tr key={row.month} className="hover:bg-muted/20 transition-colors">
                      <td className="px-6 py-3 font-medium text-foreground">{row.month}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                        {row.budget > 0 ? formatCurrency(row.budget) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium text-purple-700">
                        {row.actual > 0 ? formatCurrency(row.actual) : '—'}
                      </td>
                      <td className={`px-4 py-3 text-right tabular-nums text-sm ${variance >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        {row.budget === 0 && row.actual === 0 ? '—' : (variance >= 0 ? '+' : '') + formatCurrency(variance)}
                      </td>
                      <td className="px-6 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full bg-purple-500 transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs text-muted-foreground w-8 text-right">{pct.toFixed(0)}%</span>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border bg-muted/30">
                  <td className="px-6 py-3 text-xs font-semibold text-muted-foreground">YTD Total</td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold text-muted-foreground">
                    {formatCurrency(savingsActuals.byMonth.reduce((s, r) => s + r.budget, 0))}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-bold text-purple-700">
                    {formatCurrency(savingsActuals.total)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold text-muted-foreground" colSpan={2}>—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="px-6 py-10 text-center text-sm text-muted-foreground">
            No savings data for {year} yet — make sure transactions are reconciled to a Savings category.
          </div>
        )}
      </div>

      {/* ── Investment simulator ── */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm">
        <div className="px-6 py-5 border-b border-border flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center">
            <Calculator className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Investment Growth Simulator</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Compound interest projections across 10, 20 and 30 year horizons
            </p>
          </div>
        </div>

        <div className="p-6 space-y-8">
          {/* ── Inputs ── */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {/* Starting balance */}
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-2 block">Starting Balance</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">$</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={principal}
                  onChange={e => setPrincipal(e.target.value)}
                  className="w-full pl-7 pr-4 py-2.5 text-sm border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium"
                  placeholder="10,000"
                />
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">Your current lump sum to invest</p>
            </div>

            {/* Monthly contribution */}
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-2 block">Monthly Contribution</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">$</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={monthly}
                  onChange={e => setMonthly(e.target.value)}
                  className="w-full pl-7 pr-4 py-2.5 text-sm border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium"
                  placeholder="1,000"
                />
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">Regular monthly addition</p>
            </div>

            {/* Annual return rate */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium text-muted-foreground">Annual Return Rate</label>
                <span className="text-sm font-bold text-primary">{rate}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={15}
                step={0.5}
                value={rate}
                onChange={e => setRate(parseFloat(e.target.value))}
                className="w-full accent-primary h-2 cursor-pointer"
              />
              <div className="flex justify-between text-xs text-muted-foreground mt-1.5">
                <span>1% (conservative)</span>
                <span>15% (aggressive)</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {[
                  { label: 'Term deposit ~4%', v: 4 },
                  { label: 'Index fund ~7%', v: 7 },
                  { label: 'Growth ~10%', v: 10 },
                ].map(({ label, v }) => (
                  <button
                    key={v}
                    onClick={() => setRate(v)}
                    className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                      rate === v
                        ? 'bg-primary text-white border-primary'
                        : 'border-border text-muted-foreground hover:border-primary hover:text-primary'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ── Milestone cards ── */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {milestones.map(m => (
              <MilestoneCard key={m.years} {...m} rate={rate} />
            ))}
          </div>

          {/* ── Growth chart ── */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">30-Year Growth Curve</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Principal contributions (purple) vs interest compounded (green) over time
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-primary/70" /> Principal</div>
                <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-emerald-500" /> Interest</div>
              </div>
            </div>
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={chartData} margin={{ top: 5, right: 10, bottom: 5, left: 10 }}>
                <defs>
                  <linearGradient id="principalGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#6366f1" stopOpacity={0.7} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0.2} />
                  </linearGradient>
                  <linearGradient id="interestGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#10b981" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.2} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis
                  dataKey="year"
                  tick={{ fontSize: 12, fill: '#94a3b8' }}
                  tickFormatter={v => v === 0 ? 'Now' : `Yr ${v}`}
                  axisLine={false}
                  tickLine={false}
                  interval={4}
                />
                <YAxis
                  tickFormatter={formatCurrencyCompact}
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                  width={72}
                />
                <Tooltip content={<ChartTooltip />} />
                {/* Milestone reference lines */}
                {[10, 20, 30].map(yr => (
                  <ReferenceLine
                    key={yr}
                    x={yr}
                    stroke="#e2e8f0"
                    strokeDasharray="4 4"
                    label={{ value: `${yr}yr`, position: 'insideTopRight', fontSize: 11, fill: '#94a3b8' }}
                  />
                ))}
                <Area
                  type="monotone"
                  dataKey="principal"
                  name="Principal"
                  stackId="1"
                  stroke="#6366f1"
                  fill="url(#principalGrad)"
                  strokeWidth={1.5}
                />
                <Area
                  type="monotone"
                  dataKey="interest"
                  name="Interest"
                  stackId="1"
                  stroke="#10b981"
                  fill="url(#interestGrad)"
                  strokeWidth={1.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* ── Year-by-year table ── */}
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-3">Year-by-Year Detail</h3>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/30 border-b border-border">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Year</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Contributed</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Interest Earned</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Portfolio Value</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Return Multiple</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {chartData
                    .filter(d => d.year > 0 && d.year % 5 === 0)
                    .map(d => {
                      const total = d.principal + d.interest
                      const multiple = d.principal > 0 ? total / d.principal : 0
                      const isMilestone = [10, 20, 30].includes(d.year)
                      return (
                        <tr
                          key={d.year}
                          className={`transition-colors ${isMilestone ? 'bg-primary/5 font-semibold' : 'hover:bg-muted/20'}`}
                        >
                          <td className="px-4 py-2.5">
                            Year {d.year}
                            {isMilestone && (
                              <span className="ml-2 text-xs px-1.5 py-0.5 bg-primary/20 text-primary rounded-full">milestone</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                            {formatCurrencyCompact(d.principal)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                            +{formatCurrencyCompact(d.interest)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums font-bold text-primary">
                            {formatCurrencyCompact(total)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            <span className={`text-xs px-2 py-0.5 rounded-full ${multiple >= 2 ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>
                              {multiple.toFixed(2)}×
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      </div>
    </div>
  )
}
