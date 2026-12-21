import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Target, Plus, Pencil, Trash2, CheckCircle2,
  Pause, Play, Archive, TrendingUp, TrendingDown,
} from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import api from '@/lib/api'

interface Goal {
  id: number
  name: string
  targetAmount: number
  currentAmount: number
  targetDate: string | null
  icon: string | null
  color: string | null
  status: 'active' | 'paused' | 'completed' | 'archived'
  trackingType: 'manual' | 'account'
  linkedAccount: string | null
  notes: string | null
}

type GoalStatus = Goal['status'] | 'all'

const STATUS_COLORS: Record<string, string> = {
  active:    'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  paused:    'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  completed: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  archived:  'bg-muted text-muted-foreground',
}

const ICONS = ['🎯', '🏠', '🚗', '✈️', '🎓', '💍', '🛥️', '💰', '🏋️', '🌴']
const COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#06B6D4']

function onTrackStatus(goal: Goal): { label: string; color: string; icon: typeof TrendingUp } | null {
  if (!goal.targetDate || goal.status !== 'active') return null
  const remaining = goal.targetAmount - goal.currentAmount
  if (remaining <= 0) return { label: 'Achieved', color: 'text-emerald-600', icon: CheckCircle2 }
  const msLeft = new Date(goal.targetDate).getTime() - Date.now()
  const monthsLeft = msLeft / (1000 * 60 * 60 * 24 * 30)
  if (monthsLeft <= 0) return { label: 'Overdue', color: 'text-red-500', icon: TrendingDown }
  const pct = goal.currentAmount / goal.targetAmount
  if (pct >= 1) return { label: 'Achieved', color: 'text-emerald-600', icon: CheckCircle2 }
  if (pct >= 0.5) return { label: 'On track', color: 'text-emerald-600', icon: TrendingUp }
  if (pct >= 0.2) return { label: 'Behind', color: 'text-amber-500', icon: TrendingDown }
  return { label: 'Behind', color: 'text-amber-500', icon: TrendingDown }
}

interface GoalForm {
  name: string; targetAmount: string; currentAmount: string
  targetDate: string | null; icon: string | null; color: string | null
  status: Goal['status']; trackingType: Goal['trackingType']; notes: string
}

const BLANK: GoalForm = {
  name: '', targetAmount: '', currentAmount: '0',
  targetDate: null, icon: '🎯', color: '#3B82F6',
  status: 'active', trackingType: 'manual', notes: '',
}

