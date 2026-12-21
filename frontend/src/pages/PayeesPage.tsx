import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, Pencil, Trash2, Users, Search, X } from 'lucide-react'
import api from '@/lib/api'

interface Payee {
  id: number
  name: string
  pattern: string
  patternType: 'contains' | 'startsWith' | 'regex'
  categoryName: string | null
  account: string | null
  domain: string | null
  notes: string | null
  isActive: boolean
}

type PayeeForm = Omit<Payee, 'id' | 'isActive'>

const BLANK: PayeeForm = {
  name: '', pattern: '', patternType: 'contains',
  categoryName: null, account: null, domain: null, notes: null,
}

const PATTERN_LABELS: Record<string, string> = {
  contains: 'Contains', startsWith: 'Starts with', regex: 'Regex',
}

export function PayeesPage() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Payee | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<PayeeForm>(BLANK)

  const { data: payees = [] } = useQuery<Payee[]>({
    queryKey: ['payees'],
    queryFn: () => api.get('/payees').then(r => r.data),
  })

  const inv = () => qc.invalidateQueries({ queryKey: ['payees'] })

  const createMut = useMutation({
    mutationFn: (d: object) => api.post('/payees', d).then(r => r.data),
    onSuccess: (d) => {
      inv(); setCreating(false); setForm(BLANK)
      toast.success('skipped' in d && d.skipped ? 'A payee with this pattern already exists' : 'Payee created')
    },
    onError: () => toast.error('Failed to create payee'),
  })

  const updateMut = useMutation({
    mutationFn: ({ id, d }: { id: number; d: object }) => api.patch(`/payees/${id}`, d).then(r => r.data),
    onSuccess: () => { inv(); setEditing(null); toast.success('Payee updated') },
    onError: () => toast.error('Failed to update payee'),
  })

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/payees/${id}`).then(r => r.data),
    onSuccess: () => { inv(); toast.success('Payee deleted') },
    onError: () => toast.error('Failed to delete payee'),
  })

  function startEdit(p: Payee) {
    setEditing(p); setCreating(false)
    setForm({ name: p.name, pattern: p.pattern, patternType: p.patternType,
      categoryName: p.categoryName, account: p.account, domain: p.domain, notes: p.notes })
  }

  function cancel() { setEditing(null); setCreating(false); setForm(BLANK) }

  function save() {
    const d = { ...form,
      categoryName: form.categoryName || null, account: form.account || null,
      domain: form.domain || null, notes: form.notes || null,
    }
    if (editing) updateMut.mutate({ id: editing.id, d })
    else createMut.mutate(d)
  }

  const filtered = search.trim()
    ? payees.filter(p =>
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.pattern.toLowerCase().includes(search.toLowerCase()))
    : payees

  const showForm = creating || editing !== null

  return (
    <div className="flex-1 overflow-auto bg-background">
      <div className="p-6 space-y-6 max-w-5xl mx-auto">

        {/* Toolbar */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 border border-border rounded-lg px-3 py-2 bg-white flex-1 max-w-xs">
            <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <input
              type="text"
              placeholder="Search payees…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="text-sm bg-transparent outline-none w-full"
            />
            {search && (
              <button onClick={() => setSearch('')} className="text-muted-foreground hover:text-foreground">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            onClick={() => { setCreating(true); setEditing(null); setForm(BLANK) }}
            className="flex items-center gap-2 bg-primary text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors ml-auto"
          >
            <Plus className="w-4 h-4" /> Add Payee
          </button>
        </div>

        {/* Form */}
        {showForm && (
          <div className="bg-white rounded-2xl border border-border p-6 shadow-sm">
            <h3 className="text-sm font-semibold text-foreground mb-4">
              {creating ? 'New Payee' : `Edit: ${editing?.name}`}
            </h3>
            <div className="grid grid-cols-2 gap-4">
              {([
                ['Name *', 'name', 'e.g. New World Supermarket'],
                ['Pattern *', 'pattern', 'e.g. new world'],
              ] as [string, keyof PayeeForm, string][]).map(([label, key, ph]) => (
                <div key={key}>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
                  <input
                    className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                    value={(form[key] ?? '') as string}
                    onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                    placeholder={ph}
                  />
                </div>
              ))}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Pattern Type</label>
                <select
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.patternType}
                  onChange={e => setForm(f => ({ ...f, patternType: e.target.value as Payee['patternType'] }))}
                >
                  {Object.entries(PATTERN_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              {([
                ['Default Category', 'categoryName', 'e.g. Groceries'],
                ['Account', 'account', 'e.g. bills'],
                ['Domain', 'domain', 'e.g. newworld.co.nz'],
              ] as [string, keyof PayeeForm, string][]).map(([label, key, ph]) => (
                <div key={key}>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
                  <input
                    className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                    value={(form[key] ?? '') as string}
                    onChange={e => setForm(f => ({ ...f, [key]: e.target.value || null }))}
                    placeholder={ph}
                  />
                </div>
              ))}
              <div className="col-span-2">
                <label className="block text-xs font-medium text-muted-foreground mb-1">Notes</label>
                <input
                  className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                  value={form.notes ?? ''}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value || null }))}
                  placeholder="Optional notes…"
                />
              </div>
            </div>
            <div className="flex items-center gap-3 mt-5">
              <button
                onClick={save}
                disabled={!form.name.trim() || !form.pattern.trim() || createMut.isPending || updateMut.isPending}
                className="bg-primary text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {creating ? 'Create Payee' : 'Save Changes'}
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
            <h2 className="text-sm font-semibold text-foreground">Payees</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{filtered.length} payee{filtered.length !== 1 ? 's' : ''}</p>
          </div>

          {filtered.length === 0 ? (
            <div className="py-16 flex flex-col items-center gap-3 text-muted-foreground">
              <Users className="w-8 h-8 opacity-30" />
              <p className="text-sm">{search ? 'No payees match your search' : 'No payees yet'}</p>
              {!search && (
                <button onClick={() => setCreating(true)} className="text-sm text-primary hover:underline">
                  Add your first payee
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-border">
              <div className="grid grid-cols-[2fr_2fr_1fr_1fr_1fr_72px] px-6 py-2 bg-muted/30 text-xs font-medium text-muted-foreground uppercase tracking-wide">
                <div>Name</div><div>Pattern</div><div>Type</div><div>Category</div><div>Account</div><div />
              </div>
              {filtered.map(p => (
                <div key={p.id} className="grid grid-cols-[2fr_2fr_1fr_1fr_1fr_72px] px-6 py-3 text-sm items-center hover:bg-muted/20 transition-colors">
                  <div className="font-medium text-foreground truncate pr-2">{p.name}</div>
                  <div className="text-muted-foreground font-mono text-xs truncate pr-2">{p.pattern}</div>
                  <div>
                    <span className="text-xs bg-muted text-foreground px-2 py-0.5 rounded-full">
                      {PATTERN_LABELS[p.patternType]}
                    </span>
                  </div>
                  <div className="text-muted-foreground truncate">{p.categoryName ?? '—'}</div>
                  <div className="text-muted-foreground truncate">{p.account ?? '—'}</div>
                  <div className="flex items-center gap-1 justify-end">
                    <button onClick={() => startEdit(p)} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => { if (confirm(`Delete payee "${p.name}"?`)) deleteMut.mutate(p.id) }}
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
