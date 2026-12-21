import {
  LayoutDashboard, TableProperties, ArrowUpDown, TrendingUp, CreditCard,
  BarChart2, Scale, PiggyBank, Target, Landmark, Users, Repeat, Workflow,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  exact?: boolean
}

// Single definition shared by the desktop sidebar and the mobile tab bar.
// Settings is deliberately excluded — it lives in each shell's utility strip.
export const NAV_ITEMS: NavItem[] = [
  { to: '/',              label: 'Dashboard',     icon: LayoutDashboard, exact: true },
  { to: '/budget',        label: 'Budget',        icon: TableProperties },
  { to: '/transactions',  label: 'Transactions',  icon: ArrowUpDown },
  { to: '/reconcile',     label: 'Reconcile',     icon: TrendingUp },
  { to: '/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { to: '/insights',      label: 'Insights',      icon: BarChart2 },
  { to: '/profit-loss',   label: 'Profit & Loss', icon: Scale },
  { to: '/savings',       label: 'Savings',       icon: PiggyBank },
  { to: '/goals',         label: 'Goals',         icon: Target },
  { to: '/net-worth',     label: 'Net Worth',     icon: Landmark },
  { to: '/money-map',     label: 'Money Map',     icon: Workflow },
  { to: '/payees',        label: 'Payees',        icon: Users },
  { to: '/recurring',     label: 'Recurring',     icon: Repeat },
]

// The four destinations that earn a permanent slot in the mobile tab bar —
// the day-to-day screens. Everything else sits behind "More".
export const MOBILE_PRIMARY_COUNT = 4
export const MOBILE_PRIMARY = NAV_ITEMS.slice(0, MOBILE_PRIMARY_COUNT)
export const MOBILE_SECONDARY = NAV_ITEMS.slice(MOBILE_PRIMARY_COUNT)
