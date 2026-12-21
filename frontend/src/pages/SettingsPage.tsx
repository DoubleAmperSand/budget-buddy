import { useState, useRef, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { NavLink, Routes, Route } from 'react-router-dom'
import { rulesApi, settingsApi, authApi, accountsApi, passkeysApi, setupApi, membersApi } from '@/lib/api'
import {
  Plus, Trash2, Zap, HelpCircle, X, Building2, CheckCircle2, AlertCircle,
  RefreshCw, Eye, EyeOff, Wifi, WifiOff, Clock, Calendar, Pencil, Save,
  RotateCcw, KeyRound, ShieldCheck, SlidersHorizontal, Landmark, Upload, Fingerprint,
} from 'lucide-react'
import { startRegistration } from '@simplewebauthn/browser'
import { UploadPage } from './UploadPage'
import { toast } from 'sonner'
import { formatDistanceToNow } from 'date-fns'
import { COLOR_PALETTE, DEFAULT_ACCOUNTS, buildAccountLabels, buildAccountBadge } from '@/lib/utils'
import { useAccounts } from '@/hooks/useAccounts'
import type { CategoryRule, AkahuSettings, SyncSchedule, Account } from '@/types'

const BLANK_RULE = {
  pattern: '',
  patternType: 'contains',
  amountMin: '',
  amountMax: '',
  categoryName: '',
  account: '',
}

// ─── Sub-navigation ───────────────────────────────────────────────────────────
function SettingsNav() {
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 ${
      isActive
        ? 'bg-white dark:bg-gray-800 text-foreground shadow-sm border border-border'
        : 'text-muted-foreground hover:text-foreground hover:bg-white/60'
    }`

  return (
    <div className="flex gap-1 p-1 bg-muted/60 rounded-xl w-fit max-w-full overflow-x-auto border border-border/50">
      <NavLink to="/settings" end className={linkCls}>
        <SlidersHorizontal className="w-3.5 h-3.5" />
        General
      </NavLink>
      <NavLink to="/settings/security" className={linkCls}>
        <ShieldCheck className="w-3.5 h-3.5" />
        Security
      </NavLink>
      <NavLink to="/settings/rules" className={linkCls}>
        <Zap className="w-3.5 h-3.5" />
        Rules
      </NavLink>
      <NavLink to="/settings/accounts" className={linkCls}>
        <Landmark className="w-3.5 h-3.5" />
        Accounts
      </NavLink>
      <NavLink to="/settings/import" className={linkCls}>
        <Upload className="w-3.5 h-3.5" />
        Import
      </NavLink>
    </div>
  )
}

// ─── AMI Help Popover ─────────────────────────────────────────────────────────
function AmiHelpPopover() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
        title="How to handle same-payee policies like AMI"
      >
        <HelpCircle className="w-3.5 h-3.5" />
        Same-payee policies?
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 z-50 w-[420px] bg-white border border-border rounded-2xl shadow-xl">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <p className="text-sm font-semibold text-foreground">Handling one payee with several bills (e.g. an insurer)</p>
            <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="px-5 py-4 space-y-3">
            <p className="text-xs text-muted-foreground">
              When one payee covers several bills (like an insurer charging separately for
              contents, house and car cover), use <strong>amount ranges</strong> to tell them apart.
              Create one rule per policy — rules with amount ranges are automatically prioritised
              over text-only rules.
            </p>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-muted/50 border-b border-border">
                    <th className="text-left px-3 py-2 font-semibold text-muted-foreground">Pattern</th>
                    <th className="text-left px-3 py-2 font-semibold text-muted-foreground">Amount range</th>
                    <th className="text-left px-3 py-2 font-semibold text-muted-foreground">→ Category</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {[
                    { pattern: 'insurer', min: '$40', max: '$60', cat: 'Contents insurance · Bills' },
                    { pattern: 'insurer', min: '$150', max: '$180', cat: 'House insurance · Bills' },
                    { pattern: 'insurer', min: '$80', max: '$100', cat: 'Car insurance · Everyday' },
                  ].map((row, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2"><code className="bg-muted px-1.5 py-0.5 rounded font-mono">{row.pattern}</code></td>
                      <td className="px-3 py-2 text-muted-foreground">{row.min} – {row.max}</td>
                      <td className="px-3 py-2 font-medium">{row.cat}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              💡 Use the <strong>⚡ button</strong> on any transaction in the Reconcile screen to
              create a rule pre-filled from that transaction's description and amount.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Change Password Card ─────────────────────────────────────────────────────
function ChangePasswordCard() {
  const [current, setCurrent]         = useState('')
  const [next,    setNext]            = useState('')
  const [confirm, setConfirm]         = useState('')
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNext,    setShowNext]    = useState(false)

  const changeMutation = useMutation({
    mutationFn: () => authApi.changePassword(current, next),
    onSuccess: () => {
      toast.success('Password changed — all other sessions have been signed out')
      setCurrent(''); setNext(''); setConfirm('')
    },
    onError: (err: Error) => toast.error(err.message),
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (next.length < 8) { toast.error('New password must be at least 8 characters'); return }
    if (next !== confirm) { toast.error('Passwords do not match'); return }
    changeMutation.mutate()
  }

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm">
      <div className="px-6 py-5 border-b border-border flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center">
          <KeyRound className="w-5 h-5 text-amber-600" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">Change Password</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Update your login password — all other active sessions will be signed out
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Current password</label>
          <div className="relative">
            <input
              type={showCurrent ? 'text' : 'password'}
              value={current}
              onChange={e => setCurrent(e.target.value)}
              required
              className="w-full px-3 py-2 pr-10 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
            <button type="button" onClick={() => setShowCurrent(v => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" tabIndex={-1}>
              {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">New password</label>
          <div className="relative">
            <input
              type={showNext ? 'text' : 'password'}
              value={next}
              onChange={e => setNext(e.target.value)}
              required
              minLength={8}
              placeholder="Minimum 8 characters"
              className="w-full px-3 py-2 pr-10 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
            <button type="button" onClick={() => setShowNext(v => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" tabIndex={-1}>
              {showNext ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Confirm new password</label>
          <input
            type="password"
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            required
            className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
              confirm && confirm !== next
                ? 'border-red-400 focus:ring-red-200'
                : 'border-border focus:ring-primary/20 focus:border-primary'
            }`}
          />
          {confirm && confirm !== next && (
            <p className="text-xs text-red-500 mt-1">Passwords do not match</p>
          )}
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={changeMutation.isPending || !current || !next || !confirm}
            className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {changeMutation.isPending
              ? <><RefreshCw className="w-4 h-4 animate-spin" /> Updating…</>
              : <><KeyRound className="w-4 h-4" /> Update Password</>
            }
          </button>
        </div>
      </form>
    </div>
  )
}

