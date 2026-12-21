import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401 && !err.config?.url?.includes('/auth/') && !err.config?.url?.includes('/setup/')) {
      window.location.href = '/login'
    }
    const msg = err.response?.data?.error || err.message || 'An error occurred'
    return Promise.reject(new Error(msg))
  }
)

export default api

// Budget API
export const budgetApi = {
  getYears: () => api.get('/budget/years').then(r => r.data),
  getBudget: (year: number) => api.get(`/budget/${year}`).then(r => r.data),
  getSummary: (year: number) => api.get(`/budget/${year}/summary`).then(r => r.data),
  updateEntry: (year: number, categoryId: number, month: number, amount: number | null) =>
    api.put(`/budget/${year}/entry`, { categoryId, month, amount }).then(r => r.data),
  addCategory: (year: number, data: {
    name: string; account: string; comment?: string; displayOrder?: number
  }) => api.post(`/budget/${year}/category`, data).then(r => r.data),
  deleteCategory: (categoryId: number) =>
    api.delete(`/budget/category/${categoryId}`).then(r => r.data),
  fillAll: (year: number, categoryId: number, amount: number | null) =>
    api.put(`/budget/${year}/fill-all`, { categoryId, amount }).then(r => r.data),
}

// Transaction API
export const transactionApi = {
  list: (params?: { account?: string; year?: number; month?: number; status?: string }) =>
    api.get('/transactions', { params }).then(r => r.data),
  listImports: () => api.get('/transactions/imports/list').then(r => r.data),
  deleteImport: (importId: number) =>
    api.delete(`/transactions/import/${importId}`).then(r => r.data),
  exportCsvUrl: (params?: { account?: string; year?: number; month?: number; status?: string }) => {
    const q = new URLSearchParams()
    if (params?.account) q.set('account', params.account)
    if (params?.year) q.set('year', String(params.year))
    if (params?.month) q.set('month', String(params.month))
    if (params?.status) q.set('status', params.status)
    const base = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api'
    return `${base}/transactions/export?${q.toString()}`
  },
}

