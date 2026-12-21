import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Cell,
} from 'recharts'
import {
  TrendingUp, TrendingDown, DollarSign, Percent,
  ArrowUp, ArrowDown, Minus,
} from 'lucide-react'
import { budgetApi } from '@/lib/api'
import { formatCurrency, formatCurrencyCompact, MONTHS_SHORT, MONTHS, COLOR_PALETTE } from '@/lib/utils'
import { useAccounts } from '@/hooks/useAccounts'
import type { YearSummary } from '@/types'

interface Props { year: number; month: number }

// ─── Stat card ────────────────────────────────────────────────────────────────
function StatCard({
  label, value, sub, icon: Icon, iconBg, iconColor, valueColor,
}: {
  label: string; value: string; sub?: string
  icon: React.ElementType; iconBg: string; iconColor: string; valueColor?: string
}) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border p-5 shadow-sm flex items-start gap-4">
      <div className={`w-10 h-10 rounded-xl ${iconBg} flex items-center justify-center flex-shrink-0 mt-0.5`}>
        <Icon className={`w-5 h-5 ${iconColor}`} />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
        <p className={`text-xl font-bold mt-0.5 truncate ${valueColor ?? 'text-foreground'}`}>{value}</p>
        {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
      </div>
    </div>
  )
}

// ─── Custom tooltip ───────────────────────────────────────────────────────────
function ChartTooltip({ active, payload, label }: {
  active?: boolean
  payload?: { name: string; value: number; fill?: string; stroke?: string; color?: string }[]
  label?: string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white border border-border rounded-xl shadow-lg p-3 text-sm min-w-[190px]">
      <p className="font-semibold text-foreground mb-2">{label}</p>
      {payload.map((p) => {
        const color = p.fill ?? p.stroke ?? p.color ?? '#888'
        return (
          <div key={p.name} className="flex items-center justify-between gap-4 py-0.5">
            <div className="flex items-center gap-1.5">
              <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: color }} />
              <span className="text-muted-foreground">{p.name}</span>
            </div>
            <span className={`font-medium ${p.name === 'Net P&L' ? (p.value >= 0 ? 'text-emerald-600' : 'text-red-600') : 'text-foreground'}`}>
              {formatCurrency(p.value)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────
export function ProfitLossPage({ year, month }: Props) {
  const { data: accounts = [] } = useAccounts()
  // Income accounts vs spending accounts. Savings accounts are money kept,
  // not spent, so they sit outside profit & loss.
  const incomeIds  = useMemo(() => accounts.filter(a => a.accountType === 'income').map(a => a.id), [accounts])
  const expenseAccounts = useMemo(
    () => accounts.filter(a => a.accountType === 'transaction' || a.accountType === 'budget'),
    [accounts],
  )
  const { data: summary, isLoading } = useQuery<YearSummary>({
    queryKey: ['summary', year],
    queryFn: () => budgetApi.getSummary(year),
  })

  // Build month-by-month chart data
  const chartData = useMemo(() => {
    if (!summary) return []
    return Array.from({ length: 12 }, (_, i) => {
      const m = i + 1
      const pick = (id: string, k: 'actual' | 'budget') => summary[id]?.[m]?.[k] ?? 0
      const income = incomeIds.reduce((t, id) => t + pick(id, 'actual'), 0)
      const byAccount: Record<string, number> = {}
      for (const a of expenseAccounts) byAccount[a.id] = pick(a.id, 'actual')
      const expenses = Object.values(byAccount).reduce((t, v) => t + v, 0)
      const net      = income - expenses

      const budgetIncome   = incomeIds.reduce((t, id) => t + pick(id, 'budget'), 0)
      const budgetExpenses = expenseAccounts.reduce((t, a) => t + pick(a.id, 'budget'), 0)
      const budgetNet = budgetIncome - budgetExpenses

      return {
        month: MONTHS_SHORT[i],
        fullMonth: MONTHS[i],
        income,
        expenses,
        net,
        budgetNet,
        byAccount,
        isFuture: m > month,
      }
    })
  }, [summary, month, incomeIds, expenseAccounts])

  // YTD totals (months 1..current only)
  const ytd = useMemo(() => {
    const active = chartData.filter(d => !d.isFuture)
    const income   = active.reduce((s, d) => s + d.income, 0)
    const expenses = active.reduce((s, d) => s + d.expenses, 0)
    const net      = income - expenses
    const savingsRate = income > 0 ? (net / income) * 100 : 0
    const avgMonthlyNet = active.length > 0 ? net / active.length : 0
    return { income, expenses, net, savingsRate, avgMonthlyNet }
  }, [chartData])

  // Monthly breakdown table
  const tableRows = useMemo(
    () => chartData.filter(d => !d.isFuture),
    [chartData]
  )

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-sm text-muted-foreground">Loading…</div>
      </div>
    )
  }

  const netPositive = ytd.net >= 0

  return (
    <div className="flex-1 overflow-auto p-4 lg:p-8 space-y-8 max-w-6xl">

      {/* ── Stat cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Income (YTD)"
          value={formatCurrencyCompact(ytd.income)}
          sub={`${month} month${month !== 1 ? 's' : ''} of data`}
          icon={ArrowUp}
          iconBg="bg-blue-50"
          iconColor="text-blue-600"
          valueColor="text-blue-700"
        />
        <StatCard
          label="Total Expenses (YTD)"
          value={formatCurrencyCompact(ytd.expenses)}
          sub={expenseAccounts.map(a => a.label).join(' + ') || 'Spending accounts'}
          icon={ArrowDown}
          iconBg="bg-red-50"
          iconColor="text-red-500"
          valueColor="text-red-600"
        />
        <StatCard
          label="Net Profit / Loss"
          value={formatCurrencyCompact(Math.abs(ytd.net))}
          sub={netPositive ? 'Surplus — ahead of expenses' : 'Deficit — expenses exceed income'}
          icon={netPositive ? TrendingUp : TrendingDown}
          iconBg={netPositive ? 'bg-emerald-50' : 'bg-red-50'}
          iconColor={netPositive ? 'text-emerald-600' : 'text-red-500'}
          valueColor={netPositive ? 'text-emerald-700' : 'text-red-600'}
        />
        <StatCard
          label="Savings Rate"
          value={`${ytd.savingsRate.toFixed(1)}%`}
          sub={`${formatCurrencyCompact(ytd.avgMonthlyNet)}/month avg`}
          icon={Percent}
          iconBg={ytd.savingsRate >= 20 ? 'bg-emerald-50' : ytd.savingsRate >= 10 ? 'bg-amber-50' : 'bg-red-50'}
          iconColor={ytd.savingsRate >= 20 ? 'text-emerald-600' : ytd.savingsRate >= 10 ? 'text-amber-600' : 'text-red-500'}
          valueColor={ytd.savingsRate >= 20 ? 'text-emerald-700' : ytd.savingsRate >= 10 ? 'text-amber-700' : 'text-red-600'}
        />
      </div>

      {/* ── Monthly chart ── */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm p-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-base font-semibold text-foreground">Monthly Income vs Expenses</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Actual figures · faded months are future · net P&L line
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-blue-500" /> Income</div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-red-400" /> Expenses</div>
            <div className="flex items-center gap-1.5"><div className="w-4 h-0.5 bg-emerald-500" /> Net P&L</div>
          </div>
        </div>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={chartData} margin={{ top: 5, right: 10, bottom: 5, left: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
            <XAxis
              dataKey="month"
              tick={{ fontSize: 12, fill: '#94a3b8' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tickFormatter={formatCurrencyCompact}
              tick={{ fontSize: 11, fill: '#94a3b8' }}
              axisLine={false}
              tickLine={false}
              width={70}
            />
            <Tooltip content={<ChartTooltip />} />
            <ReferenceLine y={0} stroke="#e2e8f0" strokeWidth={1} />
            <Bar dataKey="income" name="Income" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={32}>
              {chartData.map((entry, i) => (
                <Cell key={i} fill={entry.isFuture ? '#bfdbfe' : '#3b82f6'} />
              ))}
            </Bar>
            <Bar dataKey="expenses" name="Expenses" fill="#f87171" radius={[4, 4, 0, 0]} maxBarSize={32}>
              {chartData.map((entry, i) => (
                <Cell key={i} fill={entry.isFuture ? '#fecaca' : '#f87171'} />
              ))}
            </Bar>
            <Line
              dataKey="net"
              name="Net P&L"
              type="monotone"
              stroke="#10b981"
              strokeWidth={2}
              dot={{ r: 4, fill: '#10b981', strokeWidth: 0 }}
              activeDot={{ r: 6 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* ── Monthly detail table + expense breakdown side by side ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Monthly table */}
        <div className="lg:col-span-2 bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-border">
            <h2 className="text-base font-semibold text-foreground">Month-by-Month Breakdown</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Actual income and spending by month</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Month</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Income</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Expenses</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Net</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {tableRows.map((row) => {
                  const rate = row.income > 0 ? ((row.net / row.income) * 100) : 0
                  const isProfit = row.net >= 0
                  return (
                    <tr key={row.month} className="hover:bg-muted/20 transition-colors">
                      <td className="px-5 py-3 font-medium text-foreground">{row.fullMonth}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-blue-700 font-medium">
                        {row.income > 0 ? formatCurrency(row.income) : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-red-600 font-medium">
                        {row.expenses > 0 ? formatCurrency(row.expenses) : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className={`px-4 py-3 text-right tabular-nums font-semibold ${isProfit ? 'text-emerald-700' : 'text-red-600'}`}>
                        {row.income === 0 && row.expenses === 0
                          ? <span className="text-muted-foreground font-normal">—</span>
                          : (isProfit ? '+' : '') + formatCurrency(row.net)
                        }
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs">
                        {row.income > 0
                          ? <span className={rate >= 20 ? 'text-emerald-700 font-medium' : rate >= 0 ? 'text-amber-700' : 'text-red-600'}>
                              {rate.toFixed(0)}%
                            </span>
                          : <span className="text-muted-foreground">—</span>
                        }
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border bg-muted/30">
                  <td className="px-5 py-3 text-xs font-semibold text-muted-foreground">YTD Total</td>
                  <td className="px-4 py-3 text-right tabular-nums font-bold text-blue-700">{formatCurrency(ytd.income)}</td>
                  <td className="px-4 py-3 text-right tabular-nums font-bold text-red-600">{formatCurrency(ytd.expenses)}</td>
                  <td className={`px-4 py-3 text-right tabular-nums font-bold ${ytd.net >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {(ytd.net >= 0 ? '+' : '') + formatCurrency(ytd.net)}
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground">
                    {ytd.savingsRate.toFixed(0)}%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Expense breakdown by account */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-foreground">Expense Breakdown</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Where your spending comes from (YTD)</p>
          </div>

          {expenseAccounts.map(({ id: key, label, color: colorKey }) => {
            const color = COLOR_PALETTE[colorKey]?.hex ?? '#64748b'
            const total = tableRows.reduce((s, d) => s + (d.byAccount[key] ?? 0), 0)
            const pct   = ytd.expenses > 0 ? (total / ytd.expenses) * 100 : 0
            return (
              <div key={key}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm text-foreground">{label}</span>
                  <div className="text-right">
                    <span className="text-sm font-semibold tabular-nums">{formatCurrencyCompact(total)}</span>
                    <span className="text-xs text-muted-foreground ml-1.5">{pct.toFixed(0)}%</span>
                  </div>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${pct}%`, backgroundColor: color }}
                  />
                </div>
              </div>
            )
          })}

          <div className="pt-2 border-t border-border flex items-center justify-between">
            <span className="text-sm font-semibold text-foreground">Total Expenses</span>
            <span className="text-sm font-bold tabular-nums text-red-600">{formatCurrency(ytd.expenses)}</span>
          </div>

          {/* Budget vs actual net */}
          <div className="bg-muted/30 rounded-xl p-4 space-y-2 mt-2">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Budget vs Actual</p>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Budgeted net</span>
              <span className="font-medium tabular-nums">
                {formatCurrencyCompact(tableRows.reduce((s, d) => s + d.budgetNet, 0))}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Actual net</span>
              <span className={`font-semibold tabular-nums ${ytd.net >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                {formatCurrencyCompact(ytd.net)}
              </span>
            </div>
            {(() => {
              const diff = ytd.net - tableRows.reduce((s, d) => s + d.budgetNet, 0)
              return (
                <div className="flex items-center justify-between text-sm border-t border-border/60 pt-2">
                  <span className="text-muted-foreground">Variance</span>
                  <span className={`font-semibold tabular-nums flex items-center gap-1 ${diff >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {diff >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                    {(diff >= 0 ? '+' : '') + formatCurrencyCompact(diff)}
                  </span>
                </div>
              )
            })()}
          </div>
        </div>

      </div>
    </div>
  )
}
