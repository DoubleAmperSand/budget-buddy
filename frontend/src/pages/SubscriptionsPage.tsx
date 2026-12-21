import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { subscriptionApi } from '@/lib/api'
import { Subscription, DetectedSubscription } from '@/types'
import { BrandIcon } from '@/components/ui/BrandIcon'
import { toast } from 'sonner'
import {
  Plus, Pencil, Trash2, Search, RefreshCw,
  CalendarDays, TrendingUp, CreditCard, Zap,
  X, ChevronDown, ExternalLink, Check, AlertCircle,
} from 'lucide-react'
import { useAccountLookups } from '@/hooks/useAccounts'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(dateStr)
  target.setHours(0, 0, 0, 0)
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
}

function fmt(amount: number, cycle: string) {
  const s = amount.toLocaleString('en-NZ', { style: 'currency', currency: 'NZD' })
  return cycle === 'annual' ? `${s}/yr` : `${s}/mo`
}

function toMonthly(amount: number, cycle: string) {
  return cycle === 'annual' ? amount / 12 : amount
}

function renewalLabel(dateStr: string | null): string {
  const d = daysUntil(dateStr)
  if (d === null) return '—'
  if (d === 0) return 'Today!'
  if (d === 1) return 'Tomorrow'
  if (d < 0) return 'Overdue'
  return `in ${d}d`
}

function renewalUrgency(dateStr: string | null): 'urgent' | 'soon' | 'ok' {
  const d = daysUntil(dateStr)
  if (d === null) return 'ok'
  if (d <= 3) return 'urgent'
  if (d <= 14) return 'soon'
  return 'ok'
}


// ---------------------------------------------------------------------------
// Empty form state
// ---------------------------------------------------------------------------
const EMPTY_FORM = {
  name: '',
  provider: '',
  domain: '',
  plan: '',
  amount: '',
  billingCycle: 'monthly' as 'monthly' | 'annual',
  billingDay: '',
  billingMonth: '',
  account: '',
  categoryName: '',
  url: '',
  isActive: true,
  notes: '',
  color: '',
}

type FormState = typeof EMPTY_FORM

