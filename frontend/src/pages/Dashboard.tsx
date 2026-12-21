import { useQuery } from '@tanstack/react-query'
import { budgetApi, reconciliationApi } from '@/lib/api'
import { formatCurrency, formatCurrencyCompact, MONTHS_SHORT, COLOR_PALETTE, isIncome, isOutgoing } from '@/lib/utils'
import { useAccounts } from '@/hooks/useAccounts'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  PieChart, Pie, Cell
} from 'recharts'
import { TrendingUp, TrendingDown, DollarSign, AlertCircle, CheckCircle2 } from 'lucide-react'
import type { BudgetYear, CategoryActual, YearSummary } from '@/types'

interface DashboardProps {
  year: number
  month: number
}

const CHART = { income: '#3b82f6', expenses: '#6366f1', surplus: '#8b5cf6' }

export function Dashboard({ year, month }: DashboardProps) {
  const { data: accounts = [] } = useAccounts()
  const { data: budget } = useQuery<BudgetYear>({
    queryKey: ['budget', year],
    queryFn: () => budgetApi.getBudget(year),
  })

  const { data: summary } = useQuery<YearSummary>({
    queryKey: ['summary', year],
    queryFn: () => budgetApi.getSummary(year),
  })

  const { data: actuals = [] } = useQuery<CategoryActual[]>({
    queryKey: ['actuals', year, month],
    queryFn: () => reconciliationApi.getActuals(year, month),
  })

  const { data: pending = [] } = useQuery({
    queryKey: ['pending', year, month],
    queryFn: () => reconciliationApi.getPending({ year, month }),
  })

  if (!budget) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Loading dashboard...</div>
      </div>
    )
  }

  // Calculate month totals from budget entries
  const calcMonthBudget = (account: string) => {
    return budget.categories
      .filter(c => c.account === account)
      .reduce((sum, cat) => {
        const entry = cat.entries.find(e => e.month === month)
        return sum + (entry?.amount ?? 0)
      }, 0)
  }

  const incomeIds = new Set(accounts.filter(isIncome).map(a => a.id))
  const outgoing = accounts.filter(isOutgoing)
  const sumFor = (ids: Set<string>, m: number) => budget.categories
    .filter(c => ids.has(c.account))
    .reduce((s, c) => s + (c.entries.find(e => e.month === m)?.amount ?? 0), 0)
  const outgoingIds = new Set(outgoing.map(a => a.id))

  const incomeBudget = sumFor(incomeIds, month)
  const totalExpenses = sumFor(outgoingIds, month)
  const surplus = incomeBudget - totalExpenses

  // Actual spending from reconciled transactions
  const actualByAccount: Record<string, number> = {}
  actuals.forEach(a => {
    actualByAccount[a.account] = (actualByAccount[a.account] || 0) + a.total
  })

  // Monthly trend data
  const trendData = MONTHS_SHORT.map((label, i) => {
    const m = i + 1
    const income = sumFor(incomeIds, m)
    const expenses = sumFor(outgoingIds, m)
    return { month: label, Income: Math.round(income), Expenses: Math.round(expenses), Surplus: Math.round(income - expenses) }
  })

  // Expense breakdown for pie chart — one slice per outgoing account
  const pieData = outgoing
    .map(a => ({ name: a.label, value: Math.abs(calcMonthBudget(a.id)), color: COLOR_PALETTE[a.color]?.hex ?? '#64748b' }))
    .filter(d => d.value > 0)

  const statCards = [
    {
      label: 'Monthly Income',
      value: formatCurrency(incomeBudget),
      icon: DollarSign,
      color: 'text-blue-600',
      bg: 'bg-blue-50',
      trend: null,
    },
    {
      label: 'Total Expenses',
      value: formatCurrency(totalExpenses),
      icon: TrendingDown,
      color: 'text-red-500',
      bg: 'bg-red-50',
      trend: null,
    },
    {
      label: 'Net Surplus',
      value: formatCurrency(surplus),
      icon: TrendingUp,
      color: surplus >= 0 ? 'text-emerald-600' : 'text-red-600',
      bg: surplus >= 0 ? 'bg-emerald-50' : 'bg-red-50',
      trend: null,
    },
    {
      label: 'Needs Review',
      value: `${(pending as unknown[]).length} transactions`,
      icon: pending && (pending as unknown[]).length > 0 ? AlertCircle : CheckCircle2,
      color: pending && (pending as unknown[]).length > 0 ? 'text-amber-600' : 'text-emerald-600',
      bg: pending && (pending as unknown[]).length > 0 ? 'bg-amber-50' : 'bg-emerald-50',
      trend: null,
    },
  ]

  return (
    <div className="flex-1 overflow-auto p-4 lg:p-8 space-y-8">
      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
        {statCards.map(({ label, value, icon: Icon, color, bg }) => (
          <div key={label} className="bg-white rounded-2xl border border-border p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm font-medium text-muted-foreground">{label}</p>
              <div className={`w-10 h-10 rounded-xl ${bg} flex items-center justify-center`}>
                <Icon className={`w-5 h-5 ${color}`} />
              </div>
            </div>
            <p className={`text-2xl font-bold ${color}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Monthly trend */}
        <div className="col-span-2 bg-white rounded-2xl border border-border p-6 shadow-sm">
          <h2 className="text-base font-semibold text-foreground mb-6">Annual Budget Overview</h2>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={trendData} barSize={8} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickFormatter={v => `$${(v / 1000).toFixed(0)}k`}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                formatter={(v: number) => formatCurrency(v)}
                contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '13px' }}
              />
              <Legend wrapperStyle={{ fontSize: '13px' }} />
              <Bar dataKey="Income" fill={CHART.income} radius={[4, 4, 0, 0]} />
              <Bar dataKey="Expenses" fill={CHART.expenses} radius={[4, 4, 0, 0]} />
              <Bar dataKey="Surplus" fill={CHART.surplus} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Expense breakdown */}
        <div className="bg-white rounded-2xl border border-border p-6 shadow-sm">
          <h2 className="text-base font-semibold text-foreground mb-2">
            Expense Split — {MONTHS_SHORT[month - 1]}
          </h2>
          <ResponsiveContainer width="100%" height={180}>
            <PieChart>
              <Pie
                data={pieData}
                cx="50%"
                cy="50%"
                innerRadius={50}
                outerRadius={75}
                paddingAngle={3}
                dataKey="value"
              >
                {pieData.map((entry, index) => (
                  <Cell key={index} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                formatter={(v: number) => formatCurrency(v)}
                contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '13px' }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="space-y-2 mt-2">
            {pieData.map(d => (
              <div key={d.name} className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                  <span className="text-muted-foreground">{d.name}</span>
                </div>
                <span className="font-medium">{formatCurrencyCompact(d.value)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Account summaries */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {accounts.filter(a => a.accountType === 'transaction').map(({ id: key, label, color }) => {
          const bgt = calcMonthBudget(key)
          const palette = COLOR_PALETTE[color] ?? COLOR_PALETTE.blue
          const actual = actualByAccount[key] || 0
          const pct = bgt > 0 ? Math.min(100, (actual / bgt) * 100) : 0
          const progressColor = pct >= 100 ? 'bg-red-500' : pct >= 85 ? 'bg-amber-500' : ''

          return (
            <div key={key} className="bg-white rounded-2xl border border-border p-6 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-foreground">{label}</h3>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${palette.badge}`}>
                  {MONTHS_SHORT[month - 1]}
                </span>
              </div>
              <div className="space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Budget</span>
                  <span className="font-medium">{formatCurrency(bgt)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Actual</span>
                  <span className="font-medium">{actual > 0 ? formatCurrency(actual) : '—'}</span>
                </div>
                {actual > 0 && (
                  <>
                    <div className="w-full bg-muted rounded-full h-1.5">
                      <div
                        className={`h-1.5 rounded-full transition-all ${progressColor}`}
                        style={{ width: `${pct}%`, backgroundColor: progressColor ? undefined : palette.hex }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground text-right">
                      {pct.toFixed(0)}% of budget used
                    </p>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