// ─── Daily Sync Card ──────────────────────────────────────────────────────────
function DailySyncCard() {
  const qc = useQueryClient()

  const { data } = useQuery<SyncSchedule>({
    queryKey: ['sync-schedule'],
    queryFn:  settingsApi.getSyncSchedule,
  })

  const [enabled, setEnabled] = useState<boolean>(false)
  const [hour,    setHour]    = useState<number>(6)

  useEffect(() => {
    if (data) { setEnabled(data.enabled); setHour(data.hour) }
  }, [data])

  const saveMutation = useMutation({
    mutationFn: () => settingsApi.saveSyncSchedule(enabled, hour),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sync-schedule'] })
      toast.success(enabled ? `Daily sync enabled at ${hour}:00 NZT` : 'Daily sync disabled')
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const HOURS = Array.from({ length: 24 }, (_, i) => i)

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm">
      <div className="px-6 py-5 border-b border-border flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-violet-50 flex items-center justify-center">
          <Calendar className="w-5 h-5 text-violet-600" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">Daily Automatic Sync</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Automatically pull new transactions from Akahu each day
          </p>
        </div>
      </div>

      <div className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Enable daily sync</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Runs once per day at the chosen time (New Zealand time)
            </p>
          </div>
          <button
            onClick={() => setEnabled(e => !e)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              enabled ? 'bg-primary' : 'bg-muted'
            }`}
          >
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              enabled ? 'translate-x-6' : 'translate-x-1'
            }`} />
          </button>
        </div>

        <div className="flex items-center gap-3">
          <Clock className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          <label className="text-sm text-muted-foreground">Sync at</label>
          <select
            value={hour}
            onChange={e => setHour(parseInt(e.target.value))}
            disabled={!enabled}
            className="text-sm border border-border rounded-lg px-3 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-50"
          >
            {HOURS.map(h => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00 {h < 12 ? 'AM' : 'PM'} NZT
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">(New Zealand time)</span>
        </div>

        {data?.lastRun && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            Last sync: {formatDistanceToNow(new Date(data.lastRun), { addSuffix: true })}
          </div>
        )}
        {data?.lastError && (
          <div className="flex items-start gap-2 text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            Last sync error: {data.lastError}
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {saveMutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            {saveMutation.isPending ? 'Saving…' : 'Save Schedule'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Akahu Connection Card ────────────────────────────────────────────────────
function AkahuConnectionCard() {
  const qc = useQueryClient()
  const [appToken,  setAppToken]  = useState('')
  const [userToken, setUserToken] = useState('')
  const [showApp,   setShowApp]   = useState(false)
  const [showUser,  setShowUser]  = useState(false)

  const { data: settings, isLoading, refetch } = useQuery<AkahuSettings>({
    queryKey: ['akahu-settings'],
    queryFn:  settingsApi.getAkahu,
    refetchInterval: 60_000,
  })

  useEffect(() => {
    if (settings?.status === 'disconnected') {
      testMutation.mutate()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.status])

  const saveMutation = useMutation({
    mutationFn: () => settingsApi.saveAkahu(appToken, userToken),
    onSuccess: (result) => {
      if (result.success) {
        toast.success(`Connected — ${result.accountCount} account${result.accountCount !== 1 ? 's' : ''} found`)
        setAppToken(''); setUserToken('')
      } else {
        toast.error(result.error ?? 'Connection test failed')
      }
      qc.invalidateQueries({ queryKey: ['akahu-settings'] })
      qc.invalidateQueries({ queryKey: ['akahu-accounts'] })
      refetch()
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const testMutation = useMutation({
    mutationFn: settingsApi.testAkahu,
    onSuccess: (result) => {
      if (result.success) {
        toast.success(`Reconnected — ${result.accountCount} account${result.accountCount !== 1 ? 's' : ''} found`)
      } else {
        toast.error(result.error ?? 'Connection test failed')
      }
      qc.invalidateQueries({ queryKey: ['akahu-settings'] })
      qc.invalidateQueries({ queryKey: ['akahu-accounts'] })
      refetch()
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const handleSave = () => {
    if (!appToken.trim() && !settings?.appTokenConfigured) { toast.error('Enter your App Token'); return }
    if (!userToken.trim() && !settings?.userTokenConfigured) { toast.error('Enter your User Token'); return }
    saveMutation.mutate()
  }

  const status = settings?.status ?? 'unconfigured'
  const isBusy = saveMutation.isPending || testMutation.isPending

  const statusBadge = {
    connected:    { label: 'Connected',    icon: Wifi,    cls: 'bg-emerald-100 text-emerald-700' },
    disconnected: { label: 'Disconnected', icon: WifiOff, cls: 'bg-red-100 text-red-700' },
    unconfigured: { label: 'Not set up',   icon: WifiOff, cls: 'bg-muted text-muted-foreground' },
  }[status]

  return (
    <div className="bg-white rounded-2xl border border-border shadow-sm">
      <div className="px-6 py-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center">
            <Building2 className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Akahu Bank Connection</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Credentials for automated bank transaction sync</p>
          </div>
        </div>
        {!isLoading && (
          <div className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full ${statusBadge.cls}`}>
            <statusBadge.icon className="w-3.5 h-3.5" />
            {statusBadge.label}
          </div>
        )}
      </div>

      <div className="p-6 space-y-5">
        {(settings?.appTokenConfigured || settings?.userTokenConfigured) && (
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'App Token',  masked: settings?.appTokenMasked,  set: settings?.appTokenConfigured },
              { label: 'User Token', masked: settings?.userTokenMasked, set: settings?.userTokenConfigured },
            ].map(t => (
              <div key={t.label} className="bg-muted/40 rounded-xl px-4 py-3 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">{t.label}</p>
                  <p className="text-sm font-mono text-foreground mt-0.5">
                    {t.set ? t.masked : <span className="text-muted-foreground italic">not set</span>}
                  </p>
                </div>
                {t.set
                  ? <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                  : <AlertCircle  className="w-4 h-4 text-amber-500  flex-shrink-0" />
                }
              </div>
            ))}
          </div>
        )}

        {status === 'connected' && settings?.lastConnected && (
          <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>
              Connected to Akahu
              {settings.accountCount != null && ` · ${settings.accountCount} bank account${settings.accountCount !== 1 ? 's' : ''}`}
              {' · verified '}
              {formatDistanceToNow(new Date(settings.lastConnected), { addSuffix: true })}
            </span>
          </div>
        )}

        {status === 'disconnected' && (
          <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Connection lost</p>
              {settings?.lastError && <p className="text-xs mt-0.5 text-red-600">{settings.lastError}</p>}
              {testMutation.isPending && (
                <p className="text-xs mt-1 text-red-500 flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" /> Attempting to reconnect…
                </p>
              )}
            </div>
          </div>
        )}

        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground">
            {settings?.appTokenConfigured
              ? 'Enter new values to update your credentials, or leave blank to keep existing ones.'
              : <>Enter your Akahu credentials from <a href="https://my.akahu.nz/developers" target="_blank" rel="noopener noreferrer" className="text-primary underline">my.akahu.nz/developers</a></>
            }
          </p>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              App Token <span className="text-muted-foreground/60">(starts with app_token_…)</span>
            </label>
            <div className="relative">
              <input
                type={showApp ? 'text' : 'password'}
                value={appToken}
                onChange={e => setAppToken(e.target.value)}
                placeholder={settings?.appTokenConfigured ? '(leave blank to keep existing)' : 'app_token_xxxxxxxxxxxxxxxx'}
                className="w-full px-3 py-2 pr-10 text-sm font-mono border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
              <button type="button" onClick={() => setShowApp(v => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                {showApp ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              User Token <span className="text-muted-foreground/60">(starts with user_token_…)</span>
            </label>
            <div className="relative">
              <input
                type={showUser ? 'text' : 'password'}
                value={userToken}
                onChange={e => setUserToken(e.target.value)}
                placeholder={settings?.userTokenConfigured ? '(leave blank to keep existing)' : 'user_token_xxxxxxxxxxxxxxxx'}
                className="w-full px-3 py-2 pr-10 text-sm font-mono border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
              <button type="button" onClick={() => setShowUser(v => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                {showUser ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          {(settings?.appTokenConfigured && settings?.userTokenConfigured) && (
            <button
              onClick={() => testMutation.mutate()}
              disabled={isBusy}
              className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground border border-border px-4 py-2 rounded-xl hover:bg-muted transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${testMutation.isPending ? 'animate-spin' : ''}`} />
              {testMutation.isPending ? 'Testing…' : 'Test Connection'}
            </button>
          )}
          <div className="ml-auto">
            <button
              onClick={handleSave}
              disabled={isBusy || (!appToken.trim() && !userToken.trim() && !settings?.appTokenConfigured)}
              className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {saveMutation.isPending
                ? <><RefreshCw className="w-4 h-4 animate-spin" /> Saving & Testing…</>
                : <><CheckCircle2 className="w-4 h-4" /> Save & Connect</>
              }
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Shared account select using live accounts list ───────────────────────────
function AccountSelect({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const { data: accounts = DEFAULT_ACCOUNTS } = useAccounts()
  const txAccounts = accounts.filter(a => a.accountType === 'transaction')
  return (
    <select value={value} onChange={e => onChange(e.target.value)}
      className={className ?? 'px-3 py-1.5 text-sm border border-border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-primary/20'}>
      {txAccounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
    </select>
  )
}

// ─── Inline Rule Editor ───────────────────────────────────────────────────────
interface EditState {
  pattern: string
  patternType: string
  amountMin: string
  amountMax: string
  categoryName: string
  account: string
}

function ruleToEditState(rule: CategoryRule): EditState {
  return {
    pattern: rule.pattern,
    patternType: rule.patternType,
    amountMin: rule.amountMin != null ? String(rule.amountMin) : '',
    amountMax: rule.amountMax != null ? String(rule.amountMax) : '',
    categoryName: rule.categoryName,
    account: rule.account,
  }
}

function RuleRow({ rule, onDelete }: { rule: CategoryRule; onDelete: (id: number) => void }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<EditState>(ruleToEditState(rule))
  const { data: accounts = DEFAULT_ACCOUNTS } = useAccounts()
  const accountLabels = useMemo(() => buildAccountLabels(accounts), [accounts])
  const accountBadge = useMemo(() => buildAccountBadge(accounts), [accounts])

  const hasAmountConstraint = rule.amountMin != null || rule.amountMax != null
  const amountRangeLabel = () => {
    if (rule.amountMin != null && rule.amountMax != null)
      return `$${rule.amountMin.toFixed(0)} – $${rule.amountMax.toFixed(0)}`
    if (rule.amountMin != null) return `≥ $${rule.amountMin.toFixed(0)}`
    if (rule.amountMax != null) return `≤ $${rule.amountMax.toFixed(0)}`
    return null
  }

  const draftHasAmount = draft.amountMin !== '' || draft.amountMax !== ''

  const updateRule = useMutation({
    mutationFn: (data: Parameters<typeof rulesApi.update>[1]) => rulesApi.update(rule.id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['rules'] }); setEditing(false); toast.success('Rule updated') },
    onError: () => toast.error('Failed to update rule'),
  })

  const handleSave = () => {
    if (!draft.pattern.trim()) { toast.error('Pattern is required'); return }
    if (!draft.categoryName.trim()) { toast.error('Category name is required'); return }
    const amountMin = draft.amountMin !== '' ? parseFloat(draft.amountMin) : null
    const amountMax = draft.amountMax !== '' ? parseFloat(draft.amountMax) : null
    if (amountMin !== null && isNaN(amountMin)) { toast.error('Invalid min amount'); return }
    if (amountMax !== null && isNaN(amountMax)) { toast.error('Invalid max amount'); return }
    if (amountMin !== null && amountMax !== null && amountMin > amountMax) { toast.error('Min must be ≤ max'); return }
    updateRule.mutate({
      pattern: draft.pattern.trim(), patternType: draft.patternType,
      amountMin, amountMax,
      categoryName: draft.categoryName.trim(), account: draft.account,
      priority: (amountMin != null || amountMax != null) ? 10 : 0,
    })
  }

  const handleCancel = () => { setDraft(ruleToEditState(rule)); setEditing(false) }

  if (editing) {
    return (
      <div className="px-6 py-4 bg-primary/5 border-l-2 border-primary space-y-3">
        <div className="flex items-end gap-3 flex-wrap">
          <div className="flex-1 min-w-[160px]">
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Pattern</label>
            <input autoFocus value={draft.pattern}
              onChange={e => setDraft(d => ({ ...d, pattern: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') handleCancel() }}
              className="w-full px-3 py-1.5 text-sm border border-primary/40 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 font-mono"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Type</label>
            <select value={draft.patternType} onChange={e => setDraft(d => ({ ...d, patternType: e.target.value }))}
              className="px-3 py-1.5 text-sm border border-border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-primary/20">
              <option value="contains">Contains</option>
              <option value="startsWith">Starts with</option>
              <option value="regex">Regex</option>
            </select>
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Category</label>
            <input value={draft.categoryName}
              onChange={e => setDraft(d => ({ ...d, categoryName: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') handleCancel() }}
              className="w-full px-3 py-1.5 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Account</label>
            <AccountSelect value={draft.account} onChange={v => setDraft(d => ({ ...d, account: v }))} />
          </div>
        </div>

        <div className="flex items-end gap-3 flex-wrap">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Min amount ($)</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">$</span>
              <input type="number" min="0" step="0.01" value={draft.amountMin}
                onChange={e => setDraft(d => ({ ...d, amountMin: e.target.value }))} placeholder="any"
                className="w-28 pl-6 pr-3 py-1.5 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>
          <span className="text-sm text-muted-foreground pb-1.5">to</span>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Max amount ($)</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">$</span>
              <input type="number" min="0" step="0.01" value={draft.amountMax}
                onChange={e => setDraft(d => ({ ...d, amountMax: e.target.value }))} placeholder="any"
                className="w-28 pl-6 pr-3 py-1.5 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>
          {draftHasAmount && (
            <span className="text-xs text-amber-700 bg-amber-100 px-2 py-1 rounded-full pb-1.5 self-end mb-1">
              ⚡ amount-constrained (runs first)
            </span>
          )}
          <div className="flex-1" />
          <div className="flex items-center gap-2 self-end">
            <button onClick={handleCancel}
              className="px-4 py-1.5 text-sm border border-border rounded-lg hover:bg-muted transition-colors">
              Cancel
            </button>
            <button onClick={handleSave} disabled={updateRule.isPending}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-primary text-white text-sm font-medium rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-colors">
              {updateRule.isPending
                ? <><RefreshCw className="w-3.5 h-3.5 animate-spin" /> Saving…</>
                : <><Save className="w-3.5 h-3.5" /> Save</>
              }
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="px-6 py-3.5 flex items-center gap-3 hover:bg-muted/20 group transition-colors">
      <div className="flex-shrink-0 w-2 h-2 rounded-full mt-px"
        style={{ backgroundColor: hasAmountConstraint ? '#fbbf24' : '#e2e8f0' }}
        title={hasAmountConstraint ? 'Amount-constrained (higher priority)' : 'Text-only rule'}
      />
      <code className="text-xs bg-muted px-2.5 py-1 rounded-md font-mono text-foreground flex-shrink-0">
        {rule.pattern}
      </code>
      <span className="text-xs text-muted-foreground flex-shrink-0">{rule.patternType}</span>
      {hasAmountConstraint && (
        <span className="flex-shrink-0 text-xs px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full font-medium">
          {amountRangeLabel()}
        </span>
      )}
      <span className="text-muted-foreground/40 flex-shrink-0 text-xs">→</span>
      <span className="text-sm font-medium text-foreground flex-shrink-0">{rule.categoryName}</span>
      <span className={`flex-shrink-0 text-xs px-2 py-0.5 rounded-md font-medium ${accountBadge[rule.account] || 'bg-muted text-muted-foreground'}`}>
        {accountLabels[rule.account] ?? rule.account}
      </span>
      <div className="flex-1" />
      <button onClick={() => { setDraft(ruleToEditState(rule)); setEditing(true) }}
        className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-primary transition-all p-1 rounded" title="Edit rule">
        <Pencil className="w-4 h-4" />
      </button>
      <button onClick={() => onDelete(rule.id)}
        className="opacity-0 group-hover:opacity-100 text-red-500 hover:text-red-600 transition-all p-1 rounded" title="Delete rule">
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  )
}

const ACCOUNT_TYPE_LABELS: Record<string, { label: string; badge: string; description: string }> = {
  income:      { label: 'Income',             badge: 'bg-green-100 text-green-700',   description: 'Where your pay and other income are budgeted' },
  transaction: { label: 'Transaction',        badge: 'bg-blue-100 text-blue-700',     description: 'Bank account — imports statements, syncs via Akahu, shows in budget' },
  budget:      { label: 'Budget Only',        badge: 'bg-slate-100 text-slate-600',   description: 'Budget planning only — no transactions, shows in budget' },
  savings:     { label: 'Savings & Investments', badge: 'bg-purple-100 text-purple-700', description: 'Investment / savings account — excluded from budget tabs, shown on Savings page' },
}

// ─── Accounts Settings ────────────────────────────────────────────────────────
function AccountsSettings() {
  const qc = useQueryClient()
  const { data: accounts = DEFAULT_ACCOUNTS, isLoading } = useAccounts()

  const BLANK_ACCOUNT: Account = { id: '', label: '', color: 'blue', accountType: 'transaction' }
  const [form, setForm] = useState(BLANK_ACCOUNT)
  const [idTouched, setIdTouched] = useState(false)

  useEffect(() => {
    if (!idTouched) {
      setForm(f => ({
        ...f,
        id: f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''),
      }))
    }
  }, [form.label, idTouched])

  const createMutation = useMutation({
    mutationFn: () => accountsApi.create(form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounts'] })
      setForm(BLANK_ACCOUNT); setIdTouched(false)
      toast.success('Account added')
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const updateTypeMutation = useMutation({
    mutationFn: ({ id, accountType }: { id: string; accountType: Account['accountType'] }) =>
      accountsApi.update(id, { accountType }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounts'] })
      toast.success('Account type updated')
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => accountsApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['accounts'] }); toast.success('Account removed') },
    onError: (err: Error) => toast.error(err.message),
  })

  const handleAdd = () => {
    if (!form.label.trim()) { toast.error('Label is required'); return }
    if (!form.id.trim()) { toast.error('ID is required'); return }
    if (!/^[a-z0-9_]+$/.test(form.id)) { toast.error('ID must be lowercase letters, numbers and underscores only'); return }
    createMutation.mutate()
  }

  return (
    <div className="space-y-8">
      {/* Account list */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm">
        <div className="px-6 py-5 border-b border-border flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center">
            <Landmark className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Bank Accounts</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Set the type for each account to control where it appears across the app.
            </p>
          </div>
        </div>

        {isLoading ? (
          <div className="px-6 py-8 text-sm text-muted-foreground text-center">Loading…</div>
        ) : (
          <div className="divide-y divide-border/40">
            {accounts.map(account => {
              const palette = COLOR_PALETTE[account.color] ?? COLOR_PALETTE.blue
              const typeInfo = ACCOUNT_TYPE_LABELS[account.accountType] ?? ACCOUNT_TYPE_LABELS.budget
              return (
                <div key={account.id} className="px-6 py-4 flex items-center gap-4 group">
                  <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: palette.hex }} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-foreground">{account.label}</p>
                      <code className="text-xs bg-muted px-1.5 py-0.5 rounded font-mono text-muted-foreground">{account.id}</code>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{typeInfo.description}</p>
                  </div>
                  {/* Inline type selector */}
                  <select
                    value={account.accountType}
                    onChange={e => updateTypeMutation.mutate({ id: account.id, accountType: e.target.value as Account['accountType'] })}
                    disabled={updateTypeMutation.isPending}
                    className="text-xs border border-border rounded-lg px-2 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer flex-shrink-0"
                  >
                    <option value="income">Income</option>
                    <option value="transaction">Transaction</option>
                    <option value="budget">Budget Only</option>
                    <option value="savings">Savings &amp; Investments</option>
                  </select>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${typeInfo.badge}`}>
                    {typeInfo.label}
                  </span>
                  <button
                    onClick={() => {
                      if (!window.confirm(`Remove "${account.label}"?\n\nThis will fail if the account has transactions or budget categories — you must remove those first.`)) return
                      deleteMutation.mutate(account.id)
                    }}
                    disabled={deleteMutation.isPending}
                    className="opacity-0 group-hover:opacity-100 text-red-400 hover:text-red-600 p-1 rounded hover:bg-red-50 transition-all flex-shrink-0"
                    title={`Remove ${account.label}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Type legend */}
      <div className="bg-muted/30 rounded-2xl border border-border p-5 space-y-3">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Account types explained</p>
        {Object.entries(ACCOUNT_TYPE_LABELS).map(([key, info]) => (
          <div key={key} className="flex items-start gap-3">
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium mt-0.5 flex-shrink-0 ${info.badge}`}>{info.label}</span>
            <p className="text-xs text-muted-foreground">{info.description}</p>
          </div>
        ))}
      </div>

      {/* Add new account */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm">
        <div className="px-6 py-5 border-b border-border">
          <h2 className="text-base font-semibold text-foreground">Add Account</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Add a new bank account or budget category group</p>
        </div>

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Display name</label>
              <input
                value={form.label}
                onChange={e => setForm(f => ({ ...f, label: e.target.value }))}
                placeholder='e.g. "Joint Account"'
                className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                ID <span className="text-muted-foreground/60">(lowercase, used in database)</span>
              </label>
              <input
                value={form.id}
                onChange={e => { setIdTouched(true); setForm(f => ({ ...f, id: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })) }}
                placeholder='e.g. "joint_account"'
                className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Color</label>
              <select
                value={form.color}
                onChange={e => setForm(f => ({ ...f, color: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white"
              >
                {Object.entries(COLOR_PALETTE).map(([key]) => (
                  <option key={key} value={key}>{key.charAt(0).toUpperCase() + key.slice(1)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Type</label>
              <select
                value={form.accountType}
                onChange={e => setForm(f => ({ ...f, accountType: e.target.value as Account['accountType'] }))}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white"
              >
                <option value="income">Income — where your pay and other income are budgeted</option>
                <option value="transaction">Transaction — bank account with statement import / Akahu sync</option>
                <option value="budget">Budget Only — planning only, no transactions</option>
                <option value="savings">Savings &amp; Investments — balance tracking, shown on Savings page</option>
              </select>
            </div>
          </div>

          {form.label && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Preview:</span>
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${COLOR_PALETTE[form.color]?.badge ?? ''}`}>
                {form.label}
              </span>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              onClick={handleAdd}
              disabled={createMutation.isPending || !form.label.trim() || !form.id.trim()}
              className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              <Plus className="w-4 h-4" />
              {createMutation.isPending ? 'Adding…' : 'Add Account'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Sub-pages ────────────────────────────────────────────────────────────────
function HouseholdCard() {
  const qc = useQueryClient()
  const { data: onboarding } = useQuery({ queryKey: ['onboarding'], queryFn: setupApi.onboarding, staleTime: Infinity })
  const { data: members = [] } = useQuery({ queryKey: ['members'], queryFn: membersApi.list })
  const [name, setName] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '' })

  const saveName = useMutation({
    mutationFn: (n: string) => setupApi.setHousehold(n),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['onboarding'] }); setName(null); toast.success('Household name saved') },
    onError: (e: Error) => toast.error(e.message),
  })
  const addMember = useMutation({
    mutationFn: () => membersApi.add(form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members'] })
      toast.success(`${form.name} can now sign in`)
      setForm({ name: '', email: '', password: '' }); setAdding(false)
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const removeMember = useMutation({
    mutationFn: (id: string) => membersApi.remove(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['members'] }); toast.success('Member removed') },
    onError: (e: Error) => toast.error(e.message),
  })

  const current = name ?? onboarding?.householdName ?? ''
  const field = 'w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white dark:bg-gray-900'

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm p-6 space-y-5 md:col-span-2">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Household</h3>
        <p className="text-xs text-muted-foreground mt-0.5">Everyone listed here signs in to the same budget.</p>
      </div>
      <form className="flex gap-2 max-w-md" onSubmit={e => { e.preventDefault(); saveName.mutate(current) }}>
        <input aria-label="Household name" value={current} onChange={e => setName(e.target.value)} className={field} placeholder="Household name" maxLength={60} />
        <button type="submit" disabled={name === null || saveName.isPending}
          className="px-3 py-2 text-sm font-medium rounded-lg bg-primary text-white disabled:opacity-50">Save</button>
      </form>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {members.map(m => (
          <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground truncate">{m.name}{m.isYou && <span className="text-muted-foreground font-normal"> (you)</span>}</p>
              <p className="text-xs text-muted-foreground truncate">{m.email}</p>
            </div>
            {!m.isYou && (
              <button type="button" aria-label={`Remove ${m.name}`}
                onClick={() => { if (confirm(`Remove ${m.name}? They will no longer be able to sign in.`)) removeMember.mutate(m.id) }}
                className="p-2 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-50">
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="grid sm:grid-cols-3 gap-2" onSubmit={e => { e.preventDefault(); addMember.mutate() }}>
          <input aria-label="Name" required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={field} placeholder="Name" />
          <input aria-label="Email" required type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className={field} placeholder="Email" />
          <input aria-label="Temporary password" required minLength={10} type="password" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} className={field} placeholder="Temporary password" autoComplete="new-password" />
          <p className="sm:col-span-3 text-xs text-muted-foreground">Give them the password yourself. They can change it under Settings → Security.</p>
          <div className="sm:col-span-3 flex gap-2">
            <button type="submit" disabled={addMember.isPending} className="px-3 py-2 text-sm font-medium rounded-lg bg-primary text-white disabled:opacity-50">Add member</button>
            <button type="button" onClick={() => setAdding(false)} className="px-3 py-2 text-sm font-medium rounded-lg border border-border hover:bg-muted">Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
          <Plus className="w-4 h-4" /> Add a person
        </button>
      )}
    </div>
  )
}

function GeneralSettings() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
      <HouseholdCard />
      <AkahuConnectionCard />
      <DailySyncCard />
    </div>
  )
}

interface PasskeyInfo {
  id: string
  name: string | null
  deviceType: string
  backedUp: boolean
  createdAt: string
  lastUsedAt: string | null
}

function PasskeyCard() {
  const qc = useQueryClient()
  const [registering, setRegistering] = useState(false)
  const [newName, setNewName] = useState('')
  const [showAdd, setShowAdd] = useState(false)

  const { data: passkeys = [], isLoading } = useQuery<PasskeyInfo[]>({
    queryKey: ['passkeys'],
    queryFn: passkeysApi.list,
  })

  const deletePasskey = useMutation({
    mutationFn: (id: string) => passkeysApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['passkeys'] }); toast.success('Passkey removed') },
    onError: () => toast.error('Failed to remove passkey'),
  })

  async function handleRegister() {
    setRegistering(true)
    try {
      const options = await passkeysApi.registerOptions()
      const attResp = await startRegistration({ optionsJSON: options })
      await passkeysApi.registerVerify({ ...attResp, name: newName.trim() || null })
      qc.invalidateQueries({ queryKey: ['passkeys'] })
      toast.success('Passkey registered')
      setNewName('')
      setShowAdd(false)
    } catch (err: unknown) {
      const msg = (err as Error)?.message || ''
      if (!msg.includes('cancelled') && !msg.includes('abort') && !msg.includes('NotAllowed')) {
        toast.error(msg || 'Failed to register passkey')
      }
    } finally {
      setRegistering(false)
    }
  }

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm">
      <div className="px-6 py-5 border-b border-border flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center">
            <Fingerprint className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Passkeys</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Sign in with Face ID, Touch ID, or a security key — no password needed
            </p>
          </div>
        </div>
        <button
          onClick={() => setShowAdd(v => !v)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Add passkey
        </button>
      </div>

      {showAdd && (
        <div className="px-6 py-4 border-b border-border bg-muted/30 flex items-end gap-3">
          <div className="flex-1">
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              Nickname (optional)
            </label>
            <input
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="e.g. MacBook Touch ID"
              className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
          </div>
          <button
            onClick={handleRegister}
            disabled={registering}
            className="flex items-center gap-2 px-4 py-2 bg-primary text-white text-sm font-medium rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            <Fingerprint className="w-4 h-4" />
            {registering ? 'Follow browser prompt…' : 'Register'}
          </button>
          <button
            onClick={() => { setShowAdd(false); setNewName('') }}
            className="p-2 text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="px-6 py-8 text-center text-sm text-muted-foreground">Loading…</div>
      ) : passkeys.length === 0 ? (
        <div className="px-6 py-8 text-center">
          <Fingerprint className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">No passkeys registered yet</p>
          <p className="text-xs text-muted-foreground mt-1">Add one above to enable passwordless sign-in</p>
        </div>
      ) : (
        <div className="divide-y divide-border/40">
          {passkeys.map(pk => (
            <div key={pk.id} className="px-6 py-4 flex items-center gap-3">
              <Fingerprint className="w-5 h-5 text-blue-500 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {pk.name || (pk.deviceType === 'multiDevice' ? 'Synced passkey' : 'Device passkey')}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Added {formatDistanceToNow(new Date(pk.createdAt), { addSuffix: true })}
                  {pk.lastUsedAt && ` · Used ${formatDistanceToNow(new Date(pk.lastUsedAt), { addSuffix: true })}`}
                  {pk.backedUp && ' · Synced to cloud'}
                </p>
              </div>
              <button
                onClick={() => deletePasskey.mutate(pk.id)}
                disabled={deletePasskey.isPending}
                className="p-1.5 text-muted-foreground hover:text-red-500 transition-colors"
                title="Remove passkey"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SecuritySettings() {
  return (
    <div className="max-w-lg space-y-6">
      <PasskeyCard />
      <ChangePasswordCard />
    </div>
  )
}

function RulesSettings() {
  const [newRule, setNewRule] = useState(BLANK_RULE)
  const [showAmountFields, setShowAmountFields] = useState(false)
  const [filterAccount, setFilterAccount] = useState<string>('all')
  const qc = useQueryClient()
  const { data: accounts = DEFAULT_ACCOUNTS } = useAccounts()
  const txAccounts = accounts.filter(a => a.accountType === 'transaction')

  const { data: rules = [] } = useQuery<CategoryRule[]>({
    queryKey: ['rules'],
    queryFn: rulesApi.list,
  })

  const createRule = useMutation({
    mutationFn: rulesApi.create,
    onSuccess: (result: { skipped?: boolean }) => {
      qc.invalidateQueries({ queryKey: ['rules'] })
      setNewRule(BLANK_RULE); setShowAmountFields(false)
      if (result?.skipped) {
        toast('Rule already exists — skipped', { icon: 'ℹ️' })
      } else {
        toast.success('Rule created')
      }
    },
    onError: () => toast.error('Failed to create rule'),
  })

  const deleteRule = useMutation({
    mutationFn: rulesApi.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['rules'] }); toast.success('Rule deleted') },
  })

  const reapplyMatched = useMutation({
    mutationFn: () => rulesApi.reapplyMatched(),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['actuals'] })
      if (result.updated === 0) {
        toast.success('Rules re-applied — all matched transactions were already in the correct category')
      } else {
        toast.success(`Rules re-applied — ${result.updated} transaction${result.updated !== 1 ? 's' : ''} moved to a new category`)
      }
    },
    onError: () => toast.error('Failed to re-apply rules'),
  })

  const handleAddRule = () => {
    if (!newRule.pattern.trim()) { toast.error('Enter a description pattern'); return }
    if (!newRule.categoryName.trim()) { toast.error('Enter a category name'); return }
    const amountMin = newRule.amountMin !== '' ? parseFloat(newRule.amountMin) : null
    const amountMax = newRule.amountMax !== '' ? parseFloat(newRule.amountMax) : null
    if (amountMin !== null && isNaN(amountMin)) { toast.error('Invalid min amount'); return }
    if (amountMax !== null && isNaN(amountMax)) { toast.error('Invalid max amount'); return }
    if (amountMin !== null && amountMax !== null && amountMin > amountMax) { toast.error('Min must be ≤ max'); return }
    createRule.mutate({
      pattern: newRule.pattern.trim(), patternType: newRule.patternType,
      amountMin, amountMax,
      categoryName: newRule.categoryName.trim(), account: newRule.account || txAccounts[0]?.id || '',
    })
  }

  const filteredRules = filterAccount === 'all' ? rules : rules.filter(r => r.account === filterAccount)

  return (
    <div className="space-y-8">
      {/* Add rule form */}
      <div className="bg-white rounded-2xl border border-border shadow-sm">
        <div className="px-6 py-5 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
              <Zap className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Add Auto-Match Rule</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Rules run automatically on every import. You can also create rules directly from the Reconcile screen using the ⚡ button.
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex items-end gap-3 flex-wrap">
            <div className="flex-1 min-w-[200px]">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Description contains / matches</label>
              <input value={newRule.pattern}
                onChange={e => setNewRule(p => ({ ...p, pattern: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') handleAddRule() }}
                placeholder='e.g. "ami" or "pak n save"'
                className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Match type</label>
              <select value={newRule.patternType} onChange={e => setNewRule(p => ({ ...p, patternType: e.target.value }))}
                className="px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white">
                <option value="contains">Contains</option>
                <option value="startsWith">Starts with</option>
                <option value="regex">Regex</option>
              </select>
            </div>
            <div className="flex-1 min-w-[180px]">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Category name (exact)</label>
              <input value={newRule.categoryName}
                onChange={e => setNewRule(p => ({ ...p, categoryName: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') handleAddRule() }}
                placeholder='e.g. "Contents Insurance"'
                className="w-full px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Account</label>
              <select value={newRule.account || txAccounts[0]?.id || ''} onChange={e => setNewRule(p => ({ ...p, account: e.target.value }))}
                className="px-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 bg-white">
                {txAccounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setShowAmountFields(!showAmountFields)}
              className="flex items-center gap-1.5 text-sm text-primary hover:text-primary/80 font-medium">
              {showAmountFields ? '▲' : '▼'}
              {showAmountFields ? 'Hide amount range' : 'Add amount range'}
            </button>
            <AmiHelpPopover />
          </div>

          {showAmountFields && (
            <div className="bg-muted/30 border border-border rounded-xl p-4">
              <div className="flex items-end gap-3 flex-wrap">
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Min ($, absolute)</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                    <input type="number" min="0" step="0.01" value={newRule.amountMin}
                      onChange={e => setNewRule(p => ({ ...p, amountMin: e.target.value }))} placeholder="e.g. 80"
                      className="w-36 pl-7 pr-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                </div>
                <span className="text-sm text-muted-foreground pb-2">to</span>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Max ($, absolute)</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                    <input type="number" min="0" step="0.01" value={newRule.amountMax}
                      onChange={e => setNewRule(p => ({ ...p, amountMax: e.target.value }))} placeholder="e.g. 100"
                      className="w-36 pl-7 pr-3 py-2 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground pb-2">
                  Leave blank to match any amount. Rules with amount ranges run first automatically.
                </p>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button onClick={handleAddRule} disabled={createRule.isPending}
              className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 disabled:opacity-50 transition-colors">
              <Plus className="w-4 h-4" />
              {createRule.isPending ? 'Adding…' : 'Add Rule'}
            </button>
          </div>
        </div>
      </div>

      {/* Rules list */}
      <div className="bg-white rounded-2xl border border-border shadow-sm">
        <div className="px-6 py-4 border-b border-border flex items-center gap-3 flex-wrap">
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold text-foreground">Active Rules</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {rules.length} rule{rules.length !== 1 ? 's' : ''} ·
              <span className="inline-flex items-center gap-1 ml-1">
                <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
                amount-constrained rules run first
              </span>
            </p>
          </div>
          <button
            onClick={() => {
              if (!reapplyMatched.isPending) {
                toast('This will re-categorise any matched transactions where the rules now suggest a different category.', {
                  action: { label: 'Proceed', onClick: () => reapplyMatched.mutate() },
                  duration: 8000,
                })
              }
            }}
            disabled={reapplyMatched.isPending}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-50 whitespace-nowrap"
            title="Re-run rules against already-matched transactions and update categories where they've changed"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${reapplyMatched.isPending ? 'animate-spin' : ''}`} />
            {reapplyMatched.isPending ? 'Re-applying…' : 'Re-apply to matched'}
          </button>
          <select value={filterAccount} onChange={e => setFilterAccount(e.target.value)}
            className="px-3 py-1.5 text-sm border border-border rounded-lg focus:outline-none bg-white">
            <option value="all">All accounts</option>
            {txAccounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>

        {filteredRules.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-muted-foreground">
            No rules yet. Add one above, or use ⚡ on a transaction in the Reconcile screen.
          </div>
        ) : (
          <div className="divide-y divide-border/40">
            {filteredRules.map(rule => (
              <RuleRow key={rule.id} rule={rule} onDelete={id => deleteRule.mutate(id)} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Settings Page (shell) ────────────────────────────────────────────────────
export function SettingsPage() {
  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="px-4 lg:px-8 pt-6 pb-5 border-b border-border flex-shrink-0">
        <SettingsNav />
      </div>
      <Routes>
        <Route index element={<div className="p-4 lg:p-8 overflow-auto flex-1"><GeneralSettings /></div>} />
        <Route path="security" element={<div className="p-4 lg:p-8 overflow-auto flex-1"><SecuritySettings /></div>} />
        <Route path="rules" element={<div className="p-4 lg:p-8 overflow-auto flex-1"><RulesSettings /></div>} />
        <Route path="accounts" element={<div className="p-4 lg:p-8 overflow-auto flex-1"><AccountsSettings /></div>} />
        <Route path="import" element={<UploadPage />} />
      </Routes>
    </div>
  )
}
