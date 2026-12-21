import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, Pencil, Trash2, Repeat, TrendingDown, TrendingUp } from 'lucide-react'
import { formatCurrency, cn } from '@/lib/utils'
import api from '@/lib/api'

interface RecurringItem {
  id: number
  name: string
  amount: number
  transType: 'debit' | 'credit'
  frequency: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'semiannual' | 'yearly'
  dayOfMonth: number | null
  startDate: string
  endDate: string | null
  account: string | null
  categoryName: string | null
  isActive: boolean
  autoGenerate: boolean
  weekendAdjust: 'none' | 'previous_friday' | 'next_monday' | null
  notes: string | null
}

interface RecurringForm {
  name: string; amount: string; transType: 'debit' | 'credit'
  frequency: RecurringItem['frequency']; dayOfMonth: string
  startDate: string; endDate: string; account: string; categoryName: string
  autoGenerate: boolean; weekendAdjust: 'none' | 'previous_friday' | 'next_monday'; notes: string
}

const BLANK: RecurringForm = {
  name: '', amount: '', transType: 'debit', frequency: 'monthly', dayOfMonth: '1',
  startDate: new Date().toISOString().split('T')[0], endDate: '',
  account: '', categoryName: '', autoGenerate: false, weekendAdjust: 'none', notes: '',
}

const FREQ_LABELS: Record<string, string> = {
  weekly: 'Weekly', biweekly: 'Bi-weekly', monthly: 'Monthly',
  quarterly: 'Quarterly', semiannual: 'Semi-annual', yearly: 'Yearly',
}

const FREQ_FACTORS: Record<string, number> = {
  weekly: 4.33, biweekly: 2.17, monthly: 1, quarterly: 1 / 3, semiannual: 1 / 6, yearly: 1 / 12,
}

const WEEKEND_LABELS: Record<string, string> = {
  none: 'No adjustment', previous_friday: 'Previous Friday', next_monday: 'Next Monday',
}

function monthlyEst(item: RecurringItem) {
  return item.amount * (FREQ_FACTORS[item.frequency] ?? 1)
}

