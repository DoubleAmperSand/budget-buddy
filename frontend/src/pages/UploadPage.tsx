import { useState, useCallback, useMemo } from 'react'
import { useDropzone } from 'react-dropzone'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { uploadApi, transactionApi, akahuApi } from '@/lib/api'
import {
  Upload, FileText, Trash2, CheckCircle2, AlertCircle, Clock, X,
  RefreshCw, Building2, Link2, Zap, ChevronDown, TrendingUp,
} from 'lucide-react'
import { brandfetchUrl } from '@/lib/api'
import { toast } from 'sonner'
import { format, formatDistanceToNow } from 'date-fns'
import { DEFAULT_ACCOUNTS, buildAccountColors, buildAccountBadge, formatCurrency } from '@/lib/utils'
import { useAccounts } from '@/hooks/useAccounts'
import type { UploadResult, TransactionImport, AkahuAccount, AkahuSyncResult } from '@/types'

const ACCOUNT_TYPE_ICON: Record<string, string> = {
  CHECKING:   '🏦',
  SAVINGS:    '🏧',
  CREDITCARD: '💳',
  LOAN:       '📋',
  KIWISAVER:  '🌿',
  INVESTMENT: '📈',
  TAX:        '🏛️',
}

const TRANSACTION_TYPES = new Set(['CHECKING', 'SAVINGS', 'CREDITCARD'])

// ─── Bank logo via Brandfetch (best-effort) ───────────────────────────────────
const BANK_DOMAINS: Record<string, string> = {
  'asb':       'asb.co.nz',
  'anz':       'anz.co.nz',
  'westpac':   'westpac.co.nz',
  'bnz':       'bnz.co.nz',
  'kiwibank':  'kiwibank.co.nz',
  'rabobank':  'rabobank.com',
  'tsb':       'tsb.co.nz',
  'sbs':       'sbsbank.co.nz',
}

function BankLogo({ bankName, fallback }: { bankName: string; fallback: string }) {
  const key = Object.keys(BANK_DOMAINS).find(k => bankName.toLowerCase().includes(k))
  const domain = key ? BANK_DOMAINS[key] : null
  const [failed, setFailed] = useState(false)

  if (!domain || failed) return <span className="text-xl">{fallback}</span>

  return (
    <img
      src={brandfetchUrl(domain, 40)}
      alt={bankName}
      className="w-8 h-8 object-contain"
      onError={() => setFailed(true)}
    />
  )
}

// ─── Sync result banner ───────────────────────────────────────────────────────
function SyncResultBanner({
  result, onDismiss,
}: { result: AkahuSyncResult; onDismiss: () => void }) {
  return (
    <div className="bg-white rounded-2xl border border-border shadow-sm p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <h3 className="text-sm font-semibold text-foreground">Sync Complete</h3>
        </div>
        <button onClick={onDismiss} className="text-muted-foreground hover:text-foreground">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Summary grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        {[
          { label: 'Imported',     value: result.imported,        color: 'text-foreground' },
          { label: 'Duplicates',   value: result.duplicates,      color: 'text-muted-foreground' },
          { label: 'Auto-Matched', value: result.autoMatched,     color: 'text-emerald-600' },
          { label: 'Need Review',  value: result.needsReview,     color: result.needsReview > 0 ? 'text-amber-600' : 'text-muted-foreground' },
        ].map(item => (
          <div key={item.label} className="bg-muted/30 rounded-xl p-3">
            <p className="text-xs text-muted-foreground">{item.label}</p>
            <p className={`text-2xl font-bold mt-1 ${item.color}`}>{item.value}</p>
          </div>
        ))}
      </div>

      {/* Per-account breakdown */}
      {result.accounts.length > 1 && (
        <div className="space-y-1.5">
          {result.accounts.map(a => (
            <div key={a.accountId} className="flex items-center justify-between text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{a.name}</span>
              {a.balance != null
                ? <span className="text-emerald-600 font-medium">{formatCurrency(a.balance)}</span>
                : <span>{a.imported} new · {a.duplicates} skipped</span>
              }
            </div>
          ))}
        </div>
      )}

      {/* Freshness — the whole point of a sync is that it matches the bank */}
      {result.refresh.stale.length > 0 && (
        <div className="mt-3 flex items-start gap-2 text-sm text-amber-700 bg-amber-50 rounded-xl p-3">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <p>
            {result.refresh.stale.map(s => s.name).join(', ')} didn't refresh in time, so they show the
            bank data Akahu already had
            {result.refresh.stale[0]?.refreshedAt && (
              <> (from {formatDistanceToNow(new Date(result.refresh.stale[0].refreshedAt), { addSuffix: true })})</>
            )}
            . Try again in a few minutes. If it keeps happening, reconnect the bank in Akahu.
          </p>
        </div>
      )}
      {result.refresh.cooldown && (
        <p className="mt-3 text-xs text-muted-foreground">
          Your banks were refreshed in the last 15 minutes, so this sync used that data.
        </p>
      )}

      {result.pendingTracked > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Includes {result.pendingTracked} pending transaction{result.pendingTracked !== 1 ? 's' : ''}. They're
          marked <span className="font-semibold text-amber-700">Pending</span> until they settle.
          {result.pendingSettled > 0 && <> {result.pendingSettled} settled since the last sync.</>}
        </p>
      )}

      {result.unmapped.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Not synced (no budget account set): {result.unmapped.map(u => u.name).join(', ')}.
        </p>
      )}

      {result.needsReview > 0 && (
        <div className="mt-3 flex items-center gap-2 text-sm text-amber-600 bg-amber-50 rounded-xl p-3">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <p>{result.needsReview} transactions need manual reconciliation. Go to <strong>Reconcile</strong> to review them.</p>
        </div>
      )}
    </div>
  )
}

