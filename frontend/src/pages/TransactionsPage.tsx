import { useState, useMemo, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { transactionApi, budgetApi, reconciliationApi } from '@/lib/api'
import { format } from 'date-fns'
import { formatCurrency, MONTHS, DEFAULT_ACCOUNTS, buildAccountLabels, buildAccountBadge } from '@/lib/utils'
import { useAccounts } from '@/hooks/useAccounts'
import { Search, Filter, Download } from 'lucide-react'
import type { Transaction, BudgetCategory } from '@/types'

interface TransactionsPageProps {
  year: number
  month: number
}

export function TransactionsPage({ year, month }: TransactionsPageProps) {
  const { data: accounts = DEFAULT_ACCOUNTS } = useAccounts()
  const accountLabels = useMemo(() => buildAccountLabels(accounts), [accounts])
  const accountBadge = useMemo(() => buildAccountBadge(accounts), [accounts])
  const [account, setAccount] = useState<string>('all')
  const [status, setStatus] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [selectedMonth, setSelectedMonth] = useState<number>(month)
  const [editingTxId, setEditingTxId] = useState<number | null>(null)

  useEffect(() => { setSelectedMonth(month) }, [month])

  const queryClient = useQueryClient()

  const { data: budgetYear } = useQuery({
    queryKey: ['budget', year],
    queryFn: () => budgetApi.getBudget(year),
  })

  const categoriesByAccount = useMemo(() => {
    const cats: BudgetCategory[] = budgetYear?.categories ?? []
    const map: Record<string, BudgetCategory[]> = {}
    for (const cat of cats) {
      if (!cat.isActive) continue
      if (!map[cat.account]) map[cat.account] = []
      map[cat.account].push(cat)
    }
    return map
  }, [budgetYear])

  const categorizeMutation = useMutation({
    mutationFn: ({ txId, categoryId }: { txId: number; categoryId: number | null }) =>
      reconciliationApi.match(txId, categoryId, categoryId ? 'matched' : 'unmatched'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
    },
  })

  const { data: transactions = [], isLoading } = useQuery<Transaction[]>({
    queryKey: ['transactions', year, selectedMonth, account],
    queryFn: () => transactionApi.list({
      year,
      month: selectedMonth,
      account: account !== 'all' ? account : undefined,
    }),
  })

  const filtered = transactions.filter(tx => {
    if (status === 'reconciled' && !tx.reconciliation) return false
    if (status === 'unreconciled' && tx.reconciliation) return false
    if (search) {
      const q = search.toLowerCase()
      return tx.description.toLowerCase().includes(q) ||
        (tx.memo?.toLowerCase().includes(q)) ||
        (tx.reference?.toLowerCase().includes(q))
    }
    return true
  })

  const statusBadge = (tx: Transaction) => {
    if (!tx.reconciliation) {
      return <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">Unmatched</span>
    }
    if (tx.reconciliation.status === 'matched') {
      return <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-medium">Matched</span>
    }
    if (tx.reconciliation.status === 'ignored') {
      return <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">Ignored</span>
    }
    if (tx.reconciliation.status === 'transfer') {
      return <span className="text-xs px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 font-medium">Transfer</span>
    }
    // "Pending" is reserved for the bank's meaning (not yet settled), shown on the description
    return <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">Needs review</span>
  }

  return (
    <div className="flex-1 overflow-auto p-4 lg:p-8 space-y-6">
      {/* Filters */}
      <div className="bg-white rounded-2xl border border-border shadow-sm p-4">
        <div className="flex items-center gap-4 flex-wrap">
          {/* Search */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search transactions..."
              className="w-full pl-9 pr-4 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
          </div>

          {/* Month */}
          <select
            value={selectedMonth}
            onChange={e => setSelectedMonth(parseInt(e.target.value))}
            className="px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>

          {/* Account filter */}
          <select
            value={account}
            onChange={e => setAccount(e.target.value)}
            className="px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white"
          >
            <option value="all">All Accounts</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>

          {/* Status filter */}
          <select
            value={status}
            onChange={e => setStatus(e.target.value)}
            className="px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white"
          >
            <option value="all">All Status</option>
            <option value="reconciled">Matched</option>
            <option value="unreconciled">Unmatched</option>
          </select>

          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Filter className="w-3.5 h-3.5" />
            {filtered.length} transactions
          </div>

          {/* CSV export */}
          <a
            href={transactionApi.exportCsvUrl({
              account: account !== 'all' ? account : undefined,
              year,
              month: selectedMonth,
            })}
            download
            className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted-foreground border border-border rounded-lg hover:bg-muted hover:text-foreground transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </a>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-border shadow-sm overflow-x-auto">
        {isLoading ? (
          <div className="p-12 text-center">
            <div className="animate-pulse text-muted-foreground">Loading transactions...</div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-muted-foreground text-sm">No transactions found</p>
            <p className="text-xs text-muted-foreground/60 mt-1">
              Upload bank files to import transactions
            </p>
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-muted/30">
                <th className="text-left px-3 sm:px-5 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Date</th>
                <th className="text-left px-3 sm:px-5 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Description</th>
                <th className="hidden sm:table-cell text-left px-3 sm:px-5 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Account</th>
                <th className="hidden sm:table-cell text-left px-3 sm:px-5 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Category</th>
                <th className="hidden sm:table-cell text-left px-3 sm:px-5 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Status</th>
                <th className="text-right px-3 sm:px-5 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {filtered.map(tx => (
                <tr key={tx.id} className="hover:bg-muted/20 transition-colors group">
                  <td className="px-3 sm:px-5 py-3.5 text-sm text-muted-foreground whitespace-nowrap">
                    <span className="sm:hidden">{format(new Date(tx.date), 'dd MMM')}</span>
                    <span className="hidden sm:inline">{format(new Date(tx.date), 'dd MMM yyyy')}</span>
                  </td>
                  <td className="px-3 sm:px-5 py-3.5 max-w-0 sm:max-w-none w-full sm:w-auto">
                    <p className="text-sm font-medium text-foreground break-words">
                      {tx.description}
                      {tx.pending && (
                        <span
                          title="Not yet settled at the bank — the amount or description may still change"
                          className="ml-2 align-middle inline-block text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400"
                        >
                          Pending
                        </span>
                      )}
                    </p>
                    {tx.memo && tx.memo !== tx.description && (
                      <p className="text-xs text-muted-foreground mt-0.5">{tx.memo}</p>
                    )}
                    {tx.reference && (
                      <p className="text-xs text-muted-foreground/60 font-mono mt-0.5">#{tx.reference}</p>
                    )}
                  </td>
                  <td className="hidden sm:table-cell px-3 sm:px-5 py-3.5">
                    <span className={`text-xs px-2 py-0.5 rounded-md font-medium ${accountBadge[tx.account] || 'bg-muted text-muted-foreground'}`}>
                      {accountLabels[tx.account] || tx.account}
                    </span>
                  </td>
                  <td className="hidden sm:table-cell px-3 sm:px-5 py-3.5 text-sm">
                    {editingTxId === tx.id ? (
                      <select
                        autoFocus
                        defaultValue={tx.reconciliation?.categoryId ?? ''}
                        onChange={e => {
                          const val = e.target.value
                          categorizeMutation.mutate({ txId: tx.id, categoryId: val ? parseInt(val) : null })
                          setEditingTxId(null)
                        }}
                        onBlur={() => setEditingTxId(null)}
                        className="text-sm border border-border rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white max-w-[200px]"
                      >
                        <option value="">— None —</option>
                        {Object.entries(categoriesByAccount).map(([acctId, cats]) => (
                          <optgroup key={acctId} label={accountLabels[acctId] ?? acctId}>
                            {cats.map(cat => (
                              <option key={cat.id} value={cat.id}>{cat.name}</option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    ) : (
                      <button
                        onClick={() => setEditingTxId(tx.id)}
                        className="text-left text-sm text-muted-foreground hover:text-foreground cursor-pointer group-hover:underline decoration-dashed underline-offset-2"
                      >
                        {tx.reconciliation?.category?.name ?? (
                          <span className="text-muted-foreground/30 italic">Assign category</span>
                        )}
                      </button>
                    )}
                  </td>
                  <td className="hidden sm:table-cell px-3 sm:px-5 py-3.5">
                    {statusBadge(tx)}
                  </td>
                  <td className={`px-3 sm:px-5 py-3.5 text-right text-sm font-semibold tabular-nums whitespace-nowrap ${
                    tx.amount >= 0 ? 'text-emerald-600' : 'text-foreground'
                  }`}>
                    {formatCurrency(tx.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
