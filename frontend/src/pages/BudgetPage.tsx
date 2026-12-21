import { useState, useRef, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { budgetApi, reconciliationApi, categoryApi } from '@/lib/api'
import { formatCurrency, MONTHS_SHORT, COLOR_PALETTE, DEFAULT_ACCOUNTS } from '@/lib/utils'
import { useAccounts } from '@/hooks/useAccounts'
import { Plus, ChevronDown, ChevronRight, Edit2, Check, X, Pencil, Trash2, MessageSquare, CheckCircle2, Loader2, Unlink, Repeat } from 'lucide-react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { BudgetYear, BudgetCategory, CategoryActual } from '@/types'

interface BudgetPageProps {
  year: number
  month: number
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
type PaidStatus = 'paid' | 'partial' | 'unpaid'

function getPaidStatus(actual: number, budgetAmt: number | null): PaidStatus {
  if (actual <= 0) return 'unpaid'
  if (budgetAmt == null || budgetAmt === 0) return actual > 0 ? 'paid' : 'unpaid'
  // Paid = actual reached at least 90% of budget
  if (actual >= budgetAmt * 0.9) return 'paid'
  return 'partial'
}

const PAID_ROW_BG: Record<PaidStatus, string> = {
  paid:    'bg-emerald-50/60',
  partial: 'bg-amber-50/60',
  unpaid:  '',
}

const PAID_CELL_STYLE: Record<PaidStatus, string> = {
  paid:    'text-emerald-700 font-semibold',
  partial: 'text-amber-700 font-semibold',
  unpaid:  '',
}

// ---------------------------------------------------------------------------
// CategoryTransactions — lazy-loaded sub-row for an expanded budget category
// ---------------------------------------------------------------------------
interface ExpandedTx {
  id: number
  date: string
  description: string
  amount: number
  account: string
  notes: string | null
}

function CategoryTransactions({
  categoryId, year, month, colSpan,
}: {
  categoryId: number
  year: number
  month: number
  colSpan: number
}) {
  const qc = useQueryClient()

  const { data: txns = [], isLoading } = useQuery<ExpandedTx[]>({
    queryKey: ['cat-transactions', categoryId, year, month],
    queryFn: () => reconciliationApi.getCategoryTransactions(categoryId, year, month),
  })

  const unreconcile = useMutation({
    mutationFn: (transactionId: number) =>
      reconciliationApi.match(transactionId, null, 'unmatched'),
    onSuccess: () => {
      // Refresh the transaction list and actuals so counts/totals update
      qc.invalidateQueries({ queryKey: ['cat-transactions', categoryId, year, month] })
      qc.invalidateQueries({ queryKey: ['actuals', year, month] })
      toast.success('Transaction un-reconciled — it will appear in the Reconcile screen')
    },
    onError: () => toast.error('Failed to un-reconcile transaction'),
  })

  return (
    <tr className="bg-muted/20">
      <td colSpan={colSpan} className="px-0 py-0">
        <div className="mx-10 mb-3 rounded-xl border border-border overflow-hidden bg-white shadow-sm">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading transactions…
            </div>
          ) : txns.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              No matched transactions for this month
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="px-4 py-2 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-24">Date</th>
                  <th className="px-4 py-2 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Description</th>
                  <th className="px-4 py-2 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider w-28">Amount</th>
                  <th className="px-4 py-2 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Notes</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {txns.map(tx => (
                  <tr key={tx.id} className="hover:bg-muted/20 transition-colors group">
                    <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">
                      {format(new Date(tx.date), 'dd MMM')}
                    </td>
                    <td className="px-4 py-2 text-foreground truncate max-w-0">
                      <span className="block truncate">{tx.description}</span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-medium">
                      {formatCurrency(Math.abs(tx.amount))}
                    </td>
                    <td className="px-4 py-2 text-muted-foreground text-xs truncate">
                      {tx.notes ?? ''}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <button
                        onClick={() => unreconcile.mutate(tx.id)}
                        disabled={unreconcile.isPending}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded text-muted-foreground hover:text-red-500 hover:bg-red-50 transition-all disabled:opacity-30"
                        title="Un-reconcile — move back to pending"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border bg-muted/20">
                  <td colSpan={2} className="px-4 py-2 text-xs font-semibold text-muted-foreground">
                    {txns.length} transaction{txns.length !== 1 ? 's' : ''}
                  </td>
                  <td className="px-4 py-2 text-right text-sm font-bold tabular-nums">
                    {formatCurrency(txns.reduce((s, t) => s + Math.abs(t.amount), 0))}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </td>
    </tr>
  )
}

// ---------------------------------------------------------------------------
// Main BudgetPage
// ---------------------------------------------------------------------------
export function BudgetPage({ year, month }: BudgetPageProps) {
  const { data: allAccounts = DEFAULT_ACCOUNTS } = useAccounts()
  const accounts = allAccounts.filter(a => a.accountType !== 'savings')
  const [chosenTab, setActiveTab] = useState<string>('')
  // Default to the first spending account, then the first account of any kind
  const activeTab = accounts.some(a => a.id === chosenTab)
    ? chosenTab
    : (accounts.find(a => a.accountType === 'transaction') ?? accounts[0])?.id ?? ''
  const [editCell, setEditCell] = useState<{ catId: number; month: number } | null>(null)
  const [editValue, setEditValue] = useState('')
  const [showAllMonths, setShowAllMonths] = useState(false)
  const [addingCategory, setAddingCategory] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  // Expanded rows — clicking a row header shows its matched transactions
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set())
  // Track the ID of the most-recently added category so it stays visible
  // in month-view until the user explicitly saves or cancels
  const [justAddedId, setJustAddedId] = useState<number | null>(null)

  const toggleExpand = (id: number) => {
    setExpandedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  // Rename (name)
  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const renameRef = useRef<HTMLInputElement>(null)

  // Edit note (comment)
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null)
  const [noteValue, setNoteValue] = useState('')
  const noteRef = useRef<HTMLInputElement>(null)

  // Delete confirmation
  const [deletingId, setDeletingId] = useState<number | null>(null)

  // Prevent onBlur auto-save from firing when Tab key navigation is in progress
  const isTabbing = useRef(false)

  const qc = useQueryClient()

  const { data: budget, isLoading } = useQuery<BudgetYear>({
    queryKey: ['budget', year],
    queryFn: () => budgetApi.getBudget(year),
  })

  const { data: actuals = [] } = useQuery<CategoryActual[]>({
    queryKey: ['actuals', year, month],
    queryFn: () => reconciliationApi.getActuals(year, month),
  })

  const updateEntry = useMutation({
    mutationFn: ({ catId, m, amount }: { catId: number; m: number; amount: number | null }) =>
      budgetApi.updateEntry(year, catId, m, amount),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budget', year] })
      qc.invalidateQueries({ queryKey: ['summary', year] })
      // editCell / justAddedId are managed by handleSave — don't touch them here
    },
    onError: () => toast.error('Failed to update entry'),
  })

  const fillAll = useMutation({
    mutationFn: ({ catId, amount }: { catId: number; amount: number | null }) =>
      budgetApi.fillAll(year, catId, amount),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budget', year] })
      qc.invalidateQueries({ queryKey: ['summary', year] })
      toast.success('Amount set for all 12 months')
    },
    onError: () => toast.error('Failed to fill months'),
  })

  const addCategory = useMutation({
    mutationFn: (name: string) => budgetApi.addCategory(year, { name, account: activeTab }),
    onSuccess: (newCat: { id: number }) => {
      qc.invalidateQueries({ queryKey: ['budget', year] })
      setAddingCategory(false)
      setNewCatName('')
      toast.success('Category added — enter the budget amount below')
      // Pin the new row visible in month-view and immediately open the current month cell
      setJustAddedId(newCat.id)
      setEditCell({ catId: newCat.id, month: month })
      setEditValue('')
    },
    onError: () => toast.error('Failed to add category'),
  })

  const renameCategory = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => categoryApi.rename(id, name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budget', year] })
      qc.invalidateQueries({ queryKey: ['budget', year === 2026 ? 2025 : 2026] })
      setRenamingId(null)
      setRenameValue('')
      toast.success('Category renamed')
    },
    onError: () => toast.error('Failed to rename category'),
  })

  const updateNote = useMutation({
    mutationFn: ({ id, name, comment }: { id: number; name: string; comment: string }) =>
      categoryApi.rename(id, name, comment),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budget', year] })
      qc.invalidateQueries({ queryKey: ['budget', year === 2026 ? 2025 : 2026] })
      setEditingNoteId(null)
      setNoteValue('')
      toast.success('Note updated')
    },
    onError: () => toast.error('Failed to update note'),
  })

  const deleteCategory = useMutation({
    mutationFn: (id: number) => categoryApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budget', year] })
      setDeletingId(null)
      if (justAddedId === deletingId) setJustAddedId(null)
      toast.success('Category removed')
    },
    onError: () => toast.error('Failed to delete category'),
  })

  useEffect(() => {
    if (renamingId !== null) renameRef.current?.focus()
  }, [renamingId])

  useEffect(() => {
    if (editingNoteId !== null) noteRef.current?.focus()
  }, [editingNoteId])

  // Collapse all expanded rows when switching tabs or months (data would be stale)
  useEffect(() => { setExpandedIds(new Set()) }, [activeTab, month])

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Loading budget...</div>
      </div>
    )
  }

  const allCategories = budget?.categories.filter(c => c.account === activeTab) ?? []

  // Build actuals lookup: categoryId → actual spend
  const actualsMap: Record<number, number> = {}
  actuals.forEach(a => {
    const cat = budget?.categories.find(c => c.name === a.categoryName && c.account === a.account)
    if (cat) actualsMap[cat.id] = a.total
  })

  // ── Month-view filtering ─────────────────────────────────────────────────
  // In month view, only show rows that have a budget amount for this month
  // OR were just added (so the user can immediately enter amounts).
  // In all-months view, show everything.
  const categories = showAllMonths
    ? allCategories
    : allCategories.filter(cat => {
        if (cat.id === justAddedId) return true
        const entry = cat.entries.find(e => e.month === month)
        return entry?.amount != null
      })

  const displayMonths = showAllMonths ? [1,2,3,4,5,6,7,8,9,10,11,12] : [month]

  const monthTotals = displayMonths.map(m => ({
    month: m,
    total: categories.reduce((sum, cat) => {
      const entry = cat.entries.find(e => e.month === m)
      return sum + (entry?.amount ?? 0)
    }, 0)
  }))

  const handleCellClick = (catId: number, m: number, current: number | null) => {
    if (renamingId !== null || editingNoteId !== null) return
    setEditCell({ catId, month: m })
    setEditValue(current !== null ? String(current) : '')
  }

  const getNextCell = (catId: number, m: number, backward: boolean): { catId: number; month: number; value: string } | null => {
    if (showAllMonths) {
      const nextMonth = backward ? m - 1 : m + 1
      if (nextMonth < 1 || nextMonth > 12) return null
      const cat = categories.find(c => c.id === catId)
      if (!cat) return null
      const entry = cat.entries.find(e => e.month === nextMonth)
      return { catId, month: nextMonth, value: entry?.amount != null ? String(entry.amount) : '' }
    } else {
      const idx = categories.findIndex(c => c.id === catId)
      if (idx === -1) return null
      const nextIdx = backward ? idx - 1 : idx + 1
      if (nextIdx < 0 || nextIdx >= categories.length) return null
      const nextCat = categories[nextIdx]
      const entry = nextCat.entries.find(e => e.month === m)
      return { catId: nextCat.id, month: m, value: entry?.amount != null ? String(entry.amount) : '' }
    }
  }

  const handleSave = (catId: number, m: number, navigateTo?: { catId: number; month: number; value: string } | null) => {
    const val = editValue.trim()
    const amount = val === '' ? null : parseFloat(val)
    if (val !== '' && isNaN(amount!)) return
    if (navigateTo) {
      setEditCell({ catId: navigateTo.catId, month: navigateTo.month })
      setEditValue(navigateTo.value)
    } else {
      setEditCell(null)
      setJustAddedId(null)
    }
    updateEntry.mutate({ catId, m, amount })
  }

  const handleFillAll = (catId: number) => {
    const val = editValue.trim()
    const amount = val === '' ? null : parseFloat(val)
    if (val !== '' && isNaN(amount!)) return
    fillAll.mutate({ catId, amount })
    setEditCell(null)
    setJustAddedId(null)
  }

  const startRename = (cat: BudgetCategory) => {
    setEditCell(null)
    setEditingNoteId(null)
    setRenamingId(cat.id)
    setRenameValue(cat.name)
  }

  const commitRename = () => {
    if (!renamingId || !renameValue.trim()) { setRenamingId(null); return }
    renameCategory.mutate({ id: renamingId, name: renameValue.trim() })
  }

  const startEditNote = (cat: BudgetCategory) => {
    setEditCell(null)
    setRenamingId(null)
    setEditingNoteId(cat.id)
    setNoteValue(cat.comment ?? '')
  }

  const commitNote = (cat: BudgetCategory) => {
    if (editingNoteId === null) return
    updateNote.mutate({ id: cat.id, name: cat.name, comment: noteValue })
  }

  const yearTotal = (cat: BudgetCategory) =>
    cat.entries.reduce((s, e) => s + (e.amount ?? 0), 0)

  // Hidden count for the "show all months" toggle label
  const hiddenCount = showAllMonths ? 0 : allCategories.length - categories.length

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Account Tabs */}
      <div className="bg-white border-b border-border px-4 lg:px-8">
        <div className="flex gap-1">
          {accounts.map(account => (
            <button
              key={account.id}
              data-active={activeTab === account.id}
              onClick={() => { setActiveTab(account.id); setJustAddedId(null) }}
              className={`px-5 py-3.5 text-sm font-medium border-b-2 border-transparent text-muted-foreground hover:text-foreground transition-colors ${COLOR_PALETTE[account.color]?.tab ?? ''}`}
            >
              {account.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table controls */}
      <div className="bg-white px-4 lg:px-8 py-3 border-b border-border flex items-center justify-between">
        <button
          onClick={() => { setShowAllMonths(!showAllMonths); setJustAddedId(null) }}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          {showAllMonths ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          {showAllMonths
            ? 'Show current month'
            : `Show all months${hiddenCount > 0 ? ` · ${hiddenCount} categor${hiddenCount === 1 ? 'y' : 'ies'} hidden` : ''}`}
        </button>
        <button
          onClick={() => setAddingCategory(true)}
          className="flex items-center gap-1.5 text-sm font-medium text-primary hover:text-primary/80 transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add Category
        </button>
      </div>

      {/* Delete confirmation */}
      {deletingId !== null && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center">
          <div className="bg-white rounded-2xl shadow-xl p-6 max-w-sm w-full mx-4">
            <h3 className="text-base font-semibold text-foreground">Remove Category?</h3>
            <p className="text-sm text-muted-foreground mt-2">
              This hides the category from all views. Any transactions matched to it will be moved back to the pending queue in Reconcile.
            </p>
            <div className="flex gap-3 mt-5">
              <button
                onClick={() => deleteCategory.mutate(deletingId!)}
                disabled={deleteCategory.isPending}
                className="flex-1 px-4 py-2 bg-red-600 text-white text-sm font-medium rounded-xl hover:bg-red-700 disabled:opacity-50"
              >
                {deleteCategory.isPending ? 'Removing...' : 'Remove'}
              </button>
              <button
                onClick={() => setDeletingId(null)}
                className="flex-1 px-4 py-2 bg-muted text-muted-foreground text-sm font-medium rounded-xl hover:bg-muted/80"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Budget Table */}
      <div className="flex-1 overflow-auto px-4 lg:px-8 py-6">
        <div className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
          <table className="w-full table-fixed">
            <colgroup>
              {/* Expand chevron */}
              <col className="w-8" />
              {/* Category name */}
              <col className="w-48" />
              {/* Month columns */}
              {displayMonths.map(m => <col key={m} className="w-28" />)}
              {/* Annual / Actual / Variance */}
              {showAllMonths && <col className="w-28" />}
              {!showAllMonths && <col className="w-28" />}
              {!showAllMonths && <col className="w-28" />}
              {/* Status (month view only) */}
              {!showAllMonths && <col className="w-24" />}
              {/* Notes */}
              <col className="w-56" />
              {/* Actions */}
              <col className="w-14" />
            </colgroup>

            <thead>
              <tr className="border-b border-border bg-muted/30">
                <th className="w-8" />
                <th className="text-left px-3 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Category
                </th>
                {displayMonths.map(m => (
                  <th key={m} className={`px-3 py-3.5 text-xs font-semibold uppercase tracking-wider text-right ${
                    !showAllMonths && m === month ? 'text-primary' : 'text-muted-foreground'
                  }`}>
                    {MONTHS_SHORT[m - 1]}
                  </th>
                ))}
                {showAllMonths && (
                  <th className="px-3 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider text-right">
                    Annual
                  </th>
                )}
                {!showAllMonths && (
                  <th className="px-3 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider text-right">
                    Actual
                  </th>
                )}
                {!showAllMonths && (
                  <th className="px-3 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider text-right">
                    Variance
                  </th>
                )}
                {!showAllMonths && (
                  <th className="px-3 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider text-center">
                    Status
                  </th>
                )}
                <th className="px-4 py-3.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider text-left">
                  Notes
                </th>
                <th className="w-14" />
              </tr>
            </thead>

            <tbody className="divide-y divide-border/50">
              {categories.length === 0 && !addingCategory && (
                <tr>
                  <td
                    colSpan={displayMonths.length + (showAllMonths ? 4 : 6)}
                    className="px-5 py-10 text-center text-sm text-muted-foreground"
                  >
                    {showAllMonths
                      ? 'No categories yet — click Add Category to get started'
                      : `No budget items for ${MONTHS_SHORT[month - 1]} — switch to "Show all months" to see all categories or add a new one`}
                  </td>
                </tr>
              )}

              {categories.map(cat => {
                const actual = actualsMap[cat.id] ?? 0
                const budgetAmt = cat.entries.find(e => e.month === month)?.amount ?? null
                const paidStatus = !showAllMonths ? getPaidStatus(actual, budgetAmt) : 'unpaid'
                const isRenaming = renamingId === cat.id
                const isEditingNote = editingNoteId === cat.id
                const isNew = cat.id === justAddedId
                const isExpanded = expandedIds.has(cat.id)
                // Total columns: chevron + name + months + extra cols + notes + actions
                const totalCols = 1 + 1 + displayMonths.length + (showAllMonths ? 2 : 4) + 1 + 1

                return (
                  <>
                  <tr
                    key={cat.id}
                    className={`group budget-table-row transition-colors ${PAID_ROW_BG[paidStatus]} ${isNew ? 'ring-1 ring-inset ring-primary/30' : ''} ${isExpanded ? 'border-b-0' : ''}`}
                  >
                    {/* ── Expand chevron ── */}
                    <td className="pl-3 pr-0 py-2.5 w-8">
                      <button
                        onClick={() => toggleExpand(cat.id)}
                        title={isExpanded ? 'Collapse' : 'Show matched transactions'}
                        className="w-5 h-5 flex items-center justify-center rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all"
                      >
                        {isExpanded
                          ? <ChevronDown className="w-3.5 h-3.5" />
                          : <ChevronRight className="w-3.5 h-3.5" />
                        }
                      </button>
                    </td>

                    {/* ── Category name ── */}
                    <td className="px-3 py-2.5">
                      {isRenaming ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={renameRef}
                            value={renameValue}
                            onChange={e => setRenameValue(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') commitRename()
                              if (e.key === 'Escape') { setRenamingId(null); setRenameValue('') }
                            }}
                            className="flex-1 px-2 py-1 text-sm border border-primary rounded-md outline-none focus:ring-1 focus:ring-primary min-w-0"
                          />
                          <button onClick={commitRename} className="text-emerald-600 hover:text-emerald-700 flex-shrink-0">
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => { setRenamingId(null); setRenameValue('') }} className="text-muted-foreground hover:text-foreground flex-shrink-0">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground truncate">{cat.name}</span>
                          <button
                            onClick={() => startRename(cat)}
                            title="Rename"
                            className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-primary transition-all p-0.5 rounded flex-shrink-0"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </td>

                    {/* ── Month cells ── */}
                    {displayMonths.map(m => {
                      const entry = cat.entries.find(e => e.month === m)
                      const isEditing = editCell?.catId === cat.id && editCell.month === m
                      const isCurrentMonth = !showAllMonths && m === month
                      const cellPaid = isCurrentMonth ? paidStatus : 'unpaid'

                      return (
                        <td key={m} className="px-3 py-2.5 text-right">
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <input
                                autoFocus
                                type="number"
                                step="0.01"
                                value={editValue}
                                onChange={e => setEditValue(e.target.value)}
                                onBlur={() => {
                                  if (isTabbing.current) { isTabbing.current = false; return }
                                  handleSave(cat.id, m)
                                }}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') { e.preventDefault(); handleSave(cat.id, m) }
                                  if (e.key === 'Escape') {
                                    setEditCell(null)
                                    if (isNew && entry?.amount == null) setJustAddedId(null)
                                  }
                                  if (e.key === 'Tab') {
                                    e.preventDefault()
                                    isTabbing.current = true
                                    const next = getNextCell(cat.id, m, e.shiftKey)
                                    handleSave(cat.id, m, next)
                                  }
                                }}
                                className="flex-1 min-w-0 px-2 py-1 text-sm text-right border border-primary rounded-md outline-none focus:ring-1 focus:ring-primary"
                              />
                              <button
                                title="Set this amount for all 12 months"
                                onMouseDown={e => { e.preventDefault(); handleFillAll(cat.id) }}
                                className="flex-shrink-0 p-0.5 text-muted-foreground/40 hover:text-primary transition-colors rounded"
                              >
                                <Repeat className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleCellClick(cat.id, m, entry?.amount ?? null)}
                              className={`text-sm tabular-nums text-right w-full hover:text-primary transition-colors ${PAID_CELL_STYLE[cellPaid]}`}
                            >
                              {entry?.amount != null
                                ? formatCurrency(entry.amount)
                                : <span className={isNew ? 'text-primary/50 italic text-xs' : 'text-muted-foreground/25'}>
                                    {isNew ? 'click to set' : '—'}
                                  </span>
                              }
                            </button>
                          )}
                        </td>
                      )
                    })}

                    {/* ── Annual total ── */}
                    {showAllMonths && (
                      <td className="px-3 py-2.5 text-right text-sm font-semibold tabular-nums">
                        {yearTotal(cat) > 0 ? formatCurrency(yearTotal(cat)) : '—'}
                      </td>
                    )}

                    {/* ── Actual ── */}
                    {!showAllMonths && (
                      <td className={`px-3 py-2.5 text-right text-sm tabular-nums ${PAID_CELL_STYLE[paidStatus]}`}>
                        {actual > 0
                          ? formatCurrency(actual)
                          : <span className="text-muted-foreground/25">—</span>}
                      </td>
                    )}

                    {/* ── Variance ── */}
                    {!showAllMonths && (() => {
                      const variance = (budgetAmt ?? 0) - actual
                      return (
                        <td className={`px-3 py-2.5 text-right text-sm tabular-nums font-medium ${
                          actual === 0 ? 'text-muted-foreground/25'
                            : variance < 0 ? 'text-red-600'
                            : 'text-emerald-600'
                        }`}>
                          {actual > 0 ? formatCurrency(variance) : '—'}
                        </td>
                      )
                    })()}

                    {/* ── Paid status badge ── */}
                    {!showAllMonths && (
                      <td className="px-3 py-2.5 text-center">
                        {paidStatus === 'paid' && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-100 rounded-full px-2 py-0.5">
                            <CheckCircle2 className="w-3 h-3" />
                            Paid
                          </span>
                        )}
                        {paidStatus === 'partial' && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 bg-amber-100 rounded-full px-2 py-0.5">
                            Partial
                          </span>
                        )}
                        {paidStatus === 'unpaid' && budgetAmt != null && budgetAmt > 0 && (
                          <span className="text-xs text-muted-foreground/40">Pending</span>
                        )}
                      </td>
                    )}

                    {/* ── Notes (inline editable) ── */}
                    <td className="px-4 py-2.5">
                      {isEditingNote ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={noteRef}
                            value={noteValue}
                            onChange={e => setNoteValue(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') commitNote(cat)
                              if (e.key === 'Escape') { setEditingNoteId(null); setNoteValue('') }
                            }}
                            placeholder="Add a note..."
                            className="flex-1 px-2 py-1 text-sm border border-primary rounded-md outline-none focus:ring-1 focus:ring-primary min-w-0"
                          />
                          <button onClick={() => commitNote(cat)} className="text-emerald-600 hover:text-emerald-700 flex-shrink-0">
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => { setEditingNoteId(null); setNoteValue('') }} className="text-muted-foreground hover:text-foreground flex-shrink-0">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => startEditNote(cat)}
                          className="flex items-center gap-1.5 w-full text-left group/note"
                          title={cat.comment ?? 'Click to add a note'}
                        >
                          {cat.comment ? (
                            <span className="text-xs text-muted-foreground group-hover/note:text-foreground transition-colors line-clamp-2 leading-relaxed">
                              {cat.comment}
                            </span>
                          ) : (
                            <span className="opacity-0 group-hover:opacity-100 text-xs text-muted-foreground/50 italic transition-opacity">
                              Add note…
                            </span>
                          )}
                          <MessageSquare className="w-3 h-3 text-muted-foreground/40 group-hover/note:text-primary flex-shrink-0 opacity-0 group-hover:opacity-100 transition-all ml-auto" />
                        </button>
                      )}
                    </td>

                    {/* ── Row actions ── */}
                    <td className="px-2 py-2.5">
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <button
                          onClick={() => setDeletingId(cat.id)}
                          title="Remove category"
                          className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-red-500 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>

                  {/* ── Expanded transactions sub-row ── */}
                  {isExpanded && (
                    <CategoryTransactions
                      key={`expand-${cat.id}`}
                      categoryId={cat.id}
                      year={year}
                      month={month}
                      colSpan={totalCols}
                    />
                  )}
                  </>
                )
              })}

              {/* ── Add category input row ── */}
              {addingCategory && (
                <tr className="bg-primary/5 border-t border-primary/20">
                  <td className="px-5 py-3" colSpan={displayMonths.length + (showAllMonths ? 4 : 6)}>
                    <div className="flex items-center gap-2">
                      <input
                        autoFocus
                        value={newCatName}
                        onChange={e => setNewCatName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && newCatName.trim()) addCategory.mutate(newCatName.trim())
                          if (e.key === 'Escape') { setAddingCategory(false); setNewCatName('') }
                        }}
                        placeholder="New category name..."
                        className="px-3 py-1.5 text-sm border border-primary rounded-lg outline-none focus:ring-1 focus:ring-primary w-64"
                      />
                      <button
                        onClick={() => newCatName.trim() && addCategory.mutate(newCatName.trim())}
                        disabled={addCategory.isPending}
                        className="px-3 py-1.5 bg-primary text-white text-sm rounded-lg hover:bg-primary/90 disabled:opacity-50"
                      >
                        {addCategory.isPending ? 'Adding…' : 'Add'}
                      </button>
                      <button
                        onClick={() => { setAddingCategory(false); setNewCatName('') }}
                        className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"
                      >
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              )}

              {/* ── Totals row ── */}
              <tr className="bg-muted/30 font-semibold border-t-2 border-border">
                <td /> {/* chevron column */}
                <td className="px-3 py-3 text-sm">Total</td>
                {monthTotals.map(({ month: m, total }) => (
                  <td key={m} className="px-3 py-3 text-right text-sm tabular-nums">
                    {formatCurrency(total)}
                  </td>
                ))}
                {showAllMonths && (
                  <td className="px-3 py-3 text-right text-sm tabular-nums">
                    {formatCurrency(monthTotals.reduce((s, mt) => s + mt.total, 0))}
                  </td>
                )}
                {!showAllMonths && (
                  <td className="px-3 py-3 text-right text-sm tabular-nums">
                    {formatCurrency(Object.values(actualsMap).reduce((s, v) => s + v, 0))}
                  </td>
                )}
                {!showAllMonths && <td />}
                {!showAllMonths && <td />}
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </div>

        <p className="text-xs text-muted-foreground mt-4 flex items-center gap-1.5">
          <Edit2 className="w-3 h-3" />
          Click any amount to edit · Tab / Shift+Tab to move between cells · Click away or Enter to save · Escape to cancel · Click ↺ to repeat the amount across all 12 months
        </p>
      </div>
    </div>
  )
}
