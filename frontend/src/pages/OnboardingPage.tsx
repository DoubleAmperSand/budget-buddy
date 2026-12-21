import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  DollarSign, Plus, Trash2, Check, Landmark, FileUp, ArrowLeft, ArrowRight, Loader2, ExternalLink,
} from 'lucide-react'
import { setupApi, settingsApi, akahuApi } from '@/lib/api'
import { COLOR_PALETTE, cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import type { Account, AccountType, AkahuAccount } from '@/types'

// ─── Step definitions ─────────────────────────────────────────────────────────
const STEPS = ['Household', 'Accounts', 'Bank', 'Budget', 'Done'] as const
type Step = 0 | 1 | 2 | 3 | 4

const TYPE_OPTIONS: { value: AccountType; label: string; hint: string }[] = [
  { value: 'income',      label: 'Income',          hint: 'Where your pay is budgeted' },
  { value: 'transaction', label: 'Bank account',    hint: 'Spending, bills or a credit card' },
  { value: 'savings',     label: 'Savings',         hint: 'Savings, investments, KiwiSaver' },
  { value: 'budget',      label: 'Budget only',     hint: 'Planning only, no bank account' },
]

// Starter budget lines, keyed by the default account ids. Any other account
// starts empty; people add their own lines.
const SUGGESTIONS: Record<string, string[]> = {
  income:      ['Salary / wages', 'Partner salary', 'Other income'],
  bills:       ['Rent or mortgage', 'Power', 'Internet', 'Mobile phones', 'Insurance', 'Rates'],
  everyday:    ['Groceries', 'Fuel', 'Eating out', 'Entertainment', 'Health', 'Kids'],
  credit_card: ['Shopping', 'Subscriptions', 'Travel'],
}
const TYPE_SUGGESTIONS: Partial<Record<AccountType, string[]>> = {
  income: ['Salary / wages', 'Other income'],
}

const COLORS = Object.keys(COLOR_PALETTE)

function slugify(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'account'
}

const card = 'bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm'
const input = 'w-full px-3 py-2 rounded-lg border border-border text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary'
const primaryBtn = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-primary text-white text-sm font-medium rounded-lg hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors'
const ghostBtn = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-border hover:bg-muted transition-colors disabled:opacity-60'

interface Line { key: string; name: string; selected: boolean; monthly: string }

// ─── Page ─────────────────────────────────────────────────────────────────────
export function OnboardingPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>(0)
  const [busy, setBusy] = useState(false)

  // Step 1
  const [household, setHousehold] = useState('')
  // Step 2
  const [accounts, setAccounts] = useState<Account[]>([])
  // Step 3
  const [bankMode, setBankMode] = useState<'akahu' | 'files' | null>(null)
  const [appToken, setAppToken] = useState('')
  const [userToken, setUserToken] = useState('')
  const [akahuAccounts, setAkahuAccounts] = useState<AkahuAccount[] | null>(null)
  const [dailySync, setDailySync] = useState(true)
  // Step 4
  const [lines, setLines] = useState<Record<string, Line[]>>({})
  // Step 5
  const [syncState, setSyncState] = useState<'idle' | 'running' | 'done'>('idle')
  const [syncSummary, setSyncSummary] = useState('')

  useEffect(() => {
    setupApi.onboarding().then(o => setHousehold(o.householdName)).catch(() => {})
    setupApi.accountTemplates().then(setAccounts).catch(() => {})
  }, [])

  const budgetAccounts = useMemo(() => accounts.filter(a => a.accountType !== 'savings'), [accounts])

  // Seed starter lines whenever the account list changes (keeps edits)
  useEffect(() => {
    setLines(prev => {
      const next: Record<string, Line[]> = {}
      for (const a of budgetAccounts) {
        next[a.id] = prev[a.id] ?? (SUGGESTIONS[a.id] ?? TYPE_SUGGESTIONS[a.accountType] ?? []).map((name, i) => ({
          key: `${a.id}-${i}`, name, selected: true, monthly: '',
        }))
      }
      return next
    })
  }, [budgetAccounts])

  // ── Step actions ──
  async function saveAccounts() {
    const cleaned = accounts.map(a => ({ ...a, label: a.label.trim() })).filter(a => a.label)
    if (cleaned.length === 0) { toast.error('Add at least one account'); return false }
    // New rows get an id from their name; existing ids never change
    const used = new Set<string>()
    const withIds = cleaned.map(a => {
      let id = a.id || slugify(a.label)
      const base = id; let n = 2
      while (used.has(id)) id = `${base}_${n++}`
      used.add(id)
      return { ...a, id }
    })
    const saved = await setupApi.saveAccounts(withIds)
    setAccounts(saved)
    qc.invalidateQueries({ queryKey: ['accounts'] })
    return true
  }

  async function connectAkahu() {
    setBusy(true)
    try {
      const r = await settingsApi.saveAkahu(appToken, userToken)
      if (!r.success) { toast.error(r.error || 'Akahu rejected those tokens'); return }
      const list = await akahuApi.accounts()
      setAkahuAccounts(list.accounts)
      toast.success(`Connected — found ${list.accounts.length} account${list.accounts.length === 1 ? '' : 's'}`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function mapAkahu(id: string, budgetAccount: string | null) {
    setAkahuAccounts(list => list?.map(a => a.id === id ? { ...a, budgetAccount } : a) ?? null)
    try { await akahuApi.mapAccount(id, budgetAccount) } catch (err) { toast.error((err as Error).message) }
  }

  async function saveBudget() {
    const year = new Date().getFullYear()
    const categories = Object.entries(lines).flatMap(([account, ls]) =>
      ls.filter(l => l.selected && l.name.trim()).map(l => {
        const n = parseFloat(l.monthly.replace(/[$,\s]/g, ''))
        return { account, name: l.name.trim(), monthly: Number.isFinite(n) && n >= 0 ? n : null }
      }))
    if (categories.length) await setupApi.createCategories(year, categories)
    await setupApi.complete(household)
    // Refresh everything except the onboarding flag — flipping that now would
    // swap the wizard for the app before the "You're set up" step shows.
    qc.invalidateQueries({ predicate: q => q.queryKey[0] !== 'onboarding' })
  }

  async function next() {
    setBusy(true)
    try {
      if (step === 1 && !(await saveAccounts())) return
      if (step === 2 && bankMode === 'akahu' && akahuAccounts) {
        await settingsApi.saveSyncSchedule(dailySync, 6)
      }
      if (step === 3) await saveBudget()
      setStep(s => Math.min(4, s + 1) as Step)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function runFirstSync() {
    setSyncState('running')
    try {
      const r = await akahuApi.sync()
      setSyncSummary(`Imported ${r.imported} transaction${r.imported === 1 ? '' : 's'}.`)
    } catch (err) {
      setSyncSummary(`The import didn't finish: ${(err as Error).message}. You can run it again from Settings → Import.`)
    } finally {
      setSyncState('done')
      qc.invalidateQueries({ predicate: q => q.queryKey[0] !== 'onboarding' })
    }
  }

  function finish() {
    qc.invalidateQueries({ queryKey: ['onboarding'] })
    navigate('/', { replace: true })
  }

  const syncTargets = accounts.filter(a => a.accountType === 'transaction' || a.accountType === 'savings')
  const mappedCount = akahuAccounts?.filter(a => a.budgetAccount).length ?? 0

  // ── Render ──
  return (
    <div className="min-h-screen bg-muted flex justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-2xl space-y-6">
        <header className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center shadow-sm">
            <DollarSign className="w-5 h-5 text-white" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-none">Set up your budget</p>
            <p className="text-xs text-muted-foreground mt-1">Takes about five minutes. You can change everything later in Settings.</p>
          </div>
        </header>

        {/* Progress */}
        <ol className="flex items-center gap-2" aria-label="Setup progress">
          {STEPS.map((label, i) => (
            <li key={label} className="flex-1 min-w-0">
              <div className={cn('h-1.5 rounded-full', i <= step ? 'bg-primary' : 'bg-border')} />
              <p className={cn('mt-1.5 text-[11px] font-medium uppercase tracking-wide truncate',
                i === step ? 'text-foreground' : 'text-muted-foreground')}
                aria-current={i === step ? 'step' : undefined}>
                {label}
              </p>
            </li>
          ))}
        </ol>

        <section className={cn(card, 'p-5 sm:p-8 space-y-6')}>
          {step === 0 && (
            <>
              <div className="space-y-2">
                <h1 className="text-xl font-semibold text-foreground text-balance">
                  Welcome{user?.name ? `, ${user.name}` : ''}
                </h1>
                <p className="text-sm text-muted-foreground max-w-prose">
                  This app keeps your household budget, matches bank transactions to it and shows where
                  the money goes. Everything stays in this install's own database. None of it is stored
                  anywhere else.
                </p>
              </div>
              <div>
                <label htmlFor="household" className="block text-sm font-medium text-foreground mb-1.5">
                  What should we call your household? <span className="text-muted-foreground font-normal">(optional)</span>
                </label>
                <input id="household" value={household} onChange={e => setHousehold(e.target.value)}
                  className={input} placeholder="e.g. The Parker household" maxLength={60} autoFocus />
                <p className="text-xs text-muted-foreground mt-1.5">Shown in the sidebar.</p>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div className="space-y-2">
                <h1 className="text-xl font-semibold text-foreground">Your accounts</h1>
                <p className="text-sm text-muted-foreground max-w-prose">
                  Each bank account gets its own budget tab. Rename these to match your bank, remove
                  the ones you don't have and add any that are missing.
                </p>
              </div>
              <ul className="space-y-2">
                {accounts.map((a, i) => (
                  <li key={a.id || `new-${i}`} className="grid grid-cols-[auto_1fr_auto] sm:flex items-center gap-2 p-2 rounded-xl border border-border">
                    <button type="button" aria-label={`Change colour for ${a.label || 'account'}`}
                      onClick={() => setAccounts(list => list.map((x, j) => j === i
                        ? { ...x, color: COLORS[(COLORS.indexOf(x.color) + 1) % COLORS.length] } : x))}
                      className="w-6 h-6 rounded-full flex-shrink-0 ring-2 ring-offset-2 ring-transparent hover:ring-border"
                      style={{ backgroundColor: COLOR_PALETTE[a.color]?.hex ?? '#3b82f6' }} />
                    <input value={a.label} aria-label="Account name"
                      onChange={e => setAccounts(list => list.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                      className={cn(input, 'sm:flex-1 min-w-0')} placeholder="Account name" maxLength={60} />
                    <select value={a.accountType} aria-label="Account type"
                      onChange={e => setAccounts(list => list.map((x, j) => j === i ? { ...x, accountType: e.target.value as AccountType } : x))}
                      className={cn(input, 'col-span-3 order-last sm:order-none sm:w-44')}>
                      {TYPE_OPTIONS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                    <button type="button" aria-label={`Remove ${a.label || 'account'}`}
                      onClick={() => setAccounts(list => list.filter((_, j) => j !== i))}
                      className="p-2 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-50">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className={ghostBtn}
                onClick={() => setAccounts(list => [...list, {
                  id: '', label: '', accountType: 'transaction',
                  color: COLORS.find(c => !list.some(a => a.color === c)) ?? COLORS[list.length % COLORS.length],
                }])}>
                <Plus className="w-4 h-4" /> Add an account
              </button>
              <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                {TYPE_OPTIONS.map(t => (
                  <div key={t.value}><dt className="inline font-medium text-foreground">{t.label}: </dt><dd className="inline text-muted-foreground">{t.hint}</dd></div>
                ))}
              </dl>
            </>
          )}

          {step === 2 && (
            <>
              <div className="space-y-2">
                <h1 className="text-xl font-semibold text-foreground">Bring in your transactions</h1>
                <p className="text-sm text-muted-foreground max-w-prose">
                  Connect your NZ bank through Akahu for automatic daily imports, or upload statement
                  files (CSV, OFX, QIF, Excel) yourself.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                {([
                  { mode: 'akahu' as const, icon: Landmark, title: 'Connect with Akahu', body: 'NZ open banking. Free for personal use.' },
                  { mode: 'files' as const, icon: FileUp, title: 'Upload statements', body: 'Download files from online banking and import them.' },
                ]).map(({ mode, icon: Icon, title, body }) => (
                  <button key={mode} type="button" onClick={() => setBankMode(mode)} aria-pressed={bankMode === mode}
                    className={cn('text-left p-4 rounded-xl border transition-colors',
                      bankMode === mode ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:bg-muted')}>
                    <Icon className="w-5 h-5 text-primary mb-2" />
                    <p className="text-sm font-semibold text-foreground">{title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{body}</p>
                  </button>
                ))}
              </div>

              {bankMode === 'akahu' && !akahuAccounts && (
                <div className="space-y-4 rounded-xl bg-muted/50 p-4">
                  <ol className="text-sm text-muted-foreground list-decimal pl-5 space-y-1">
                    <li>Sign in at <a href="https://my.akahu.nz/developers" target="_blank" rel="noreferrer" className="text-primary underline inline-flex items-center gap-0.5">my.akahu.nz/developers<ExternalLink className="w-3 h-3" /></a> and create a personal app.</li>
                    <li>Connect your banks to it.</li>
                    <li>Paste the two tokens it shows you here.</li>
                  </ol>
                  <div className="grid gap-3">
                    <div>
                      <label htmlFor="app-token" className="block text-xs font-medium text-foreground mb-1">App token</label>
                      <input id="app-token" value={appToken} onChange={e => setAppToken(e.target.value)}
                        className={cn(input, 'font-mono')} placeholder="app_token_…" autoComplete="off" />
                    </div>
                    <div>
                      <label htmlFor="user-token" className="block text-xs font-medium text-foreground mb-1">User token</label>
                      <input id="user-token" type="password" value={userToken} onChange={e => setUserToken(e.target.value)}
                        className={cn(input, 'font-mono')} placeholder="user_token_…" autoComplete="off" />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">The tokens are kept in this install's database and only sent to Akahu.</p>
                  <button type="button" className={primaryBtn} disabled={busy || !appToken.trim() || !userToken.trim()} onClick={connectAkahu}>
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Landmark className="w-4 h-4" />}
                    Connect
                  </button>
                </div>
              )}

              {bankMode === 'akahu' && akahuAccounts && (
                <div className="space-y-3">
                  <p className="text-sm text-foreground font-medium">Which budget account does each bank account feed?</p>
                  <ul className="divide-y divide-border rounded-xl border border-border">
                    {akahuAccounts.map(a => (
                      <li key={a.id} className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-3 py-2.5">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{a.name}</p>
                          <p className="text-xs text-muted-foreground truncate">{a.bankName}{a.formattedAccount ? ` · ${a.formattedAccount}` : ''}</p>
                        </div>
                        <select value={a.budgetAccount ?? ''} aria-label={`Budget account for ${a.name}`}
                          onChange={e => mapAkahu(a.id, e.target.value || null)} className={cn(input, 'sm:w-48')}>
                          <option value="">Don't sync</option>
                          {syncTargets.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                        </select>
                      </li>
                    ))}
                  </ul>
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input type="checkbox" checked={dailySync} onChange={e => setDailySync(e.target.checked)} className="rounded border-border" />
                    Import new transactions every morning
                  </label>
                </div>
              )}

              {bankMode === 'files' && (
                <p className="text-sm text-muted-foreground rounded-xl bg-muted/50 p-4">
                  After setup, go to <strong className="text-foreground">Settings → Import</strong>, choose the
                  account and drop in the file from your online banking. Duplicates are skipped, so
                  overlapping statements are fine.
                </p>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <div className="space-y-2">
                <h1 className="text-xl font-semibold text-foreground">Start your budget</h1>
                <p className="text-sm text-muted-foreground max-w-prose">
                  Tick the lines that apply and add a rough monthly amount if you know it. Leave an
                  amount blank to fill it in later on the Budget page.
                </p>
              </div>
              <div className="space-y-6">
                {budgetAccounts.map(a => (
                  <fieldset key={a.id} className="space-y-2">
                    <legend className="flex items-center gap-2 text-sm font-semibold text-foreground mb-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLOR_PALETTE[a.color]?.hex }} />
                      {a.label}
                    </legend>
                    {(lines[a.id] ?? []).map((l, i) => (
                      <div key={l.key} className="flex items-center gap-2">
                        <input type="checkbox" checked={l.selected} aria-label={`Include ${l.name || 'line'}`}
                          onChange={e => setLines(m => ({ ...m, [a.id]: m[a.id].map((x, j) => j === i ? { ...x, selected: e.target.checked } : x) }))}
                          className="rounded border-border" />
                        <input value={l.name} aria-label="Budget line name"
                          onChange={e => setLines(m => ({ ...m, [a.id]: m[a.id].map((x, j) => j === i ? { ...x, name: e.target.value } : x) }))}
                          className={cn(input, 'flex-1', !l.selected && 'opacity-50')} placeholder="Name" maxLength={80} />
                        <div className="relative w-32 flex-shrink-0">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                          <input value={l.monthly} inputMode="decimal" aria-label={`Monthly amount for ${l.name || 'line'}`}
                            onChange={e => setLines(m => ({ ...m, [a.id]: m[a.id].map((x, j) => j === i ? { ...x, monthly: e.target.value } : x) }))}
                            className={cn(input, 'pl-6 tabular-nums text-right', !l.selected && 'opacity-50')} placeholder="/ month" />
                        </div>
                      </div>
                    ))}
                    <button type="button" className="text-sm text-primary font-medium inline-flex items-center gap-1 hover:underline"
                      onClick={() => setLines(m => ({ ...m, [a.id]: [...(m[a.id] ?? []), { key: `${a.id}-${Date.now()}`, name: '', selected: true, monthly: '' }] }))}>
                      <Plus className="w-3.5 h-3.5" /> Add a line
                    </button>
                  </fieldset>
                ))}
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <div className="space-y-2">
                <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center">
                  <Check className="w-5 h-5 text-emerald-700" />
                </div>
                <h1 className="text-xl font-semibold text-foreground">You're set up</h1>
                <p className="text-sm text-muted-foreground max-w-prose">
                  Next: bring in transactions, then use <strong className="text-foreground">Reconcile</strong> to
                  match them to your budget lines. Rules you create there are applied automatically next time.
                </p>
              </div>
              {akahuAccounts && mappedCount > 0 && (
                <div className="rounded-xl bg-muted/50 p-4 space-y-3">
                  <p className="text-sm text-foreground">
                    Import the last year of transactions from {mappedCount} bank account{mappedCount === 1 ? '' : 's'} now?
                    This can take a minute while your banks refresh.
                  </p>
                  {syncState === 'idle' && (
                    <button type="button" className={primaryBtn} onClick={runFirstSync}>
                      <Landmark className="w-4 h-4" /> Import transactions
                    </button>
                  )}
                  {syncState === 'running' && (
                    <p className="text-sm text-muted-foreground inline-flex items-center gap-2" role="status">
                      <Loader2 className="w-4 h-4 animate-spin" /> Refreshing from your bank…
                    </p>
                  )}
                  {syncState === 'done' && <p className="text-sm text-foreground" role="status">{syncSummary}</p>}
                </div>
              )}
            </>
          )}

          {/* Navigation */}
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-border">
            {step > 0 && step < 4 ? (
              <button type="button" className={ghostBtn} disabled={busy} onClick={() => setStep(s => (s - 1) as Step)}>
                <ArrowLeft className="w-4 h-4" /> Back
              </button>
            ) : <span />}
            {step < 4 ? (
              <button type="button" className={primaryBtn} disabled={busy || (step === 2 && bankMode === null)} onClick={next}>
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {step === 3 ? 'Finish setup' : step === 2 && bankMode === 'akahu' && !akahuAccounts ? 'Skip for now' : 'Continue'}
                {!busy && <ArrowRight className="w-4 h-4" />}
              </button>
            ) : (
              <button type="button" className={primaryBtn} disabled={syncState === 'running'} onClick={finish}>
                Go to my dashboard <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
