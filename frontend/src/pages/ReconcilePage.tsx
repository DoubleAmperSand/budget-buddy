import { useState, useMemo, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { reconciliationApi, budgetApi, rulesApi } from '@/lib/api'
import { format } from 'date-fns'
import { formatCurrency, MONTHS, cn, COLOR_PALETTE, DEFAULT_ACCOUNTS, buildAccountLabels, buildAccountBadge, buildAccountBorder } from '@/lib/utils'
import { useAccounts, useAccountLookups } from '@/hooks/useAccounts'
import {
  CheckCircle2, X, ChevronDown, ChevronRight, Zap,
  ArrowLeftRight, Tag, EyeOff, Loader2, Link2, Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import type { Transaction, BudgetYear } from '@/types'
import { BrandIcon } from '@/components/ui/BrandIcon'

interface ReconcilePageProps {
  year: number
  month: number
}

// ─── Smart pattern suggester ──────────────────────────────────────────────────
// Strips common banking noise and returns the first 1-3 meaningful words
function suggestPattern(description: string): string {
  let s = description
    .replace(/\b(eftpos|visa|mastercard|ap|dd|direct debit|internet transfer|internet banking|faster payment|trf|ref)\b/gi, '')
    .replace(/\b\d{6,}\b/g, '')   // long reference numbers
    .replace(/\s{2,}/g, ' ')
    .trim()
    .toLowerCase()

  const words = s.split(/\s+/).filter(Boolean).slice(0, 3)
  return words.join(' ')
}

// Suggest ±10% amount range, minimum ±$2, rounded to nearest dollar
function suggestAmountRange(amount: number): { min: number; max: number } {
  const abs = Math.abs(amount)
  const buffer = Math.max(2, Math.round(abs * 0.1))
  return {
    min: Math.max(0, abs - buffer),
    max: abs + buffer,
  }
}

// ─── Searchable category combobox ────────────────────────────────────────────
function CategoryCombobox({
  categories,
  value,
  onChange,
  groupOrder,
}: {
  categories: Array<{ id: number; name: string; account: string }>
  value: string
  onChange: (val: string) => void
  groupOrder: string[]
}) {
  const { labels: ACCOUNT_LABELS, badge: ACCOUNT_BADGE } = useAccountLookups()
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setSearch('')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const selectedCat = categories.find(c => `${c.account}::${c.name}` === value)
  const displayLabel = selectedCat ? selectedCat.name : ''

  const filtered = search
    ? categories.filter(c => c.name.toLowerCase().includes(search.toLowerCase()))
    : categories

  const groups = groupOrder.filter(acc => filtered.some(c => c.account === acc))

  return (
    <div ref={containerRef} className="relative">
      <div
        className="w-full px-3 py-2 text-sm border border-border rounded-lg focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary bg-white flex items-center gap-2 cursor-text"
        onClick={() => { setOpen(true); inputRef.current?.focus() }}
      >
        <input
          ref={inputRef}
          value={open ? search : displayLabel}
          onChange={e => { setSearch(e.target.value); setOpen(true) }}
          onFocus={() => { setOpen(true); setSearch('') }}
          placeholder={open ? 'Search categories…' : 'Select category…'}
          className="flex-1 outline-none bg-transparent text-sm placeholder:text-muted-foreground/60"
        />
        <ChevronDown className="w-4 h-4 text-muted-foreground flex-shrink-0 pointer-events-none" />
      </div>

      {open && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-border rounded-lg shadow-lg max-h-52 overflow-y-auto">
          {groups.length === 0 ? (
            <div className="px-3 py-4 text-sm text-muted-foreground text-center">
              No categories match "{search}"
            </div>
          ) : groups.map(acc => (
            <div key={acc}>
              <div className="px-3 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-muted/40 sticky top-0">
                {ACCOUNT_LABELS[acc] ?? acc}
              </div>
              {filtered
                .filter(c => c.account === acc)
                .map(c => {
                  const key = `${c.account}::${c.name}`
                  return (
                    <button
                      key={key}
                      className={`w-full text-left px-4 py-2 text-sm transition-colors hover:bg-primary/5 ${
                        value === key ? 'bg-primary/10 text-primary font-medium' : 'text-foreground'
                      }`}
                      onMouseDown={e => {
                        e.preventDefault()
                        onChange(key)
                        setSearch('')
                        setOpen(false)
                      }}
                    >
                      {c.name}
                    </button>
                  )
                })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Create Rule Modal ────────────────────────────────────────────────────────
interface CreateRuleModalProps {
  transaction: Transaction
  categories: Array<{ id: number; name: string; account: string }>
  onClose: () => void
  onSaved: () => void
}

function CreateRuleModal({ transaction, categories, onClose, onSaved }: CreateRuleModalProps) {
  const { labels: ACCOUNT_LABELS, badge: ACCOUNT_BADGE } = useAccountLookups()
  const suggested = suggestPattern(transaction.description)
  const suggestedRange = suggestAmountRange(transaction.amount)

  const [pattern, setPattern] = useState(suggested)
  const [patternType, setPatternType] = useState('contains')
  const [useAmount, setUseAmount] = useState(true)
  const [amountMin, setAmountMin] = useState(String(suggestedRange.min))
  const [amountMax, setAmountMax] = useState(String(suggestedRange.max))
  const [categoryKey, setCategoryKey] = useState(() => {
    // Pre-select if the transaction is already matched
    if (transaction.reconciliation?.category) {
      const c = transaction.reconciliation.category
      return `${c.account}::${c.name}`
    }
    return ''
  })
  // Rule applies to the bank account the transaction came from
  const [account] = useState(transaction.account)

  const createRule = useMutation({
    mutationFn: rulesApi.create,
    onSuccess: (result: { skipped?: boolean; applied?: { matched: number } }) => {
      if (result?.skipped) {
        toast('Rule already exists — skipped', { icon: 'ℹ️' })
        onSaved()
        return
      }
      const n = result?.applied?.matched ?? 0
      if (n > 0) {
        toast.success(`Rule created and applied — ${n} existing transaction${n !== 1 ? 's' : ''} matched`)
      } else {
        toast.success('Rule created — no existing unmatched transactions matched right now')
      }
      onSaved()
    },
    onError: () => toast.error('Failed to create rule'),
  })

  const handleSave = () => {
    if (!pattern.trim()) { toast.error('Enter a description pattern'); return }
    if (!categoryKey) { toast.error('Select a budget category'); return }

    const cat = categories.find(c => `${c.account}::${c.name}` === categoryKey)
    if (!cat) { toast.error('Category not found'); return }

    const min = useAmount ? parseFloat(amountMin) : null
    const max = useAmount ? parseFloat(amountMax) : null

    if (useAmount && (isNaN(min!) || isNaN(max!))) { toast.error('Invalid amount range'); return }
    if (useAmount && min! > max!) { toast.error('Min must be ≤ Max'); return }

    createRule.mutate({
      pattern: pattern.trim(),
      patternType,
      amountMin: useAmount ? min : null,
      amountMax: useAmount ? max : null,
      categoryName: cat.name,
      // The rule's account is the bank account, not the budget account —
      // this lets pay credits in a bank account match income categories
      account: transaction.account,
    })
  }

  // Show ALL categories grouped by account type so income/savings are selectable
  const { data: _accounts = DEFAULT_ACCOUNTS } = useAccounts()
  const allAccountIds = _accounts.map(a => a.id)
  const categoriesWithItems = allAccountIds.filter(
    acc => categories.some(c => c.account === acc)
  )

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
              <Zap className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Create Auto-Match Rule</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Will auto-categorise matching transactions on future imports
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source transaction */}
        <div className="mx-6 mt-5 px-4 py-3 bg-muted/40 rounded-xl border border-border flex items-center gap-3">
          <BrandIcon query={transaction.description} name={transaction.description} size={36} className="flex-shrink-0" />
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground mb-0.5">From transaction</p>
            <p className="text-sm font-medium text-foreground truncate">{transaction.description}</p>
            <div className="flex items-center gap-3 mt-0.5">
              <span className="text-xs text-muted-foreground">{format(new Date(transaction.date), 'dd MMM yyyy')}</span>
              <span className="text-xs font-semibold tabular-nums">{formatCurrency(transaction.amount)}</span>
              <span className="text-xs text-muted-foreground">{ACCOUNT_LABELS[transaction.account]}</span>
            </div>
          </div>
        </div>

        {/* Form */}
        <div className="px-6 py-5 space-y-4">
          {/* Pattern */}
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                Description pattern
                <span className="ml-1.5 text-primary font-normal">(auto-suggested)</span>
              </label>
              <input
                value={pattern}
                onChange={e => setPattern(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            <div className="w-36">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Match type</label>
              <select
                value={patternType}
                onChange={e => setPatternType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white"
              >
                <option value="contains">Contains</option>
                <option value="startsWith">Starts with</option>
                <option value="regex">Regex</option>
              </select>
            </div>
          </div>

          {/* Amount range toggle */}
          <div>
            <label className="flex items-center gap-2 cursor-pointer w-fit">
              <input
                type="checkbox"
                checked={useAmount}
                onChange={e => setUseAmount(e.target.checked)}
                className="w-4 h-4 rounded accent-primary"
              />
              <span className="text-sm font-medium text-foreground">Lock amount range</span>
              <span className="text-xs text-muted-foreground">(recommended for same-payee policies)</span>
            </label>

            {useAmount && (
              <div className="mt-3 flex items-center gap-3 pl-6">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Min ($)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={amountMin}
                    onChange={e => setAmountMin(e.target.value)}
                    className="w-28 px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <span className="text-muted-foreground mt-5">–</span>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Max ($)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={amountMax}
                    onChange={e => setAmountMax(e.target.value)}
                    className="w-28 px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-5 max-w-[140px]">
                  Auto-set to ±10% of {formatCurrency(Math.abs(transaction.amount))}
                </p>
              </div>
            )}
          </div>

          {/* Category */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Budget category</label>
            <CategoryCombobox
              categories={categories}
              value={categoryKey}
              onChange={setCategoryKey}
              groupOrder={categoriesWithItems}
            />
            {!categoryKey && (
              <p className="text-xs text-muted-foreground mt-1.5">
                {transaction.amount > 0
                  ? 'This is an income transaction — pick a category from the Income group above'
                  : `Transaction came from ${ACCOUNT_LABELS[account]} — pick the matching category`}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-border flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Saved to <strong>Settings</strong> · applies to existing + future transactions
          </p>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground bg-muted hover:bg-muted/80 rounded-xl transition-colors">
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={createRule.isPending}
              className="flex items-center gap-2 px-5 py-2 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              <Zap className="w-3.5 h-3.5" />
              {createRule.isPending ? 'Saving…' : 'Save Rule'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ACCOUNT_BORDER is now built dynamically inside ReconcilePage from useAccounts()

// ─── Transfer Tab — candidate matching ───────────────────────────────────────
function TransferTab({
  transaction,
  onDone,
}: {
  transaction: Transaction
  onDone: () => void
}) {
  const { labels: ACCOUNT_LABELS, badge: ACCOUNT_BADGE } = useAccountLookups()
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const { data: candidates = [], isLoading } = useQuery<Transaction[]>({
    queryKey: ['transfer-candidates', transaction.id],
    queryFn: () => reconciliationApi.getTransferCandidates(transaction.id),
    staleTime: 30_000,
  })

  // Auto-select first (best) candidate once data loads
  useEffect(() => {
    if (candidates.length > 0 && selectedId === null) setSelectedId(candidates[0].id)
  }, [candidates]) // eslint-disable-line react-hooks/exhaustive-deps

  const transferMutation = useMutation({
    mutationFn: () => reconciliationApi.markTransfer(transaction.id, selectedId!),
    onSuccess: () => {
      toast.success('Transfer matched — both sides marked and excluded from budget totals')
      qc.invalidateQueries({ queryKey: ['pending'] })
      qc.invalidateQueries({ queryKey: ['actuals'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      onDone()
    },
    onError: () => toast.error('Failed to mark transfer'),
  })

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Finding matching transactions…
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 text-sm text-muted-foreground bg-muted/30 rounded-xl px-4 py-3">
        <ArrowLeftRight className="w-4 h-4 flex-shrink-0 mt-0.5 text-purple-500" />
        <div>
          <p className="font-medium text-foreground">Account transfer</p>
          <p className="text-xs mt-0.5">
            Match this to the other side of the transfer (e.g. a credit card payment). Both transactions will be excluded from budget totals.
          </p>
        </div>
      </div>

      {candidates.length === 0 ? (
        <div className="text-center py-6 text-sm text-muted-foreground">
          <ArrowLeftRight className="w-8 h-8 mx-auto mb-2 opacity-30" />
          <p>No matching transactions found in other accounts</p>
          <p className="text-xs mt-1">Looking for transactions within ±7 days and ±5% of {formatCurrency(Math.abs(transaction.amount))}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide px-1">
            Select the other side of this transfer
          </p>
          {candidates.map((c, idx) => (
            <button
              key={c.id}
              onClick={() => setSelectedId(c.id)}
              className={cn(
                'w-full flex items-center gap-3 px-4 py-3 rounded-xl border-2 text-left transition-all',
                selectedId === c.id
                  ? 'border-emerald-500 bg-emerald-50'
                  : 'border-border hover:border-primary/40 hover:bg-muted/20'
              )}
            >
              {/* Suggested badge */}
              {idx === 0 && (
                <span className="flex-shrink-0 text-xs px-1.5 py-0.5 bg-emerald-100 text-emerald-700 rounded-full font-medium">
                  Best match
                </span>
              )}
              <BrandIcon query={c.description} name={c.description} size={28} className="flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{c.description}</p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-xs text-muted-foreground">{format(new Date(c.date), 'dd MMM yyyy')}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${ACCOUNT_BADGE[c.account] ?? 'bg-muted text-muted-foreground'}`}>
                    {ACCOUNT_LABELS[c.account] ?? c.account}
                  </span>
                </div>
              </div>
              <div className="text-right flex-shrink-0">
                <p className={`text-sm font-bold tabular-nums ${c.amount >= 0 ? 'text-emerald-600' : 'text-foreground'}`}>
                  {formatCurrency(c.amount)}
                </p>
              </div>
              {selectedId === c.id && (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0" />
              )}
            </button>
          ))}
        </div>
      )}

      <div className="flex justify-end pt-1">
        <button
          onClick={() => transferMutation.mutate()}
          disabled={!selectedId || transferMutation.isPending}
          className="flex items-center gap-2 px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-medium rounded-xl disabled:opacity-50 transition-colors"
        >
          {transferMutation.isPending
            ? <><Loader2 className="w-4 h-4 animate-spin" /> Marking transfer…</>
            : <><Link2 className="w-4 h-4" /> OK — Mark as Transfer</>
          }
        </button>
      </div>
    </div>
  )
}

// ─── Categorise Tab ───────────────────────────────────────────────────────────
function CategoriseTab({
  transaction,
  categories,
  onMatch,
  onCreateRule,
}: {
  transaction: Transaction
  categories: Array<{ id: number; name: string; account: string }>
  onMatch: (catId: number) => void
  onCreateRule: () => void
}) {
  const [search, setSearch] = useState('')
  const [selectedKey, setSelectedKey] = useState('')

  const { data: accountList = DEFAULT_ACCOUNTS } = useAccounts()
  const accountLabels = useMemo(() => buildAccountLabels(accountList), [accountList])

  const filtered = useMemo(() => {
    if (!search.trim()) return categories
    const q = search.toLowerCase()
    return categories.filter(c =>
      c.name.toLowerCase().includes(q) || accountLabels[c.account]?.toLowerCase().includes(q)
    )
  }, [categories, search, accountLabels])

  const grouped = accountList.map(a => ({
    account: a.id,
    label: a.label,
    items: filtered.filter(c => c.account === a.id),
  })).filter(g => g.items.length > 0)

  const selectedCat = categories.find(c => `${c.account}::${c.name}` === selectedKey)

  return (
    <div className="space-y-3">
      {/* Search */}
      <div className="relative">
        <input
          autoFocus
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search categories…"
          className="w-full px-3 py-2 pl-9 text-sm border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
        />
        <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
      </div>

      {/* Category list */}
      <div className="max-h-56 overflow-y-auto rounded-xl border border-border divide-y divide-border/40">
        {grouped.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">No categories match "{search}"</p>
        ) : (
          grouped.map(group => (
            <div key={group.account}>
              <p className="px-3 py-1.5 text-xs font-semibold text-muted-foreground bg-muted/40 uppercase tracking-wide">
                {group.label}
              </p>
              {group.items.map(cat => {
                const key = `${cat.account}::${cat.name}`
                return (
                  <button
                    key={key}
                    onClick={() => setSelectedKey(key)}
                    className={cn(
                      'w-full flex items-center justify-between px-4 py-2.5 text-sm text-left transition-colors',
                      selectedKey === key
                        ? 'bg-primary text-white'
                        : 'hover:bg-muted/50 text-foreground'
                    )}
                  >
                    <span className="font-medium">{cat.name}</span>
                    {selectedKey === key && <CheckCircle2 className="w-4 h-4 flex-shrink-0" />}
                  </button>
                )
              })}
            </div>
          ))
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-between pt-1">
        <button
          onClick={onCreateRule}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors px-2 py-1.5 rounded-lg hover:bg-primary/5"
        >
          <Zap className="w-3.5 h-3.5" />
          Create auto-match rule
        </button>
        <button
          onClick={() => selectedCat && onMatch(selectedCat.id)}
          disabled={!selectedKey}
          className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <CheckCircle2 className="w-4 h-4" />
          OK
        </button>
      </div>
    </div>
  )
}

// ─── Transaction Card (the Xero-style expandable row) ────────────────────────
function TransactionCard({
  transaction,
  categories,
  accountBorder,
  onDone,
  onCreateRule,
}: {
  transaction: Transaction
  categories: Array<{ id: number; name: string; account: string }>
  accountBorder: Record<string, string>
  onDone: () => void
  onCreateRule: (tx: Transaction) => void
}) {
  const { labels: ACCOUNT_LABELS, badge: ACCOUNT_BADGE } = useAccountLookups()
  const qc = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [activeTab, setActiveTab] = useState<'categorise' | 'transfer' | 'ignore'>('categorise')
  const [ignoreNote, setIgnoreNote] = useState('')

  const matchMutation = useMutation({
    mutationFn: ({ catId, status }: { catId: number | null; status: string }) =>
      reconciliationApi.match(transaction.id, catId, status),
    onSuccess: (_, vars) => {
      const label = vars.status === 'ignored' ? 'Transaction ignored' : 'Transaction categorised'
      toast.success(label)
      qc.invalidateQueries({ queryKey: ['pending'] })
      qc.invalidateQueries({ queryKey: ['actuals'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      onDone()
    },
    onError: () => toast.error('Action failed'),
  })

  const isDebit  = transaction.amount < 0
  const borderCls = accountBorder[transaction.account] ?? 'border-l-border'

  const TABS = [
    { id: 'categorise' as const, label: 'Categorise', icon: Tag },
    { id: 'transfer'   as const, label: 'Transfer',   icon: ArrowLeftRight },
    { id: 'ignore'     as const, label: 'Ignore',     icon: EyeOff },
  ]

  return (
    <div className={cn(
      'bg-white dark:bg-gray-800 rounded-xl border border-border shadow-sm border-l-4 transition-shadow',
      borderCls,
      expanded && 'shadow-md'
    )}>
      {/* ── Summary row (always visible) ── */}
      <button
        className="w-full flex items-center gap-2.5 sm:gap-4 px-3 sm:px-4 py-3.5 text-left hover:bg-muted/10 transition-colors rounded-t-xl"
        onClick={() => setExpanded(e => !e)}
      >
        {/* Expand arrow */}
        <div className="flex-shrink-0 text-muted-foreground/50">
          {expanded
            ? <ChevronDown className="w-4 h-4" />
            : <ChevronRight className="w-4 h-4" />
          }
        </div>

        {/* Date */}
        <div className="w-14 flex-shrink-0 text-center">
          <p className="text-sm font-semibold text-foreground leading-tight">{format(new Date(transaction.date), 'dd MMM')}</p>
          <p className="text-xs text-muted-foreground">{format(new Date(transaction.date), 'yyyy')}</p>
        </div>

        {/* Brand + description */}
        <div className="flex-1 min-w-0 flex items-center gap-3">
          <BrandIcon query={transaction.description} name={transaction.description} size={32} className="flex-shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground truncate">{transaction.description}</p>
            <div className="flex items-center gap-2 mt-0.5">
              <span className={cn(
                'hidden sm:inline text-xs px-1.5 py-0.5 rounded font-medium whitespace-nowrap',
                ACCOUNT_BADGE[transaction.account] ?? 'bg-muted text-muted-foreground'
              )}>
                {ACCOUNT_LABELS[transaction.account] ?? transaction.account}
              </span>
              {transaction.memo && transaction.memo !== transaction.description && (
                <span className="text-xs text-muted-foreground/60 truncate max-w-[200px]">{transaction.memo}</span>
              )}
            </div>
          </div>
        </div>

        {/* Amount */}
        <div className="flex-shrink-0 text-right w-[5.5rem] sm:w-28">
          <p className={cn(
            'text-sm sm:text-base font-bold tabular-nums',
            isDebit ? 'text-foreground' : 'text-emerald-600'
          )}>
            {formatCurrency(transaction.amount)}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">{isDebit ? 'Debit' : 'Credit'}</p>
        </div>
      </button>

      {/* ── Expandable action panel ── */}
      {expanded && (
        <div className="border-t border-border bg-muted/20 rounded-b-xl px-4 pb-4 pt-3">

          {/* Tabs */}
          <div className="flex items-center gap-1 mb-4 border-b border-border pb-3">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-all',
                  activeTab === id
                    ? id === 'transfer' ? 'bg-purple-100 text-purple-700'
                    : id === 'ignore'   ? 'bg-muted text-foreground'
                    : 'bg-primary text-white'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          {activeTab === 'categorise' && (
            <CategoriseTab
              transaction={transaction}
              categories={categories}
              onMatch={catId => matchMutation.mutate({ catId, status: 'matched' })}
              onCreateRule={() => onCreateRule(transaction)}
            />
          )}

          {activeTab === 'transfer' && (
            <TransferTab transaction={transaction} onDone={onDone} />
          )}

          {activeTab === 'ignore' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 text-sm text-muted-foreground bg-muted/30 rounded-xl px-4 py-3">
                <EyeOff className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <p>
                  Mark this transaction as <strong>ignored</strong> — it won't appear in budget actuals.
                  Use this for internal transfers you've already matched, refunds, or transactions you're sure aren't budget expenses.
                </p>
              </div>
              <input
                value={ignoreNote}
                onChange={e => setIgnoreNote(e.target.value)}
                placeholder="Optional note (e.g. 'Credit card payment')"
                className="w-full px-3 py-2 text-sm border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
              <div className="flex justify-end">
                <button
                  onClick={() => matchMutation.mutate({ catId: null, status: 'ignored' })}
                  disabled={matchMutation.isPending}
                  className="flex items-center gap-2 px-5 py-2.5 bg-muted hover:bg-muted/80 text-foreground text-sm font-medium rounded-xl disabled:opacity-50 transition-colors"
                >
                  {matchMutation.isPending
                    ? <><Loader2 className="w-4 h-4 animate-spin" /> Ignoring…</>
                    : <><EyeOff className="w-4 h-4" /> OK — Ignore</>
                  }
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Main Reconcile Page ──────────────────────────────────────────────────────
export function ReconcilePage({ year, month }: ReconcilePageProps) {
  const { data: accounts = DEFAULT_ACCOUNTS } = useAccounts()
  const accountBorder = useMemo(() => buildAccountBorder(accounts), [accounts])
  const accountLabelsMap = useMemo(() => buildAccountLabels(accounts), [accounts])
  const [accountFilter, setAccountFilter] = useState<string>('all')
  const [periodFilter,  setPeriodFilter]  = useState<'all' | 'year' | 'month'>('all')
  const [filterYear,    setFilterYear]    = useState<number>(year)
  const [filterMonth,   setFilterMonth]   = useState<number>(month)
  const [ruleModalTx,   setRuleModalTx]   = useState<Transaction | null>(null)

  // Bulk selection
  const [selected,     setSelected]     = useState<Set<number>>(new Set())
  const [bulkCategory, setBulkCategory] = useState<string>('')

  const qc = useQueryClient()

  const pendingParams = {
    account: accountFilter !== 'all' ? accountFilter : undefined,
    year:    periodFilter !== 'all'  ? filterYear    : undefined,
    month:   periodFilter === 'month' ? filterMonth  : undefined,
  }

  const { data: pending = [], isLoading, refetch } = useQuery<Transaction[]>({
    queryKey: ['pending', pendingParams],
    queryFn:  () => reconciliationApi.getPending(pendingParams),
  })

  const { data: budget2026 } = useQuery<BudgetYear>({
    queryKey: ['budget', 2026],
    queryFn:  () => budgetApi.getBudget(2026),
  })
  const { data: budget2025 } = useQuery<BudgetYear>({
    queryKey: ['budget', 2025],
    queryFn:  () => budgetApi.getBudget(2025),
  })

  const allCategories = useMemo(() => {
    const seen = new Set<string>()
    return [...(budget2026?.categories ?? []), ...(budget2025?.categories ?? [])].filter(c => {
      const key = `${c.account}::${c.name}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [budget2026, budget2025])

  const autoTransferMutation = useMutation({
    mutationFn: reconciliationApi.autoDetectTransfers,
    onSuccess: (result: { matched: number }) => {
      if (result.matched > 0) {
        toast.success(`Auto-detected ${result.matched} transfer pair${result.matched !== 1 ? 's' : ''} — both sides marked`)
      } else {
        toast.info('No new transfer pairs found')
      }
      refetch()
      qc.invalidateQueries({ queryKey: ['actuals'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
    },
    onError: () => toast.error('Auto-detect failed'),
  })

  const bulkMatchMutation = useMutation({
    mutationFn: ({ catId }: { catId: number | null }) =>
      reconciliationApi.bulkMatch([...selected], catId, catId ? 'matched' : 'ignored'),
    onSuccess: (result: { updated: number }) => {
      toast.success(`Updated ${result.updated} transactions`)
      setSelected(new Set())
      setBulkCategory('')
      refetch()
      qc.invalidateQueries({ queryKey: ['actuals'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
    },
    onError: () => toast.error('Bulk match failed'),
  })

  const handleBulkMatch = () => {
    const cat = allCategories.find(c => `${c.account}::${c.name}` === bulkCategory)
    bulkMatchMutation.mutate({ catId: cat?.id ?? null })
  }

  const toggleSelect = (id: number) => {
    const s = new Set(selected)
    s.has(id) ? s.delete(id) : s.add(id)
    setSelected(s)
  }

  return (
    <div className="flex-1 overflow-auto p-4 lg:p-6 space-y-4 max-w-4xl">
      {/* Rule creation modal */}
      {ruleModalTx && (
        <CreateRuleModal
          transaction={ruleModalTx}
          categories={allCategories}
          onClose={() => setRuleModalTx(null)}
          onSaved={() => {
            setRuleModalTx(null)
            qc.invalidateQueries({ queryKey: ['rules'] })
            refetch()
            qc.invalidateQueries({ queryKey: ['actuals'] })
          }}
        />
      )}

      {/* ── Status banner ── */}
      <div className={cn(
        'rounded-2xl px-5 py-4 flex items-center justify-between border',
        pending.length > 0
          ? 'bg-gradient-to-r from-amber-50 to-orange-50 border-amber-200'
          : 'bg-gradient-to-r from-emerald-50 to-teal-50 border-emerald-200'
      )}>
        <div>
          <p className={`text-sm font-semibold ${pending.length > 0 ? 'text-amber-900' : 'text-emerald-900'}`}>
            {pending.length > 0
              ? `${pending.length} transaction${pending.length !== 1 ? 's' : ''} need review`
              : '🎉 All caught up!'}
          </p>
          <p className={`text-xs mt-0.5 ${pending.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {pending.length > 0
              ? 'Click any row to expand — Categorise, Transfer, or Ignore'
              : 'All transactions have been matched for the selected period'}
          </p>
        </div>
        {pending.length === 0 && <CheckCircle2 className="w-7 h-7 text-emerald-500" />}
      </div>

      {/* ── Filters + bulk bar ── */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm px-4 py-3 flex items-center gap-3 flex-wrap">
        {/* Period toggle */}
        <div className="flex border border-border rounded-lg overflow-hidden text-sm">
          {(['all', 'year', 'month'] as const).map(p => (
            <button
              key={p}
              onClick={() => setPeriodFilter(p)}
              className={cn(
                'px-3 py-1.5 font-medium transition-colors',
                periodFilter === p ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted'
              )}
            >
              {p === 'all' ? 'All Time' : p === 'year' ? 'By Year' : 'By Month'}
            </button>
          ))}
        </div>

        {periodFilter !== 'all' && (
          <select value={filterYear} onChange={e => setFilterYear(+e.target.value)}
            className="px-3 py-1.5 text-sm border border-border rounded-lg bg-white focus:outline-none">
            {[2026, 2025, 2024].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        )}

        {periodFilter === 'month' && (
          <select value={filterMonth} onChange={e => setFilterMonth(+e.target.value)}
            className="px-3 py-1.5 text-sm border border-border rounded-lg bg-white focus:outline-none">
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        )}

        <select value={accountFilter} onChange={e => setAccountFilter(e.target.value)}
          className="px-3 py-1.5 text-sm border border-border rounded-lg bg-white focus:outline-none">
          <option value="all">All Accounts</option>
          {accounts.filter(a => a.accountType === 'transaction').map(a => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>

        <button
          onClick={() => autoTransferMutation.mutate()}
          disabled={autoTransferMutation.isPending}
          title="Scan all transactions and auto-pair obvious account transfers (credit card payments, account top-ups, etc.)"
          className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg disabled:opacity-50 transition-colors"
        >
          {autoTransferMutation.isPending
            ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Detecting…</>
            : <><Sparkles className="w-3.5 h-3.5" /> Auto-detect transfers</>
          }
        </button>

        {/* Bulk actions */}
        {selected.size > 0 && (
          <div className="flex items-center gap-2 ml-auto flex-wrap">
            <span className="text-sm font-medium text-muted-foreground">{selected.size} selected</span>
            <select value={bulkCategory} onChange={e => setBulkCategory(e.target.value)}
              className="px-3 py-1.5 text-sm border border-border rounded-lg bg-white focus:outline-none">
              <option value="">Assign category…</option>
              {accounts.map(acc =>
                allCategories.some(c => c.account === acc.id) ? (
                  <optgroup key={acc.id} label={acc.label}>
                    {allCategories.filter(c => c.account === acc.id).map(c => (
                      <option key={`${c.account}::${c.name}`} value={`${c.account}::${c.name}`}>{c.name}</option>
                    ))}
                  </optgroup>
                ) : null
              )}
            </select>
            <button onClick={handleBulkMatch} disabled={!bulkCategory || bulkMatchMutation.isPending}
              className="px-3 py-1.5 bg-primary text-white text-sm rounded-lg hover:bg-primary/90 disabled:opacity-50">
              Apply to {selected.size}
            </button>
            <button onClick={() => bulkMatchMutation.mutate({ catId: null })} disabled={bulkMatchMutation.isPending}
              className="px-3 py-1.5 bg-muted text-muted-foreground text-sm rounded-lg hover:bg-muted/80">
              Ignore {selected.size}
            </button>
            <button onClick={() => setSelected(new Set())} className="text-xs text-muted-foreground hover:text-foreground">
              Clear
            </button>
          </div>
        )}
      </div>

      {/* ── Transaction cards ── */}
      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin" /> Loading transactions…
        </div>
      ) : pending.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border p-14 text-center">
          <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
          <p className="text-base font-semibold text-foreground">Nothing to review!</p>
          <p className="text-sm text-muted-foreground mt-1">
            {periodFilter === 'all'
              ? 'All transactions have been categorised, transferred, or ignored.'
              : 'No pending transactions for the selected period.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {/* Select-all */}
          <div className="flex items-center gap-3 px-2 py-1">
            <input
              type="checkbox"
              checked={selected.size === pending.length && pending.length > 0}
              onChange={() => selected.size === pending.length
                ? setSelected(new Set())
                : setSelected(new Set(pending.map(t => t.id)))
              }
              className="w-4 h-4 rounded accent-primary cursor-pointer"
            />
            <span className="text-xs text-muted-foreground font-medium">
              Select all {pending.length}
            </span>
            <span className="ml-auto text-xs text-muted-foreground">
              Left border = account · Click row to expand
            </span>
          </div>

          {pending.map(tx => (
            <div key={tx.id} className="flex gap-2">
              {/* Bulk checkbox */}
              <div className="flex items-start pt-4 pl-1">
                <input
                  type="checkbox"
                  checked={selected.has(tx.id)}
                  onChange={() => toggleSelect(tx.id)}
                  className="w-4 h-4 rounded accent-primary cursor-pointer"
                />
              </div>
              <div className="flex-1 min-w-0">
                <TransactionCard
                  transaction={tx}
                  categories={allCategories}
                  accountBorder={accountBorder}
                  onDone={refetch}
                  onCreateRule={setRuleModalTx}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
