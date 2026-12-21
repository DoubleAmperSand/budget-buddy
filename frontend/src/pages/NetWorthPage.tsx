import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Landmark, Plus, Pencil, Trash2, TrendingUp, TrendingDown, Home, Car, Bitcoin, BarChart2, Briefcase, HelpCircle } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import api from '@/lib/api'

interface Asset {
  id: number
  name: string
  assetType: 'property' | 'vehicle' | 'stock' | 'crypto' | 'investment' | 'other'
  currentValue: number
  currency: string
  growthRate: number | null
  notes: string | null
  isLiability: boolean
}

interface NetWorthData {
  assets: Asset[]
  akahuAccounts: { id: string; name: string; budgetAccount: string; balance: number | null }[]
  assetTotal: number
  liabilityTotal: number
  bankTotal: number
  netWorth: number
}

const TYPE_ICONS: Record<string, React.ElementType> = {
  property: Home, vehicle: Car, stock: BarChart2, crypto: Bitcoin,
  investment: TrendingUp, other: HelpCircle,
}

const TYPE_LABELS: Record<string, string> = {
  property: 'Property', vehicle: 'Vehicle', stock: 'Stock / ETF',
  crypto: 'Crypto', investment: 'Investment', other: 'Other',
}

const BLANK = {
  name: '', assetType: 'other' as Asset['assetType'],
  currentValue: '', growthRate: '', notes: '', isLiability: false,
}