// Upload API
export const uploadApi = {
  upload: (file: File, account: string) => {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('account', account)
    return api.post('/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    }).then(r => r.data)
  }
}

// Reconciliation API
export const reconciliationApi = {
  getPending: (params?: { account?: string; year?: number; month?: number }) => {
    // Strip undefined values so they don't get sent as empty query params
    const clean = Object.fromEntries(
      Object.entries(params ?? {}).filter(([, v]) => v !== undefined)
    )
    return api.get('/reconciliation/pending', { params: clean }).then(r => r.data)
  },
  getActuals: (year: number, month: number) =>
    api.get(`/reconciliation/actuals/${year}/${month}`).then(r => r.data),
  getCategoryTransactions: (categoryId: number, year: number, month: number) =>
    api.get(`/reconciliation/category/${categoryId}/transactions`, { params: { year, month } }).then(r => r.data),
  match: (transactionId: number, categoryId: number | null, status: string, notes?: string) =>
    api.post('/reconciliation/match', { transactionId, categoryId, status, notes }).then(r => r.data),
  bulkMatch: (transactionIds: number[], categoryId: number | null, status: string) =>
    api.post('/reconciliation/bulk-match', { transactionIds, categoryId, status }).then(r => r.data),
  getTransferCandidates: (transactionId: number) =>
    api.get('/reconciliation/transfer-candidates', { params: { transactionId } }).then(r => r.data as import('../types').Transaction[]),
  markTransfer: (fromTransactionId: number, toTransactionId: number, notes?: string) =>
    api.post('/reconciliation/transfer', { fromTransactionId, toTransactionId, notes }).then(r => r.data),
  autoDetectTransfers: () =>
    api.post('/reconciliation/auto-detect-transfers', {}).then(r => r.data as { matched: number }),
}

// Rules API
export const rulesApi = {
  list: () => api.get('/rules').then(r => r.data),
  create: (data: {
    pattern: string
    patternType: string
    amountMin?: number | null
    amountMax?: number | null
    categoryName: string
    account: string
    priority?: number
  }) => api.post('/rules', data).then(r => r.data),
  delete: (id: number) => api.delete(`/rules/${id}`).then(r => r.data),
  update: (id: number, data: {
    pattern?: string
    patternType?: string
    amountMin?: number | null
    amountMax?: number | null
    categoryName?: string
    account?: string
    priority?: number
  }) => api.patch(`/rules/${id}`, data).then(r => r.data),
  /** Re-run all active rules against unmatched transactions. Returns { matched, unchanged }. */
  apply: (account?: string) => api.post('/rules/apply', { account }).then(r => r.data as { matched: number; unchanged: number }),
  /** Re-run all active rules against already-matched transactions and update category if it changed. Returns { updated, unchanged }. */
  reapplyMatched: (account?: string) => api.post('/rules/reapply-matched', { account }).then(r => r.data as { updated: number; unchanged: number }),
}

// Category API (rename / delete)
export const categoryApi = {
  rename: (id: number, name: string, comment?: string) =>
    api.patch(`/budget/category/${id}`, { name, comment }).then(r => r.data),
  delete: (id: number) =>
    api.delete(`/budget/category/${id}`).then(r => r.data),
}

// Brands / Logo API
export const BRANDFETCH_CLIENT_ID = '1idueq6LlmbpAVClH2Q'

/** Stable Brandfetch CDN URL for use in <img> tags (browser hotlink-safe) */
export function brandfetchUrl(domain: string, size = 80): string {
  return `https://cdn.brandfetch.io/${domain}/w/${size}/h/${size}/theme/dark/fallback/lettermark?c=${BRANDFETCH_CLIENT_ID}`
}

export const brandsApi = {
  lookup: (q: string) => api.get('/brands/lookup', { params: { q } }).then(r => r.data as { iconUrl: string; domain: string }),
  bulkLookup: (queries: string[]) => api.post('/brands/bulk-lookup', { queries }).then(r => r.data as Record<string, { iconUrl: string; domain: string } | null>),
}

// App Settings API
export const settingsApi = {
  getAkahu: () =>
    api.get('/settings/akahu').then(r => r.data as import('../types').AkahuSettings),
  saveAkahu: (appToken: string, userToken: string) =>
    api.post('/settings/akahu', { appToken, userToken }).then(r => r.data as { success: boolean; error?: string; accountCount?: number }),
  testAkahu: () =>
    api.post('/settings/akahu/test', {}).then(r => r.data as { success: boolean; error?: string; accountCount?: number }),
  getSyncSchedule: () =>
    api.get('/settings/sync-schedule').then(r => r.data as import('../types').SyncSchedule),
  saveSyncSchedule: (enabled: boolean, hour: number) =>
    api.post('/settings/sync-schedule', { enabled, hour }).then(r => r.data),
}

// Akahu API
export const akahuApi = {
  status: () =>
    api.get('/akahu/status').then(r => r.data as { configured: boolean }),
  accounts: () =>
    api.get('/akahu/accounts').then(r => r.data as { configured: boolean; accounts: import('../types').AkahuAccount[] }),
  mapAccount: (akahuId: string, budgetAccount: string | null) =>
    api.post(`/akahu/accounts/${akahuId}/map`, { budgetAccount }).then(r => r.data),
  sync: (accountId?: string) =>
    // The server asks each bank to refresh and waits for fresh data (up to
    // ~60s) before importing, so this outlives the default 30s timeout.
    api.post('/akahu/sync', { accountId }, { timeout: 150_000 })
      .then(r => r.data as import('../types').AkahuSyncResult),
}

// Accounts API
export const accountsApi = {
  list: () => api.get('/accounts').then(r => r.data as import('../types').Account[]),
  create: (data: import('../types').Account) => api.post('/accounts', data).then(r => r.data as import('../types').Account),
  update: (id: string, data: Partial<import('../types').Account>) => api.patch(`/accounts/${id}`, data).then(r => r.data as import('../types').Account),
  delete: (id: string) => api.delete(`/accounts/${id}`).then(r => r.data),
}

// Auth API
export const authApi = {
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post('/auth/change-password', { currentPassword, newPassword }).then(r => r.data as { ok: boolean }),
}

// Insights API
export const insightsApi = {
  getSpending: (year: number, account?: string, categoryId?: number) =>
    api.get('/insights/spending', { params: { year, account, categoryId } }).then(r => r.data),
  getVendors: (year: number, params?: { account?: string; categoryId?: number; month?: number }) =>
    api.get('/insights/vendors', { params: { year, ...params } }).then(r => r.data),
}

// Subscriptions API
export const subscriptionApi = {
  list: () => api.get('/subscriptions').then(r => r.data),
  create: (data: Record<string, unknown>) =>
    api.post('/subscriptions', data).then(r => r.data),
  update: (id: number, data: Record<string, unknown>) =>
    api.patch(`/subscriptions/${id}`, data).then(r => r.data),
  delete: (id: number) =>
    api.delete(`/subscriptions/${id}`).then(r => r.data),
  detect: () =>
    api.post('/subscriptions/detect', {}).then(r => r.data),
}

// Goals API
export const goalsApi = {
  list: () => api.get('/goals').then(r => r.data),
  create: (data: Record<string, unknown>) => api.post('/goals', data).then(r => r.data),
  update: (id: number, data: Record<string, unknown>) => api.patch(`/goals/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/goals/${id}`).then(r => r.data),
}

// Assets API
export const assetsApi = {
  netWorth: () => api.get('/assets/net-worth').then(r => r.data),
  list: () => api.get('/assets').then(r => r.data),
  create: (data: Record<string, unknown>) => api.post('/assets', data).then(r => r.data),
  update: (id: number, data: Record<string, unknown>) => api.patch(`/assets/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/assets/${id}`).then(r => r.data),
}

// Payees API
export const payeesApi = {
  list: () => api.get('/payees').then(r => r.data),
  create: (data: Record<string, unknown>) => api.post('/payees', data).then(r => r.data),
  update: (id: number, data: Record<string, unknown>) => api.patch(`/payees/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/payees/${id}`).then(r => r.data),
}

// Recurring API
export const recurringApi = {
  list: () => api.get('/recurring').then(r => r.data),
  create: (data: Record<string, unknown>) => api.post('/recurring', data).then(r => r.data),
  update: (id: number, data: Record<string, unknown>) => api.patch(`/recurring/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/recurring/${id}`).then(r => r.data),
}

export const passkeysApi = {
  list: () => api.get('/passkeys').then(r => r.data),
  registerOptions: () => api.post('/passkeys/register-options').then(r => r.data),
  registerVerify: (data: Record<string, unknown>) => api.post('/passkeys/register-verify', data).then(r => r.data),
  delete: (id: string) => api.delete(`/passkeys/${id}`).then(r => r.data),
}

// First-run setup + onboarding wizard
export const setupApi = {
  status: () =>
    api.get('/setup/status').then(r => r.data as { needsOwner: boolean }),
  createOwner: (data: { setupCode: string; name: string; email: string; password: string }) =>
    api.post('/setup/owner', data).then(r => r.data as { ok: boolean }),
  onboarding: () =>
    api.get('/setup/onboarding').then(r => r.data as { complete: boolean; householdName: string }),
  accountTemplates: () =>
    api.get('/setup/account-templates').then(r => r.data as import('../types').Account[]),
  saveAccounts: (accounts: import('../types').Account[]) =>
    api.put('/setup/accounts', { accounts }).then(r => r.data as import('../types').Account[]),
  createCategories: (year: number, categories: { account: string; name: string; monthly?: number | null }[]) =>
    api.post('/setup/categories', { year, categories }).then(r => r.data as { created: number }),
  complete: (householdName: string) =>
    api.post('/setup/complete', { householdName }).then(r => r.data),
  setHousehold: (householdName: string) =>
    api.put('/setup/household', { householdName }).then(r => r.data as { householdName: string }),
}

export const membersApi = {
  list: () => api.get('/setup/members').then(r => r.data as { id: string; name: string; email: string; createdAt: string; isYou: boolean }[]),
  add: (data: { name: string; email: string; password: string }) => api.post('/setup/members', data).then(r => r.data),
  remove: (id: string) => api.delete(`/setup/members/${id}`).then(r => r.data),
}