// ─── Akahu section ───────────────────────────────────────────────────────────
function AkahuSection() {
  const qc = useQueryClient()
  const { data: accountList = DEFAULT_ACCOUNTS } = useAccounts()
  const accountColors = useMemo(() => buildAccountColors(accountList), [accountList])
  const accountBadge = useMemo(() => buildAccountBadge(accountList), [accountList])
  const budgetAccountOptions = useMemo(() => [
    { value: '', label: "Don't sync" },
    ...accountList.map(a => ({ value: a.id, label: a.label })),
  ], [accountList])
  const [syncResult, setSyncResult]       = useState<AkahuSyncResult | null>(null)
  const [syncingId, setSyncingId]         = useState<string | null>(null)  // which account is syncing

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['akahu-accounts'],
    queryFn:  akahuApi.accounts,
    retry: false,
  })

  const mapMutation = useMutation({
    mutationFn: ({ id, budgetAccount }: { id: string; budgetAccount: string | null }) =>
      akahuApi.mapAccount(id, budgetAccount),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['akahu-accounts'] })
      toast.success('Account mapping saved')
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const syncMutation = useMutation({
    mutationFn: (accountId?: string) => akahuApi.sync(accountId),
    onSuccess: (result) => {
      setSyncResult(result)
      setSyncingId(null)
      qc.invalidateQueries({ queryKey: ['akahu-accounts'] })
      qc.invalidateQueries({ queryKey: ['imports'] })
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['pending'] })
      if (result.refresh.stale.length > 0) {
        toast.warning(`Some banks didn't refresh — showing older data for ${result.refresh.stale.map(s => s.name).join(', ')}`)
      } else if (result.imported === 0 && result.balancesUpdated === 0) {
        toast.success('All accounts are up to date — no new transactions')
      } else {
        const parts = []
        if (result.imported > 0) parts.push(`${result.imported} new transactions (${result.autoMatched} auto-matched)`)
        if (result.balancesUpdated > 0) parts.push(`${result.balancesUpdated} balance${result.balancesUpdated !== 1 ? 's' : ''} updated`)
        toast.success(`Synced: ${parts.join(' · ')}`)
      }
    },
    onError: (err: Error) => {
      setSyncingId(null)
      toast.error(err.message)
    },
  })

  const handleSync = (accountId?: string) => {
    setSyncingId(accountId ?? 'all')
    setSyncResult(null)
    syncMutation.mutate(accountId)
  }

  // ── Setup required state ──────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl border border-border shadow-sm p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center">
            <Building2 className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Akahu Bank Sync</h2>
            <p className="text-xs text-muted-foreground">Checking connection…</p>
          </div>
        </div>
        <div className="animate-pulse space-y-3">
          {[1, 2].map(i => (
            <div key={i} className="h-16 bg-muted rounded-xl" />
          ))}
        </div>
      </div>
    )
  }

  if (error || !data?.configured) {
    return (
      <div className="bg-white rounded-2xl border border-border shadow-sm p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center">
            <Building2 className="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Akahu Bank Sync</h2>
            <p className="text-xs text-muted-foreground">Setup required</p>
          </div>
        </div>
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm space-y-2">
          <p className="font-medium text-amber-800">Add your Akahu tokens to the backend <code className="bg-amber-100 px-1 rounded">.env</code> file:</p>
          <pre className="bg-amber-100 rounded-lg p-3 text-xs text-amber-900 overflow-x-auto">{`AKAHU_APP_TOKEN=app_token_xxxxxxxxxxxxxxxx
AKAHU_USER_TOKEN=user_token_xxxxxxxxxxxxxxxx`}</pre>
          <p className="text-amber-700 text-xs">
            Find these in the <a href="https://my.akahu.nz/developers" target="_blank" rel="noopener noreferrer" className="underline font-medium">Akahu developer portal</a> under your app → Tokens.
          </p>
        </div>
      </div>
    )
  }

  const accounts: AkahuAccount[] = data.accounts ?? []
  const mappedCount = accounts.filter(a => a.budgetAccount).length

  return (
    <div className="space-y-4">
      {/* Header card */}
      <div className="bg-white rounded-2xl border border-border shadow-sm p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Akahu logo via Brandfetch */}
            <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center overflow-hidden flex-shrink-0">
              <img
                src={brandfetchUrl('akahu.nz', 36)}
                alt="Akahu"
                className="w-7 h-7 object-contain"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
              />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-foreground">Akahu Bank Sync</h2>
              <p className="text-xs text-muted-foreground">
                {accounts.length} account{accounts.length !== 1 ? 's' : ''} connected
                {mappedCount > 0 && ` · ${mappedCount} mapped`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => refetch()}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              title="Refresh account list from Akahu"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => handleSync()}
              disabled={syncMutation.isPending || mappedCount === 0}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {syncMutation.isPending && syncingId === 'all' ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Refreshing from bank…
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" />
                  Sync All
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Account cards */}
      {accounts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-border p-4 lg:p-8 text-center text-muted-foreground">
          <Link2 className="w-8 h-8 mx-auto mb-2 opacity-30" />
          <p className="text-sm">No accounts found. Make sure your Akahu app has your bank accounts connected.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {accounts.map(acc => {
            const isSyncing = syncMutation.isPending && syncingId === acc.id
            const isMapped  = !!acc.budgetAccount
            const accentColor = acc.budgetAccount ? accountColors[acc.budgetAccount] : '#94a3b8'

            return (
              <div
                key={acc.id}
                className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden"
              >
                {/* Color accent bar */}
                <div className="h-1" style={{ background: accentColor }} />

                <div className="p-4 flex items-center gap-4">
                  {/* Bank logo — use Akahu's connection logo if available, else Brandfetch, else emoji */}
                  <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center flex-shrink-0 overflow-hidden">
                    {acc.logoUrl ? (
                      <img src={acc.logoUrl} alt={acc.bankName} className="w-8 h-8 object-contain" />
                    ) : (
                      <BankLogo bankName={acc.bankName} fallback={ACCOUNT_TYPE_ICON[acc.type ?? ''] ?? '🏦'} />
                    )}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-foreground truncate">{acc.name}</p>
                      <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                        {acc.bankName}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 mt-0.5">
                      {acc.formattedAccount && (
                        <span className="text-xs text-muted-foreground font-mono">{acc.formattedAccount}</span>
                      )}
                      {/* Balance accounts: show current balance */}
                      {!TRANSACTION_TYPES.has(acc.type ?? '') && acc.balance != null && (
                        <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                          <TrendingUp className="w-3 h-3" />
                          {formatCurrency(acc.balance)}
                        </span>
                      )}
                      {/* Balance accounts: show when balance was last fetched */}
                      {!TRANSACTION_TYPES.has(acc.type ?? '') && acc.balanceUpdatedAt && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDistanceToNow(new Date(acc.balanceUpdatedAt), { addSuffix: true })}
                        </span>
                      )}
                      {/* Transaction accounts: show last sync time */}
                      {TRANSACTION_TYPES.has(acc.type ?? '') && acc.lastSyncedAt && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDistanceToNow(new Date(acc.lastSyncedAt), { addSuffix: true })}
                        </span>
                      )}
                      {isMapped && !acc.lastSyncedAt && !acc.balanceUpdatedAt && (
                        <span className="text-xs text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">
                          Never synced
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Mapping dropdown */}
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <div className="relative">
                      <select
                        value={acc.budgetAccount ?? ''}
                        onChange={e => {
                          const val = e.target.value || null
                          mapMutation.mutate({ id: acc.id, budgetAccount: val })
                        }}
                        className="appearance-none text-sm border border-border rounded-lg pl-3 pr-8 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
                      >
                        {budgetAccountOptions.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                    </div>

                    {/* Per-account sync button */}
                    <button
                      onClick={() => handleSync(acc.id)}
                      disabled={!isMapped || syncMutation.isPending}
                      title={isMapped ? 'Sync this account' : 'Map to a budget account first'}
                      className="p-2 rounded-lg border border-border hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <RefreshCw className={`w-4 h-4 text-muted-foreground ${isSyncing ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Sync result */}
      {syncResult && (
        <SyncResultBanner result={syncResult} onDismiss={() => setSyncResult(null)} />
      )}
    </div>
  )
}

// ─── Main page ─────────────────────────────────────────────────────────────────
export function UploadPage() {
  const { data: accountList = DEFAULT_ACCOUNTS } = useAccounts()
  const manualAccounts = useMemo(() => accountList.filter(a => a.accountType === 'transaction'), [accountList])
  const budgetAccountOptions = useMemo(() => [
    { value: '', label: "Don't sync" },
    ...accountList.map(a => ({ value: a.id, label: a.label })),
  ], [accountList])
  const accountBadgeMap = useMemo(() => buildAccountBadge(accountList), [accountList])
  const accountLabelsMap = useMemo(() => ({ ...Object.fromEntries(accountList.map(a => [a.id, a.label])) }), [accountList])

  const [chosenAccount, setSelectedAccount] = useState<string>('')
  const selectedAccount = manualAccounts.some(a => a.id === chosenAccount) ? chosenAccount : manualAccounts[0]?.id ?? ''
  const [uploadResult, setUploadResult]       = useState<UploadResult | null>(null)
  const qc = useQueryClient()

  const { data: imports = [], refetch } = useQuery<TransactionImport[]>({
    queryKey: ['imports'],
    queryFn: transactionApi.listImports,
  })

  const uploadMutation = useMutation({
    mutationFn: ({ file, account }: { file: File; account: string }) =>
      uploadApi.upload(file, account),
    onSuccess: (result: UploadResult) => {
      setUploadResult(result)
      qc.invalidateQueries({ queryKey: ['imports'] })
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['pending'] })
      toast.success(`Imported ${result.imported} transactions (${result.autoMatched} auto-matched)`)
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Upload failed')
    }
  })

  const deleteImport = useMutation({
    mutationFn: (importId: number) => transactionApi.deleteImport(importId),
    onSuccess: () => {
      refetch()
      qc.invalidateQueries({ queryKey: ['transactions'] })
      toast.success('Import deleted')
    }
  })

  const onDrop = useCallback((files: File[]) => {
    if (files.length === 0) return
    setUploadResult(null)
    uploadMutation.mutate({ file: files[0], account: selectedAccount })
  }, [selectedAccount, uploadMutation])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.ms-excel': ['.xls'],
      'text/plain': ['.ofx', '.qfx'],
      'application/octet-stream': ['.ofx', '.qfx'],
    },
    maxFiles: 1,
    multiple: false,
  })

  return (
    <div className="flex-1 overflow-auto p-4 lg:p-8">
      <div className="space-y-8">

        {/* ── Akahu sync (top) ──────────────────────────────────────────────── */}
        <section>
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-2">
            <Zap className="w-3.5 h-3.5" />
            Automated Bank Import
          </h2>
          <AkahuSection />
        </section>

        {/* ── Divider ───────────────────────────────────────────────────────── */}
        <div className="flex items-center gap-4">
          <div className="flex-1 h-px bg-border" />
          <span className="text-xs text-muted-foreground font-medium">or upload a file manually</span>
          <div className="flex-1 h-px bg-border" />
        </div>

        {/* ── Manual upload (bottom) ────────────────────────────────────────── */}
        <section>
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-2">
            <Upload className="w-3.5 h-3.5" />
            Manual File Import
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 lg:gap-8">
            {/* Upload form */}
            <div className="lg:col-span-3 space-y-6">
              {/* Account selector */}
              <div className="bg-white rounded-2xl border border-border shadow-sm p-6">
                <h3 className="text-sm font-semibold text-foreground mb-4">Select Account</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {manualAccounts.map(acc => (
                    <button
                      key={acc.id}
                      onClick={() => setSelectedAccount(acc.id)}
                      className={`p-4 rounded-xl border-2 text-left transition-all ${
                        selectedAccount === acc.id
                          ? 'border-primary bg-primary/5'
                          : 'border-border hover:border-border/80'
                      }`}
                    >
                      <p className="text-sm font-semibold text-foreground">{acc.label}</p>
                      <span className="mt-2 inline-block text-xs px-2 py-0.5 bg-muted rounded-full text-muted-foreground">
                        OFX / Excel
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Drop zone */}
              <div
                {...getRootProps()}
                className={`bg-white rounded-2xl border-2 border-dashed shadow-sm p-12 text-center cursor-pointer transition-all ${
                  isDragActive
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:border-primary/50 hover:bg-muted/20'
                }`}
              >
                <input {...getInputProps()} />
                <div className="flex flex-col items-center gap-4">
                  <div className={`w-16 h-16 rounded-2xl flex items-center justify-center ${
                    isDragActive ? 'bg-primary' : 'bg-muted'
                  }`}>
                    <Upload className={`w-7 h-7 ${isDragActive ? 'text-white' : 'text-muted-foreground'}`} />
                  </div>
                  {uploadMutation.isPending ? (
                    <div className="text-center">
                      <div className="animate-spin w-6 h-6 border-2 border-primary border-t-transparent rounded-full mx-auto mb-2" />
                      <p className="text-sm text-muted-foreground">Importing transactions...</p>
                    </div>
                  ) : (
                    <>
                      <div>
                        <p className="text-base font-semibold text-foreground">
                          {isDragActive ? 'Drop your file here' : 'Drop your bank file here'}
                        </p>
                        <p className="text-sm text-muted-foreground mt-1">
                          or <span className="text-primary font-medium">click to browse</span>
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Supports OFX, QFX, XLSX, XLS • Max 20MB
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* Upload result */}
              {uploadResult && (
                <div className="bg-white rounded-2xl border border-border shadow-sm p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      <h3 className="text-sm font-semibold text-foreground">Import Complete</h3>
                    </div>
                    <button onClick={() => setUploadResult(null)}>
                      <X className="w-4 h-4 text-muted-foreground hover:text-foreground" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    {[
                      { label: 'Transactions Imported', value: uploadResult.imported,    color: 'text-foreground' },
                      { label: 'Duplicates Skipped',    value: uploadResult.duplicates,  color: 'text-muted-foreground' },
                      { label: 'Auto-Matched',          value: uploadResult.autoMatched, color: 'text-emerald-600' },
                      { label: 'Need Review',           value: uploadResult.needsReview, color: uploadResult.needsReview > 0 ? 'text-amber-600' : 'text-muted-foreground' },
                    ].map(item => (
                      <div key={item.label} className="bg-muted/30 rounded-xl p-3">
                        <p className="text-xs text-muted-foreground">{item.label}</p>
                        <p className={`text-2xl font-bold mt-1 ${item.color}`}>{item.value}</p>
                      </div>
                    ))}
                  </div>
                  {uploadResult.needsReview > 0 && (
                    <div className="mt-4 flex items-center gap-2 text-sm text-amber-600 bg-amber-50 rounded-xl p-3">
                      <AlertCircle className="w-4 h-4 flex-shrink-0" />
                      <p>{uploadResult.needsReview} transactions need manual reconciliation. Go to <strong>Reconcile</strong> to review them.</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Import history */}
            <div className="lg:col-span-2">
              <div className="bg-white rounded-2xl border border-border shadow-sm">
                <div className="px-6 py-4 border-b border-border">
                  <h3 className="text-sm font-semibold text-foreground">Import History</h3>
                </div>
                {imports.length === 0 ? (
                  <div className="p-4 lg:p-8 text-center">
                    <FileText className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
                    <p className="text-sm text-muted-foreground">No imports yet</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border/50">
                    {imports.map(imp => (
                      <div key={imp.id} className="px-6 py-4 flex items-center gap-4 hover:bg-muted/20 transition-colors group">
                        <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center flex-shrink-0">
                          {imp.fileFormat === 'akahu'
                            ? <Zap className="w-4 h-4 text-blue-500" />
                            : <FileText className="w-4 h-4 text-muted-foreground" />
                          }
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{imp.filename}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className={`text-xs px-1.5 py-0.5 rounded-md font-medium ${accountBadgeMap[imp.account] || 'bg-muted text-muted-foreground'}`}>
                              {accountLabelsMap[imp.account] || imp.account}
                            </span>
                            <span className="text-xs text-muted-foreground uppercase">{imp.fileFormat}</span>
                            <span className="text-xs text-muted-foreground">
                              {imp._count?.transactions ?? 0} txns
                            </span>
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {format(new Date(imp.importedAt), 'dd MMM yyyy')}
                          </p>
                          <button
                            onClick={() => deleteImport.mutate(imp.id)}
                            className="mt-1 opacity-0 group-hover:opacity-100 text-red-500 hover:text-red-600 transition-all"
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
        </section>

      </div>
    </div>
  )
}