export function GoalsPage() {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<GoalStatus>('active')
  const [editing, setEditing] = useState<Goal | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<GoalForm>(BLANK)

  const { data: goals = [] } = useQuery<Goal[]>({
    queryKey: ['goals'],
    queryFn: () => api.get('/goals').then(r => r.data),
  })

  const invalidate = () => qc.invalidateQueries({ queryKey: ['goals'] })

  const createMutation = useMutation({
    mutationFn: (data: object) => api.post('/goals', data).then(r => r.data),
    onSuccess: () => { invalidate(); setCreating(false); setForm(BLANK); toast.success('Goal created') },
    onError: () => toast.error('Failed to create goal'),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: object }) => api.patch(`/goals/${id}`, data).then(r => r.data),
    onSuccess: () => { invalidate(); setEditing(null); toast.success('Goal updated') },
    onError: () => toast.error('Failed to update goal'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/goals/${id}`).then(r => r.data),
    onSuccess: () => { invalidate(); toast.success('Goal deleted') },
    onError: () => toast.error('Failed to delete goal'),
  })

  function statusAction(goal: Goal, status: Goal['status']) {
    updateMutation.mutate({ id: goal.id, data: { status } })
  }

  const filtered = filter === 'all' ? goals : goals.filter(g => g.status === filter)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const payload = {
      name: form.name,
      targetAmount: parseFloat(form.targetAmount),
      currentAmount: parseFloat(form.currentAmount || '0'),
      targetDate: form.targetDate || null,
      icon: form.icon,
      color: form.color,
      status: form.status || 'active',
      trackingType: form.trackingType || 'manual',
      notes: form.notes || null,
    }
    if (editing) updateMutation.mutate({ id: editing.id, data: payload })
    else createMutation.mutate(payload)
  }

  function startEdit(g: Goal) {
    setEditing(g)
    setForm({
      name: g.name,
      targetAmount: String(g.targetAmount),
      currentAmount: String(g.currentAmount),
      targetDate: g.targetDate,
      icon: g.icon,
      color: g.color,
      status: g.status,
      trackingType: g.trackingType,
      notes: g.notes ?? '',
    })
    setCreating(true)
  }

  return (
    <div className="flex-1 overflow-auto p-4 lg:p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Goals</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Track savings targets and financial milestones</p>
        </div>
        <button
          onClick={() => { setEditing(null); setForm(BLANK); setCreating(true) }}
          className="flex items-center gap-2 px-4 py-2 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 transition-colors"
        >
          <Plus className="w-4 h-4" /> New goal
        </button>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 mb-6 bg-muted rounded-xl p-1 w-fit">
        {(['all', 'active', 'paused', 'completed', 'archived'] as GoalStatus[]).map(s => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-colors ${
              filter === s ? 'bg-white dark:bg-gray-800 text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Goals grid */}
      {filtered.length === 0 ? (
        <div className="text-center py-20 text-muted-foreground">
          <Target className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium">No {filter === 'all' ? '' : filter} goals yet</p>
          <p className="text-sm mt-1">Create a goal to start tracking your progress</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(g => {
            const pct = Math.min(100, (g.currentAmount / g.targetAmount) * 100)
            const track = onTrackStatus(g)
            return (
              <div key={g.id} className="bg-white dark:bg-gray-900 rounded-2xl border border-border shadow-sm p-5 flex flex-col gap-4 group">
                {/* Card header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center text-lg"
                      style={{ background: (g.color ?? '#3B82F6') + '22' }}
                    >
                      {g.icon ?? '🎯'}
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground">{g.name}</h3>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[g.status]}`}>
                        {g.status}
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button onClick={() => startEdit(g)} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => deleteMutation.mutate(g.id)} className="p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Progress */}
                <div>
                  <div className="flex justify-between text-sm mb-1.5">
                    <span className="font-semibold text-foreground">{formatCurrency(g.currentAmount)}</span>
                    <span className="text-muted-foreground">of {formatCurrency(g.targetAmount)}</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        background: pct >= 100 ? '#10B981' : pct >= 60 ? '#3B82F6' : pct >= 30 ? '#F59E0B' : '#94A3B8',
                      }}
                    />
                  </div>
                  <div className="flex justify-between items-center mt-1.5">
                    <span className="text-xs text-muted-foreground">{pct.toFixed(0)}% complete</span>
                    {track && (
                      <span className={`text-xs font-medium flex items-center gap-1 ${track.color}`}>
                        <track.icon className="w-3 h-3" />
                        {track.label}
                      </span>
                    )}
                  </div>
                </div>

                {/* Target date */}
                {g.targetDate && (
                  <p className="text-xs text-muted-foreground">
                    Target: {new Date(g.targetDate).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                )}

                {/* Status actions */}
                {g.status === 'active' && (
                  <div className="flex gap-2 pt-1 border-t border-border">
                    <button onClick={() => statusAction(g, 'paused')} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
                      <Pause className="w-3 h-3" /> Pause
                    </button>
                    <button onClick={() => statusAction(g, 'completed')} className="flex items-center gap-1.5 text-xs text-emerald-600 hover:text-emerald-700 transition-colors">
                      <CheckCircle2 className="w-3 h-3" /> Complete
                    </button>
                    <button onClick={() => statusAction(g, 'archived')} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors ml-auto">
                      <Archive className="w-3 h-3" /> Archive
                    </button>
                  </div>
                )}
                {g.status === 'paused' && (
                  <div className="flex gap-2 pt-1 border-t border-border">
                    <button onClick={() => statusAction(g, 'active')} className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 transition-colors">
                      <Play className="w-3 h-3" /> Resume
                    </button>
                    <button onClick={() => statusAction(g, 'completed')} className="flex items-center gap-1.5 text-xs text-emerald-600 hover:text-emerald-700 transition-colors">
                      <CheckCircle2 className="w-3 h-3" /> Complete
                    </button>
                  </div>
                )}
                {(g.status === 'completed' || g.status === 'archived') && (
                  <div className="pt-1 border-t border-border">
                    <button onClick={() => statusAction(g, 'active')} className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 transition-colors">
                      <Play className="w-3 h-3" /> Reactivate
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Create / Edit modal */}
      {creating && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setCreating(false)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-5 border-b border-border">
              <h2 className="font-semibold text-foreground">{editing ? 'Edit goal' : 'New goal'}</h2>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {/* Icon + Name */}
              <div className="flex gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Icon</label>
                  <select
                    value={form.icon ?? '🎯'}
                    onChange={e => setForm(f => ({ ...f, icon: e.target.value }))}
                    className="h-9 px-2 rounded-lg border border-border bg-background text-sm"
                  >
                    {ICONS.map(i => <option key={i} value={i}>{i}</option>)}
                  </select>
                </div>
                <div className="flex-1">
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Goal name</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                    placeholder="e.g. House deposit"
                    required
                  />
                </div>
              </div>

              {/* Amounts */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Target amount</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={form.targetAmount}
                    onChange={e => setForm(f => ({ ...f, targetAmount: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Current amount</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={form.currentAmount}
                    onChange={e => setForm(f => ({ ...f, currentAmount: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
              </div>

              {/* Target date + colour */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Target date (optional)</label>
                  <input
                    type="date"
                    value={form.targetDate ?? ''}
                    onChange={e => setForm(f => ({ ...f, targetDate: e.target.value || null }))}
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Colour</label>
                  <div className="flex gap-1.5 flex-wrap mt-1">
                    {COLORS.map(c => (
                      <button
                        key={c} type="button"
                        onClick={() => setForm(f => ({ ...f, color: c }))}
                        className="w-6 h-6 rounded-full transition-transform hover:scale-110"
                        style={{ background: c, outline: form.color === c ? `2px solid ${c}` : 'none', outlineOffset: '2px' }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">Notes (optional)</label>
                <textarea
                  value={form.notes ?? ''}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
                  rows={2}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreating(false)} className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground bg-muted hover:bg-muted/80 rounded-xl transition-colors">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm font-medium bg-primary text-white rounded-xl hover:bg-primary/90 transition-colors">
                  {editing ? 'Save changes' : 'Create goal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
