import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { setupApi } from '@/lib/api'
import { CreateOwnerPage } from '@/pages/CreateOwnerPage'
import { OnboardingPage } from '@/pages/OnboardingPage'
import { Routes, Route, useLocation, Navigate } from 'react-router-dom'
import { Sidebar } from '@/components/layout/Sidebar'
import { Header } from '@/components/layout/Header'
import { MobileNav } from '@/components/layout/MobileNav'
import { Dashboard } from '@/pages/Dashboard'
import { BudgetPage } from '@/pages/BudgetPage'
import { TransactionsPage } from '@/pages/TransactionsPage'
import { ReconcilePage } from '@/pages/ReconcilePage'
import { SettingsPage } from '@/pages/SettingsPage'
import { SubscriptionsPage } from '@/pages/SubscriptionsPage'
import { InsightsPage } from '@/pages/InsightsPage'
import { ProfitLossPage } from '@/pages/ProfitLossPage'
import { SavingsPage } from '@/pages/SavingsPage'
import { LoginPage } from '@/pages/LoginPage'
import { GoalsPage } from '@/pages/GoalsPage'
import { NetWorthPage } from '@/pages/NetWorthPage'
import { MoneyMapPage } from '@/pages/MoneyMapPage'
import { PayeesPage } from '@/pages/PayeesPage'
import { RecurringPage } from '@/pages/RecurringPage'
import { useAuth } from '@/contexts/AuthContext'
import { usePrivacy } from '@/contexts/PrivacyContext'

const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  '/': { title: 'Dashboard', subtitle: 'Your financial overview at a glance' },
  '/budget': { title: 'Budget', subtitle: 'Manage your monthly budget by account' },
  '/transactions': { title: 'Transactions', subtitle: 'View all imported bank transactions' },
  '/reconcile': { title: 'Reconcile', subtitle: 'Match transactions to budget categories' },
  '/subscriptions': { title: 'Subscriptions', subtitle: 'Track your recurring digital subscriptions' },
  '/insights': { title: 'Insights', subtitle: 'Explore spending by category and vendor' },
  '/profit-loss': { title: 'Profit & Loss', subtitle: 'Income vs expenses — monthly and year-to-date' },
  '/savings': { title: 'Savings & Investments', subtitle: 'Track savings and simulate long-term investment growth' },
  '/goals':     { title: 'Goals',     subtitle: 'Track savings targets and milestones' },
  '/net-worth': { title: 'Net Worth', subtitle: 'Assets, liabilities, and overall financial position' },
  '/money-map': { title: 'Money Map', subtitle: 'Visualise how money flows from accounts to categories' },
  '/payees':    { title: 'Payees',    subtitle: 'Vendor directory for auto-matching transactions' },
  '/recurring': { title: 'Recurring', subtitle: 'Manage recurring income and expenses' },
  '/settings': { title: 'Settings', subtitle: 'General configuration' },
  '/settings/security': { title: 'Settings', subtitle: 'Security & authentication' },
  '/settings/rules': { title: 'Settings', subtitle: 'Auto-match rules' },
  '/settings/accounts': { title: 'Settings', subtitle: 'Bank accounts' },
  '/settings/import': { title: 'Settings', subtitle: 'Import bank statements or sync from Akahu' },
}

function AppShell() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const { checked, authenticated } = useAuth()
  const location = useLocation()

  // Subscribe to privacy mode so toggling it re-renders the whole page tree.
  // App is passed to PrivacyProvider as `children`, so its element reference
  // never changes and React would otherwise bail out of re-rendering it —
  // leaving every formatCurrency() call showing its previous value.
  usePrivacy()

  // Fresh install? (no accounts yet → create the owner with the setup code)
  const setup = useQuery({
    queryKey: ['setup-status'],
    queryFn: setupApi.status,
    enabled: checked && !authenticated,
    staleTime: Infinity,
  })
  // Signed in but the setup wizard hasn't been finished
  const onboarding = useQuery({
    queryKey: ['onboarding'],
    queryFn: setupApi.onboarding,
    enabled: checked && authenticated,
    staleTime: Infinity,
  })

  const spinner = (
    <div className="min-h-screen flex items-center justify-center bg-muted">
      <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  )

  // Spinner while the /auth/me check is in flight
  if (!checked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-muted">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!authenticated) {
    if (setup.isPending) return spinner
    if (setup.data?.needsOwner) return <CreateOwnerPage />
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  if (onboarding.isPending) return spinner
  if (onboarding.data && !onboarding.data.complete) {
    return (
      <Routes>
        <Route path="/welcome" element={<OnboardingPage />} />
        <Route path="*" element={<Navigate to="/welcome" replace />} />
      </Routes>
    )
  }

  const pageInfo = PAGE_TITLES[location.pathname] ?? PAGE_TITLES['/']

  return (
    <div className="app-shell flex overflow-hidden bg-background">
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header
          title={pageInfo.title}
          subtitle={pageInfo.subtitle}
          year={year}
          month={month}
          onYearChange={setYear}
          onMonthChange={setMonth}
        />
        <main className="flex-1 flex overflow-hidden min-h-0">
          <Routes>
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="/welcome" element={<Navigate to="/" replace />} />
            <Route path="/" element={<Dashboard year={year} month={month} />} />
            <Route path="/budget" element={<BudgetPage year={year} month={month} />} />
            <Route path="/transactions" element={<TransactionsPage year={year} month={month} />} />
            <Route path="/import" element={<Navigate to="/settings/import" replace />} />
            <Route path="/reconcile" element={<ReconcilePage year={year} month={month} />} />
            <Route path="/subscriptions" element={<SubscriptionsPage />} />
            <Route path="/insights" element={<InsightsPage year={year} month={month} />} />
            <Route path="/profit-loss" element={<ProfitLossPage year={year} month={month} />} />
            <Route path="/savings" element={<SavingsPage year={year} month={month} />} />
            <Route path="/goals" element={<GoalsPage />} />
            <Route path="/net-worth" element={<NetWorthPage />} />
            <Route path="/money-map" element={<MoneyMapPage year={year} />} />
            <Route path="/payees" element={<PayeesPage />} />
            <Route path="/recurring" element={<RecurringPage />} />
            <Route path="/settings/*" element={<SettingsPage />} />
          </Routes>
        </main>
        <MobileNav />
      </div>
    </div>
  )
}

export default function App() {
  return <AppShell />
}