// ---------------------------------------------------------------------------
// Add/Edit Modal
// ---------------------------------------------------------------------------
function SubscriptionModal({
  initial,
  onClose,
  onSave,
}: {
  initial?: Partial<FormState> & { id?: number }
  onClose: () => void
  onSave: (data: FormState & { id?: number }) => void
}) {
  const { accounts } = useAccountLookups()
  const [form, setForm] = useState<FormState>({
    ...EMPTY_FORM,
    ...initial,
    amount: initial?.amount != null ? String(initial.amount) : '',
    billingDay: initial?.billingDay != null ? String(initial.billingDay) : '',
    billingMonth: initial?.billingMonth != null ? String(initial.billingMonth) : '',
    billingCycle: (initial?.billingCycle as 'monthly' | 'annual') || 'monthly',
  })

  const set = (k: keyof FormState, v: unknown) => setForm(f => ({ ...f, [k]: v }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim() || !form.amount) {
      toast.error('Name and amount are required')
      return
    }
    onSave({ ...form, id: initial?.id })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-border">
          <h2 className="text-lg font-semibold">{initial?.id ? 'Edit Subscription' : 'Add Subscription'}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={submit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* Name + Domain row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Service name *</label>
              <input
                className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                value={form.name}
                onChange={e => set('name', e.target.value)}
                placeholder="Spotify"
                required
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Domain (for logo)</label>
              <input
                className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                value={form.domain}
                onChange={e => set('domain', e.target.value)}
                placeholder="spotify.com"
              />
            </div>
          </div>

          {/* Plan + Provider */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Plan</label>
              <input
                className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                value={form.plan}
                onChange={e => set('plan', e.target.value)}
                placeholder="Premium Duo"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Provider</label>
              <input
                className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                value={form.provider}
                onChange={e => set('provider', e.target.value)}
                placeholder="Spotify AB"
              />
            </div>
          </div>

          {/* Amount + Billing cycle */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Amount (NZD) *</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="w-full border border-border rounded-lg pl-6 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.amount}
                  onChange={e => set('amount', e.target.value)}
                  placeholder="28.99"
                  required
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Billing cycle</label>
              <div className="relative">
                <select
                  className="w-full border border-border rounded-lg px-3 py-2 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white"
                  value={form.billingCycle}
                  onChange={e => set('billingCycle', e.target.value as 'monthly' | 'annual')}
                >
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                </select>
                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Billing day + month */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">
                Billing day{form.billingCycle === 'annual' ? ' & month' : ' of month'}
              </label>
              <input
                type="number"
                min="1"
                max="31"
                className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                value={form.billingDay}
                onChange={e => set('billingDay', e.target.value)}
                placeholder="8"
              />
            </div>
            {form.billingCycle === 'annual' && (
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Billing month</label>
                <div className="relative">
                  <select
                    className="w-full border border-border rounded-lg px-3 py-2 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white"
                    value={form.billingMonth}
                    onChange={e => set('billingMonth', e.target.value)}
                  >
                    <option value="">Select month</option>
                    {MONTHS.map((m, i) => (
                      <option key={m} value={String(i + 1)}>{m}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                </div>
              </div>
            )}
          </div>

          {/* Account + Category */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Account</label>
              <div className="relative">
                <select
                  className="w-full border border-border rounded-lg px-3 py-2 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-primary/30 bg-white"
                  value={form.account}
                  onChange={e => set('account', e.target.value)}
                >
                  <option value="">Select account</option>
                  {accounts.filter(a => a.accountType === 'transaction').map(a => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Budget category</label>
              <input
                className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                value={form.categoryName}
                onChange={e => set('categoryName', e.target.value)}
                placeholder="Streaming Services"
              />
            </div>
          </div>

          {/* URL */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Website URL</label>
            <input
              className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              value={form.url}
              onChange={e => set('url', e.target.value)}
              placeholder="https://spotify.com"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Notes</label>
            <textarea
              rows={2}
              className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
              value={form.notes}
              onChange={e => set('notes', e.target.value)}
              placeholder="Optional notes…"
            />
          </div>

          {/* Active toggle */}
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <div
              onClick={() => set('isActive', !form.isActive)}
              className={`w-10 h-5.5 rounded-full transition-colors relative ${form.isActive ? 'bg-primary' : 'bg-muted-foreground/30'}`}
              style={{ height: '22px', width: '40px' }}
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${form.isActive ? 'translate-x-[18px]' : 'translate-x-0.5'}`}
              />
            </div>
            <span className="text-sm text-muted-foreground">Active subscription</span>
          </label>
        </form>

        {/* Footer */}
        <div className="flex justify-end gap-3 p-6 border-t border-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border text-sm font-medium text-muted-foreground hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="sub-form"
            onClick={submit}
            className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {initial?.id ? 'Save changes' : 'Add subscription'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Detect modal — shows candidates from the auto-detect scan
// ---------------------------------------------------------------------------
function DetectModal({
  candidates,
  onClose,
  onImport,
}: {
  candidates: DetectedSubscription[]
  onClose: () => void
  onImport: (c: DetectedSubscription) => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between p-6 border-b border-border">
          <div>
            <h2 className="text-lg font-semibold">Detected Subscriptions</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {candidates.length} recurring payment{candidates.length !== 1 ? 's' : ''} found in your transaction history
            </p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {candidates.length === 0 && (
            <div className="text-center py-12 text-muted-foreground text-sm">
              No new recurring payments detected. Make sure you have reconciled transactions first.
            </div>
          )}
          {candidates.map((c, i) => (
            <div key={i} className="flex items-center gap-3 p-3 rounded-xl border border-border hover:border-primary/30 hover:bg-primary/5 transition-all">
              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${c.confidence === 'high' ? 'bg-emerald-500' : 'bg-amber-400'}`} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate capitalize">{c.key}</p>
                <p className="text-xs text-muted-foreground truncate">{c.description}</p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-xs text-muted-foreground">
                    {c.billingCycle === 'annual' ? 'Annual' : 'Monthly'} · {c.count} transactions
                  </span>
                  {c.categoryName && (
                    <span className="text-xs bg-muted rounded px-1.5 py-0.5">{c.categoryName}</span>
                  )}
                  <span className={`text-xs rounded px-1.5 py-0.5 ${c.confidence === 'high' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                    {c.confidence} confidence
                  </span>
                </div>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-sm font-semibold">
                  {c.amount.toLocaleString('en-NZ', { style: 'currency', currency: 'NZD' })}
                </p>
                <p className="text-xs text-muted-foreground">{c.billingCycle === 'annual' ? '/yr' : '/mo'}</p>
              </div>
              <button
                onClick={() => onImport(c)}
                className="ml-1 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-medium hover:bg-primary/90 transition-colors flex-shrink-0"
              >
                Add
              </button>
            </div>
          ))}
        </div>

        <div className="p-4 border-t border-border flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border text-sm font-medium text-muted-foreground hover:bg-muted transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Subscription card
// ---------------------------------------------------------------------------
function SubCard({
  sub,
  onEdit,
  onDelete,
  onToggle,
}: {
  sub: Subscription
  onEdit: (s: Subscription) => void
  onDelete: (id: number) => void
  onToggle: (s: Subscription) => void
}) {
  const { labels: ACCOUNT_LABELS } = useAccountLookups()
  const urgency = renewalUrgency(sub.nextRenewal)
  const days = daysUntil(sub.nextRenewal)

  return (
    <div className={`bg-white rounded-2xl border transition-all duration-200 overflow-hidden group ${sub.isActive ? 'border-border hover:border-primary/30 hover:shadow-md' : 'border-border/50 opacity-60'}`}>
      {/* Colour accent strip */}
      <div className="h-1" style={{ backgroundColor: sub.color || '#6366f1' }} />

      <div className="p-5">
        {/* Top row */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <BrandIcon domain={sub.domain} name={sub.name} color={sub.color} size={40} />
            <div>
              <p className="font-semibold text-foreground leading-tight">{sub.name}</p>
              {sub.plan && <p className="text-xs text-muted-foreground">{sub.plan}</p>}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            {sub.url && (
              <a
                href={sub.url}
                target="_blank"
                rel="noreferrer"
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground transition-colors"
                title="Visit website"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              onClick={() => onEdit(sub)}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onDelete(sub.id)}
              className="p-1.5 rounded-lg hover:bg-red-50 text-muted-foreground hover:text-red-500 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Amount */}
        <div className="mb-3">
          <p className="text-2xl font-bold text-foreground leading-none">
            {sub.amount.toLocaleString('en-NZ', { style: 'currency', currency: 'NZD' })}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {sub.billingCycle === 'annual'
              ? `per year · ${(sub.amount / 12).toLocaleString('en-NZ', { style: 'currency', currency: 'NZD' })}/mo`
              : `per month · ${(sub.amount * 12).toLocaleString('en-NZ', { style: 'currency', currency: 'NZD' })}/yr`
            }
          </p>
        </div>

        {/* Renewal */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">
              {sub.nextRenewal
                ? new Date(sub.nextRenewal).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })
                : sub.billingDay
                  ? `Day ${sub.billingDay}${sub.billingCycle === 'annual' && sub.billingMonth ? ` ${MONTHS[sub.billingMonth - 1]}` : ''}`
                  : '—'
              }
            </span>
          </div>
          {sub.nextRenewal && (
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
              urgency === 'urgent' ? 'bg-red-50 text-red-600' :
              urgency === 'soon' ? 'bg-amber-50 text-amber-700' :
              'bg-muted text-muted-foreground'
            }`}>
              {renewalLabel(sub.nextRenewal)}
            </span>
          )}
        </div>

        {/* Footer tags */}
        <div className="flex items-center gap-1.5 mt-3 flex-wrap">
          {sub.account && (
            <span className="text-xs bg-muted rounded-full px-2 py-0.5 text-muted-foreground">
              {ACCOUNT_LABELS[sub.account] ?? sub.account}
            </span>
          )}
          {sub.categoryName && (
            <span className="text-xs bg-primary/10 text-primary rounded-full px-2 py-0.5">
              {sub.categoryName}
            </span>
          )}
          {sub.autoDetected && (
            <span className="text-xs bg-emerald-50 text-emerald-700 rounded-full px-2 py-0.5 flex items-center gap-1">
              <Zap className="w-2.5 h-2.5" /> Auto-detected
            </span>
          )}
          {!sub.isActive && (
            <span className="text-xs bg-muted text-muted-foreground rounded-full px-2 py-0.5">Inactive</span>
          )}
        </div>
      </div>

      {/* Active toggle footer */}
      <div className="px-5 pb-4 flex items-center justify-between">
        <button
          onClick={() => onToggle(sub)}
          className="text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          {sub.isActive ? 'Mark inactive' : 'Mark active'}
        </button>
        {days !== null && days <= 14 && days >= 0 && (
          <div className="flex items-center gap-1 text-xs text-amber-600">
            <AlertCircle className="w-3 h-3" />
            Renews {renewalLabel(sub.nextRenewal)}
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------
export function SubscriptionsPage() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [editTarget, setEditTarget] = useState<Subscription | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [prefilledForm, setPrefilledForm] = useState<Partial<FormState> | null>(null)
  const [detectCandidates, setDetectCandidates] = useState<DetectedSubscription[] | null>(null)
  const [detecting, setDetecting] = useState(false)

  const { data: subs = [], isLoading } = useQuery<Subscription[]>({
    queryKey: ['subscriptions'],
    queryFn: subscriptionApi.list,
  })

  const createMut = useMutation({
    mutationFn: (data: Record<string, unknown>) => subscriptionApi.create(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['subscriptions'] }); setShowAdd(false); setPrefilledForm(null); toast.success('Subscription added') },
    onError: (e: Error) => toast.error(e.message),
  })

  const updateMut = useMutation({
    mutationFn: ({ id, ...data }: Record<string, unknown>) => subscriptionApi.update(id as number, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['subscriptions'] }); setEditTarget(null); toast.success('Subscription updated') },
    onError: (e: Error) => toast.error(e.message),
  })

  const deleteMut = useMutation({
    mutationFn: (id: number) => subscriptionApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['subscriptions'] }); toast.success('Subscription removed') },
    onError: (e: Error) => toast.error(e.message),
  })

  const handleSave = (form: FormState & { id?: number }) => {
    const payload = {
      ...form,
      amount: parseFloat(form.amount as string),
      billingDay: form.billingDay ? parseInt(form.billingDay as string) : null,
      billingMonth: form.billingMonth ? parseInt(form.billingMonth as string) : null,
    }
    if (form.id) {
      updateMut.mutate({ id: form.id, ...payload })
    } else {
      createMut.mutate(payload)
    }
  }

  const handleDetect = async () => {
    setDetecting(true)
    try {
      const candidates = await subscriptionApi.detect()
      setDetectCandidates(candidates)
    } catch (e: unknown) {
      toast.error((e as Error).message)
    } finally {
      setDetecting(false)
    }
  }

  const handleImportCandidate = (c: DetectedSubscription) => {
    setDetectCandidates(null)
    setPrefilledForm({
      name: c.key.split(' ').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
      amount: String(c.amount),
      billingCycle: c.billingCycle,
      billingDay: c.billingDay != null ? String(c.billingDay) : '',
      billingMonth: c.billingMonth != null ? String(c.billingMonth) : '',
      account: c.account,
      categoryName: c.categoryName ?? '',
    })
    setShowAdd(true)
  }

  // Summary stats
  const active = subs.filter(s => s.isActive)
  const totalMonthly = active.reduce((sum, s) => sum + toMonthly(s.amount, s.billingCycle), 0)
  const totalAnnual = totalMonthly * 12
  const upcoming = active
    .filter(s => { const d = daysUntil(s.nextRenewal); return d !== null && d >= 0 && d <= 30 })
    .sort((a, b) => (daysUntil(a.nextRenewal) ?? 999) - (daysUntil(b.nextRenewal) ?? 999))

  // Filter + search
  const filtered = subs.filter(s => {
    if (!showInactive && !s.isActive) return false
    if (!search) return true
    const q = search.toLowerCase()
    return (
      s.name.toLowerCase().includes(q) ||
      (s.plan ?? '').toLowerCase().includes(q) ||
      (s.categoryName ?? '').toLowerCase().includes(q)
    )
  })

  return (
    <div className="flex-1 overflow-y-auto p-4 lg:p-6 space-y-6">
      {/* Summary bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-border p-5 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <CreditCard className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Monthly spend</p>
            <p className="text-xl font-bold text-foreground">
              {totalMonthly.toLocaleString('en-NZ', { style: 'currency', currency: 'NZD' })}
            </p>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-border p-5 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center">
            <TrendingUp className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Annual spend</p>
            <p className="text-xl font-bold text-foreground">
              {totalAnnual.toLocaleString('en-NZ', { style: 'currency', currency: 'NZD' })}
            </p>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-border p-5 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-violet-50 flex items-center justify-center">
            <Check className="w-5 h-5 text-violet-600" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Active subscriptions</p>
            <p className="text-xl font-bold text-foreground">{active.length}</p>
          </div>
        </div>
      </div>

      {/* Upcoming renewals strip */}
      {upcoming.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <CalendarDays className="w-4 h-4 text-amber-600" />
            <span className="text-sm font-semibold text-amber-900">Upcoming renewals (next 30 days)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {upcoming.map(s => {
              const d = daysUntil(s.nextRenewal)
              return (
                <div key={s.id} className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium ${d !== null && d <= 3 ? 'bg-red-100 text-red-700' : 'bg-white text-foreground border border-border'}`}>
                  <BrandIcon domain={s.domain} name={s.name} color={s.color} size={24} />
                  <span>{s.name}</span>
                  <span className="text-muted-foreground">·</span>
                  <span>{fmt(s.amount, s.billingCycle)}</span>
                  <span className="text-muted-foreground">·</span>
                  <span className={d !== null && d <= 3 ? 'text-red-600 font-bold' : 'text-muted-foreground'}>
                    {renewalLabel(s.nextRenewal)}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              className="w-full border border-border rounded-xl pl-9 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              placeholder="Search subscriptions…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 cursor-pointer select-none text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={e => setShowInactive(e.target.checked)}
              className="rounded"
            />
            Show inactive
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleDetect}
            disabled={detecting}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-sm font-medium text-muted-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${detecting ? 'animate-spin' : ''}`} />
            {detecting ? 'Scanning…' : 'Auto-detect'}
          </button>
          <button
            onClick={() => { setPrefilledForm(null); setShowAdd(true) }}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Add subscription
          </button>
        </div>
      </div>

      {/* Card grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="bg-white rounded-2xl border border-border h-52 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20">
          <div className="w-16 h-16 rounded-2xl bg-muted mx-auto flex items-center justify-center mb-4">
            <CreditCard className="w-8 h-8 text-muted-foreground" />
          </div>
          <p className="text-lg font-semibold text-foreground mb-1">No subscriptions yet</p>
          <p className="text-sm text-muted-foreground mb-6">
            Add your digital subscriptions manually or use Auto-detect to find them from your transactions.
          </p>
          <button
            onClick={() => { setPrefilledForm(null); setShowAdd(true) }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <Plus className="w-4 h-4" /> Add your first subscription
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map(s => (
            <SubCard
              key={s.id}
              sub={s}
              onEdit={setEditTarget}
              onDelete={id => {
                if (confirm(`Remove ${s.name}?`)) deleteMut.mutate(id)
              }}
              onToggle={sub => updateMut.mutate({ id: sub.id, isActive: !sub.isActive })}
            />
          ))}
        </div>
      )}

      {/* Modals */}
      {(showAdd || prefilledForm) && (
        <SubscriptionModal
          initial={prefilledForm ?? undefined}
          onClose={() => { setShowAdd(false); setPrefilledForm(null) }}
          onSave={handleSave}
        />
      )}
      {editTarget && (
        <SubscriptionModal
          initial={{
            id: editTarget.id,
            name: editTarget.name,
            provider: editTarget.provider ?? '',
            domain: editTarget.domain ?? '',
            plan: editTarget.plan ?? '',
            amount: String(editTarget.amount),
            billingCycle: editTarget.billingCycle,
            billingDay: editTarget.billingDay != null ? String(editTarget.billingDay) : '',
            billingMonth: editTarget.billingMonth != null ? String(editTarget.billingMonth) : '',
            account: editTarget.account ?? '',
            categoryName: editTarget.categoryName ?? '',
            url: editTarget.url ?? '',
            isActive: editTarget.isActive,
            notes: editTarget.notes ?? '',
            color: editTarget.color ?? '',
          }}
          onClose={() => setEditTarget(null)}
          onSave={handleSave}
        />
      )}
      {detectCandidates !== null && (
        <DetectModal
          candidates={detectCandidates}
          onClose={() => setDetectCandidates(null)}
          onImport={handleImportCandidate}
        />
      )}
    </div>
  )
}