export function RecurringPage() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<RecurringItem | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<RecurringForm>(BLANK)

  const { data: items = [] } = useQuery<RecurringItem[]>({
    queryKey: ['recurring'],
    queryFn: () => api.get('/recurring').then(r => r.data),
  })

  const inv = () => qc.invalidateQueries({ queryKey: ['recurring'] })

  const createMut = useMutation({
    mutationFn: (d: object) => api.post('/recurring', d).then(r => r.data),
    onSuccess: () => { inv(); setCreating(false); setForm(BLANK); toast.success('Recurring transaction created') },
    onError: () => toast.error('Failed to create recurring transaction'),
  })

  const updateMut = useMutation({
    mutationFn: ({ id, d }: { id: number; d: object }) => api.patch(`/recurring/${id}`, d).then(r => r.data),
    onSuccess: () => { inv(); setEditing(null); toast.success('Updated') },
    onError: () => toast.error('Failed to update'),
  })

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/recurring/${id}`).then(r => r.data),
    onSuccess: () => { inv(); toast.success('Deleted') },
    onError: () => toast.error('Failed to delete'),
  })

  function startEdit(item: RecurringItem) {
    setEditing(item); setCreating(false)
    setForm({
      name: item.name, amount: String(item.amount), transType: item.transType,
      frequency: item.frequency, dayOfMonth: item.dayOfMonth ? String(item.dayOfMonth) : '1',
      startDate: item.startDate.split('T')[0], endDate: item.endDate ? item.endDate.split('T')[0] : '',
      account: item.account ?? '', categoryName: item.categoryName ?? '',
      autoGenerate: item.autoGenerate, weekendAdjust: item.weekendAdjust ?? 'none',
      notes: item.notes ?? '',
    })
  }

  function cancel() { setEditing(null); setCreating(false); setForm(BLANK) }

  function save() {
    const d = {
      name: form.name, amount: parseFloat(form.amount),
      transType: form.transType, frequency: form.frequency,
      dayOfMonth: form.dayOfMonth ? parseInt(form.dayOfMonth) : null,
      startDate: form.startDate, endDate: form.endDate || null,
      account: form.account || null, categoryName: form.categoryName || null,
      autoGenerate: form.autoGenerate, weekendAdjust: form.weekendAdjust,
      notes: form.notes || null,
    }
    if (editing) updateMut.mutate({ id: editing.id, d })
    else createMut.mutate(d)
  }

  const debits = items.filter(r => r.transType === 'debit')
  const credits = items.filter(r => r.transType === 'credit')
  const monthlyOut = debits.reduce((s, r) => s + monthlyEst(r), 0)
  const monthlyIn  = credits.reduce((s, r) => s + monthlyEst(r), 0)
  const netMonthly = monthlyIn - monthlyOut
  const showForm = creating || editing !== null

  return (
    <div className="flex-1 overflow-auto bg-background">
      <div className="p-6 space-y-6 max-w-5xl mx-auto">

        {/* Summary cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { label: 'Monthly Outgoing', value: monthlyOut, color: 'text-red-600', sub: `${debits.length} items` },
            { label: 'Monthly Incoming', value: monthlyIn,  color: 'text-emerald-600', sub: `${credits.length} items` },
            { label: 'Net Monthly',      value: Math.abs(netMonthly), color: netMonthly >= 0 ? 'text-emerald-600' : 'text-red-600', sub: netMonthly >= 0 ? 'surplus' : 'deficit' },
          ].map(({ label, value, color, sub }) => (
            <div key={label} className="bg-white rounded-2xl border border-border p-5 shadow-sm">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
              <p className={`text-xl font-bold mt-1 ${color}`}>{formatCurrency(value)}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <button
            onClick={() => { setCreating(true); setEditing(null); setForm(BLANK) }}
            className="flex items-center gap-2 bg-primary text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
          >
            <Plus className="w-4 h-4" /> Add Recurring
          </button>
        </div>

        {/* Form */}
        {showForm && (
          <div className="bg-white rounded-2xl border border-border p-6 shadow-sm">
            <h3 className="text-sm font-semibold text-foreground mb-4">
              {creating ? 'New Recurring Transaction' : `Edit: ${editing?.name}`}
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Name *</label>
                <input
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Netflix subscription"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Amount *</label>
                <input
                  type="number" min="0" step="0.01"
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Type</label>
                <select
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.transType} onChange={e => setForm(f => ({ ...f, transType: e.target.value as 'debit' | 'credit' }))}
                >
                  <option value="debit">Expense (debit)</option>
                  <option value="credit">Income (credit)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Frequency</label>
                <select
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.frequency} onChange={e => setForm(f => ({ ...f, frequency: e.target.value as RecurringItem['frequency'] }))}
                >
                  {Object.entries(FREQ_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Day of Month</label>
                <input
                  type="number" min="1" max="31"
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.dayOfMonth} onChange={e => setForm(f => ({ ...f, dayOfMonth: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Weekend Adjustment</label>
                <select
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.weekendAdjust} onChange={e => setForm(f => ({ ...f, weekendAdjust: e.target.value as RecurringForm['weekendAdjust'] }))}
                >
                  {Object.entries(WEEKEND_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Start Date *</label>
                <input
                  type="date"
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.startDate} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">End Date</label>
                <input
                  type="date"
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.endDate} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Account</label>
                <input
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.account} onChange={e => setForm(f => ({ ...f, account: e.target.value }))}
                  placeholder="e.g. bills"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Category</label>
                <input
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.categoryName} onChange={e => setForm(f => ({ ...f, categoryName: e.target.value }))}
                  placeholder="e.g. Entertainment"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-muted-foreground mb-1">Notes</label>
                <input
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  placeholder="Optional notes…"
                />
              </div>
              <div className="col-span-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox" checked={form.autoGenerate}
                    onChange={e => setForm(f => ({ ...f, autoGenerate: e.target.checked }))}
                    className="rounded border-border"
                  />
                  <span className="text-sm text-foreground">Auto-generate transactions</span>
                </label>
              </div>
            </div>
            <div className="flex items-center gap-3 mt-5">
              <button
                onClick={save}
                disabled={!form.name.trim() || !form.amount || !form.startDate || createMut.isPending || updateMut.isPending}
                className="bg-primary text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {creating ? 'Create' : 'Save Changes'}
              </button>
              <button onClick={cancel} className="text-sm text-muted-foreground hover:text-foreground px-4 py-2 rounded-lg hover:bg-muted transition-colors">
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-border">
            <h2 className="text-sm font-semibold text-foreground">Recurring Transactions</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{items.length} item{items.length !== 1 ? 's' : ''}</p>
          </div>

          {items.length === 0 ? (
            <div className="py-16 flex flex-col items-center gap-3 text-muted-foreground">
              <Repeat className="w-8 h-8 opacity-30" />
              <p className="text-sm">No recurring transactions yet</p>
              <button onClick={() => setCreating(true)} className="text-sm text-primary hover:underline">Add one</button>
            </div>
          ) : (
            <div className="divide-y divide-border">
              <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_72px] px-6 py-2 bg-muted/30 text-xs font-medium text-muted-foreground uppercase tracking-wide">
                <div>Name</div><div className="text-right">Amount</div>
                <div>Frequency</div><div className="text-right">Monthly Est.</div>
                <div>Category</div><div />
              </div>
              {items.map(item => (
                <div key={item.id} className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_72px] px-6 py-3 text-sm items-center hover:bg-muted/20 transition-colors">
                  <div className="flex items-center gap-2 min-w-0">
                    {item.transType === 'credit'
                      ? <TrendingUp className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                      : <TrendingDown className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />}
                    <span className="font-medium text-foreground truncate">{item.name}</span>
                  </div>
                  <div className={cn('text-right font-semibold',
                    item.transType === 'credit' ? 'text-emerald-600' : 'text-foreground')}>
                    {formatCurrency(item.amount)}
                  </div>
                  <div>
                    <span className="text-xs bg-muted text-foreground px-2 py-0.5 rounded-full">
                      {FREQ_LABELS[item.frequency]}
                    </span>
                  </div>
                  <div className="text-right text-muted-foreground">{formatCurrency(monthlyEst(item))}</div>
                  <div className="text-muted-foreground truncate">{item.categoryName ?? '—'}</div>
                  <div className="flex items-center gap-1 justify-end">
                    <button onClick={() => startEdit(item)} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => { if (confirm(`Delete "${item.name}"?`)) deleteMut.mutate(item.id) }}
                      className="p-1.5 rounded-lg text-muted-foreground hover:bg-red-50 hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
