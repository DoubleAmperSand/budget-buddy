export type AccountType = 'income' | 'transaction' | 'budget' | 'savings'

export interface Account {
  id: string
  label: string
  color: string
  accountType: AccountType
}

export interface BudgetYear {
  id: number
  year: number
  categories: BudgetCategory[]
}

export interface BudgetCategory {
  id: number
  name: string
  account: string
  displayOrder: number
  comment: string | null
  isActive: boolean
  yearId: number
  entries: BudgetEntry[]
}

export interface BudgetEntry {
  id: number
  categoryId: number
  month: number
  amount: number | null
}

export interface TransactionImport {
  id: number
  filename: string
  account: string
  fileFormat: string
  importedAt: string
  _count?: { transactions: number }
}

export interface Transaction {
  id: number
  date: string
  amount: number
  description: string
  reference: string | null
  memo: string | null
  account: string
  /** Not yet settled at the bank — may still change or disappear. */
  pending?: boolean
  importId: number
  import: TransactionImport
  reconciliation: TransactionReconciliation | null
}

export interface TransactionReconciliation {
  id: number
  transactionId: number
  categoryId: number | null
  status: 'matched' | 'unmatched' | 'ignored' | 'transfer'
  notes: string | null
  transferPairId: number | null
  category: BudgetCategory | null
}

export interface CategoryActual {
  categoryId: number
  categoryName: string
  account: string
  total: number
  count: number
}

export interface MonthSummary {
  budget: number
  actual: number
}

export interface YearSummary {
  [account: string]: {
    [month: number]: MonthSummary
  }
}

export interface CategoryRule {
  id: number
  pattern: string
  patternType: string
  amountMin: number | null
  amountMax: number | null
  categoryName: string
  account: string
  priority: number
  isActive: boolean
  createdAt: string
}

export interface UploadResult {
  success: boolean
  importId: number
  imported: number
  duplicates: number
  autoMatched: number
  needsReview: number
}

export interface Subscription {
  id: number
  name: string
  provider: string | null
  domain: string | null
  plan: string | null
  amount: number
  billingCycle: 'monthly' | 'annual'
  billingDay: number | null
  billingMonth: number | null
  account: string | null
  categoryName: string | null
  url: string | null
  isActive: boolean
  notes: string | null
  color: string | null
  autoDetected: boolean
  createdAt: string
  updatedAt: string
  nextRenewal: string | null // computed by backend
}

// App settings types
export interface AkahuSettings {
  appTokenConfigured: boolean
  userTokenConfigured: boolean
  appTokenMasked: string
  userTokenMasked: string
  status: 'connected' | 'disconnected' | 'unconfigured'
  lastConnected: string | null
  lastError: string | null
  accountCount: number | null
}

// Akahu types
export interface SyncSchedule {
  enabled: boolean
  hour: number
  lastRun: string | null
  lastError: string | null
}

export interface AkahuAccount {
  id: string
  name: string
  bankName: string
  formattedAccount: string | null
  type: string | null
  budgetAccount: string | null
  logoUrl: string | null
  balance: number | null
  balanceUpdatedAt: string | null
  lastSyncedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AkahuSyncResult {
  imported: number
  duplicates: number
  autoMatched: number
  needsReview: number
  balancesUpdated: number
  pendingTracked: number
  pendingSettled: number
  refresh: {
    triggered: boolean
    cooldown: boolean
    timedOut: boolean
    waitedMs: number
    stale: { accountId: string; name: string; refreshedAt: string | null }[]
  }
  unmapped: { accountId: string; name: string; bankName: string }[]
  accounts: { accountId: string; name: string; imported: number; duplicates: number; balance?: number }[]
}

// Insights types
export interface CategorySpend {
  categoryId: number
  categoryName: string
  account: string
  budgetByMonth: Record<number, number>
  actualByMonth: Record<number, number>
  totalBudget: number
  totalActual: number
  transactionCount: number
}

export interface VendorTransaction {
  id: number
  date: string
  amount: number
  description: string
  categoryId: number | null
  categoryName: string | null
  account: string
  notes: string | null
}

export interface VendorGroup {
  vendorKey: string
  vendorLabel: string
  totalAmount: number
  transactionCount: number
  avgAmount: number
  categoryId: number | null
  categoryName: string | null
  account: string
  transactions: VendorTransaction[]
}

export interface DetectedSubscription {
  key: string
  description: string
  count: number
  amount: number
  account: string
  categoryName: string | null
  billingCycle: 'monthly' | 'annual'
  billingDay: number | null
  billingMonth: number | null
  confidence: 'high' | 'medium'
}