export function NetWorthPage() {
  const qc = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Asset | null>(null)
  const [form, setForm] = useState(BLANK)

  const { data } = useQuery<NetWorthData>({
    queryKey: ['net-worth'],
    queryFn: () => api.get('/assets/net-worth').then(r => r.data),
  })

  const invalidate = () => qc.invalidateQueries({ queryKey: ['net-worth'] })

  const createMutation = useMutation({
    mutationFn: (d: object) => api.post('/assets', d).then(r => r.data),
    onSuccess: () => { invalidate(); setCreating(false); setForm(BLANK); toast.success('Asset added') },
    onError: () => toast.error('Failed to add asset'),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: object }) => api.patch(`/assets/${id}`, d).then(r => r.data),
    onSuccess: () => { invalidate(); setEditing(null); setCreating(false); toast.success('Asset updated') },
    onError: () => toast.error('Failed to update asset'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/assets/${id}`),
    onSuccess: () => { invalidate(); toast.success('Asset removed') },
    onError: () => toast.error('Failed to remove asset'),
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const payload = {
      name: form.name,
      assetType: form.assetType,
      currentValue: parseFloat(form.currentValue) || 0,
      growthRate: form.growthRate ? parseFloat(form.growthRate) : null,
      notes: form.notes || null,
      isLiability: form.isLiability,
    }
    if (editing) updateMutation.mutate({ id: editing.id, d: payload })
    else createMutation.mutate(payload)
  }

  function startEdit(a: Asset) {
    setEditing(a)
    setForm({
      name: a.name, assetType: a.assetType, isLiability: a.isLiability,
      currentValue: String(a.currentValue),
      growthRate: a.growthRate != null ? String(a.growthRate) : '',
      notes: a.notes ?? '',
    })
    setCreating(true)
  }

  const nw = data?.netWorth ?? 0
  const assets = (data?.assets ?? []).filter(a => !a.isLiability)
  const liabilities = (data?.assets ?? []).filter(a => a.isLiability)
  const bankAccounts = data?.akahuAccounts ?? []

  return (
    <div className="flex-1 overflow-auto p-4 lg:p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Net Worth</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Assets, liabilities, and live account balances</p>
        </div>
        <button
          onClick={() => { setEditing(null); setForm(BLANK); setCreating(true) }}
          className="flex items-center gap-2 px-4 py-2 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 transition-colors"
        >
          <Plus className="w-4 h-4" /> Add asset
        </button>
      </div>

      {/* Summary tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-border shadow-sm p-5 col-span-2 md:col-span-1">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Net Worth</p>
          <p className={`text-2xl font-bold mt-1 ${nw >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>{formatCurrency(nw)}</p>
        </div>
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-border shadow-sm p-5">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Assets</p>
          <p className="text-xl font-bold mt-1 text-foreground">{formatCurrency((data?.assetTotal ?? 0) + (data?.bankTotal ?? 0))}</p>
        </div>
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-border shadow-sm p-5">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Bank Balances</p>
          <p className="text-xl font-bold mt-1 text-foreground">{formatCurrency(data?.bankTotal ?? 0)}</p>
        </div>
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-border shadow-sm p-5">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Liabilities</p>
          <p className="text-xl font-bold mt-1 text-red-500">{formatCurrency(data?.liabilityTotal ?? 0)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Assets */}
        <div>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Assets</h2>

          {/* Bank accounts from Akahu */}
          {bankAccounts.length > 0 && (
            <div className="space-y-2 mb-4">
              {bankAccounts.filter(a => (a.balance ?? 0) >= 0).map(a => (
                <div key={a.id} className="flex items-center justify-between bg-white dark:bg-gray-900 rounded-xl border border-border px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center">
                      <Landmark className="w-4 h-4 text-blue-500" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{a.name}</p>
                      <p className="text-xs text-muted-foreground">Bank account (Akahu)</p>
                    </div>
                  </div>
                  <p className="text-sm font-semibold text-emerald-600">{formatCurrency(a.balance)}</p>
                </div>
              ))}
            </div>
          )}

          {/* Manual assets */}
          <div className="space-y-2">
            {assets.map(a => {
              const Icon = TYPE_ICONS[a.assetType] ?? HelpCircle
              return (
                <div key={a.id} className="flex items-center justify-between bg-white dark:bg-gray-900 rounded-xl border border-border px-4 py-3 group">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-emerald-600" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{a.name}</p>
                      <p className="text-xs text-muted-foreground">{TYPE_LABELS[a.assetType]}{a.growthRate ? ` · ${a.growthRate}% p.a.` : ''}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">{formatCurrency(a.currentValue)}</p>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => startEdit(a)} className="p-1 rounded text-muted-foreground hover:text-foreground transition-colors">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => deleteMutation.mutate(a.id)} className="p-1 rounded text-muted-foreground hover:text-red-500 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
            {assets.length === 0 && bankAccounts.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-8">No assets added yet</p>
            )}
          </div>
        </div>

        {/* Liabilities */}
        <div>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Liabilities</h2>

          {/* Negative bank balances (overdrafts, credit cards) */}
          {bankAccounts.filter(a => (a.balance ?? 0) < 0).map(a => (
            <div key={a.id} className="flex items-center justify-between bg-white dark:bg-gray-900 rounded-xl border border-border px-4 py-3 mb-2">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-900/20 flex items-center justify-center">
                  <TrendingDown className="w-4 h-4 text-red-500" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">{a.name}</p>
                  <p className="text-xs text-muted-foreground">Bank account (Akahu)</p>
                </div>
              </div>
              <p className="text-sm font-semibold text-red-500">{formatCurrency(a.balance)}</p>
            </div>
          ))}

          <div className="space-y-2">
            {liabilities.map(a => {
              const Icon = TYPE_ICONS[a.assetType] ?? HelpCircle
              return (
                <div key={a.id} className="flex items-center justify-between bg-white dark:bg-gray-900 rounded-xl border border-border px-4 py-3 group">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-900/20 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-red-500" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{a.name}</p>
                      <p className="text-xs text-muted-foreground">{TYPE_LABELS[a.assetType]}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-red-500">{formatCurrency(a.currentValue)}</p>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => startEdit(a)} className="p-1 rounded text-muted-foreground hover:text-foreground transition-colors">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => deleteMutation.mutate(a.id)} className="p-1 rounded text-muted-foreground hover:text-red-500 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
            {liabilities.length === 0 && bankAccounts.filter(a => (a.balance ?? 0) < 0).length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-8">No liabilities added</p>
            )}
          </div>

          <button
            onClick={() => { setEditing(null); setForm({ ...BLANK, isLiability: true }); setCreating(true) }}
            className="mt-4 flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <Plus className="w-4 h-4" /> Add liability
          </button>
        </div>
      </div>

      {/* Create / Edit modal */}
      {creating && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setCreating(false)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-5 border-b border-border">
              <h2 className="font-semibold text-foreground">
                {editing ? 'Edit asset' : form.isLiability ? 'Add liability' : 'Add asset'}
              </h2>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  placeholder={form.isLiability ? 'e.g. Mortgage' : 'e.g. Family home'}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Type</label>
                  <select
                    value={form.assetType}
                    onChange={e => setForm(f => ({ ...f, assetType: e.target.value as Asset['assetType'] }))}
                    className="w-full h-9 px-2 rounded-lg border border-border bg-background text-sm"
                  >
                    {Object.entries(TYPE_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Current value</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={form.currentValue}
                    onChange={e => setForm(f => ({ ...f, currentValue: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">Annual growth rate % (optional)</label>
                <input
                  type="number" step="0.1"
                  value={form.growthRate}
                  onChange={e => setForm(f => ({ ...f, growthRate: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  placeholder="e.g. 3.5 for 3.5% p.a."
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isLiability}
                  onChange={e => setForm(f => ({ ...f, isLiability: e.target.checked }))}
                  className="rounded"
                />
                <span className="text-sm text-foreground">This is a liability (debt, loan, mortgage)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreating(false)} className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground bg-muted hover:bg-muted/80 rounded-xl transition-colors">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm font-medium bg-primary text-white rounded-xl hover:bg-primary/90 transition-colors">
                  {editing ? 'Save changes' : 'Add'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
