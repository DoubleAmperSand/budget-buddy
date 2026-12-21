import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { maskValue } from './privacyStore'
import type { Account } from '@/types'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Both formatters honour privacy mode directly, so every existing call site —
// including chart-library callbacks that can't use hooks — masks automatically.
export function formatCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return '—'
  return maskValue(new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount))
}

/** Unmasked formatting — for CSV exports and other non-display output. */
export function formatCurrencyRaw(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return '—'
  return new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

export function formatCurrencyCompact(amount: number): string {
  if (Math.abs(amount) >= 1000) {
    return maskValue(new Intl.NumberFormat('en-NZ', {
      style: 'currency',
      currency: 'NZD',
      notation: 'compact',
      minimumFractionDigits: 1,
    }).format(amount))
  }
  return formatCurrency(amount)
}

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]

export const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
]

// Color palette — all Tailwind class strings written in full so they are not purged
export const COLOR_PALETTE: Record<string, { hex: string; badge: string; bg: string; border: string; tab: string }> = {
  blue:    { hex: '#3b82f6', badge: 'bg-blue-100 text-blue-700',     bg: 'bg-blue-50 border-blue-200',     border: 'border-l-blue-400',    tab: 'data-[active=true]:border-blue-500 data-[active=true]:text-blue-700 data-[active=true]:bg-blue-50' },
  indigo:  { hex: '#6366f1', badge: 'bg-indigo-100 text-indigo-700', bg: 'bg-indigo-50 border-indigo-200', border: 'border-l-indigo-400',  tab: 'data-[active=true]:border-indigo-500 data-[active=true]:text-indigo-700 data-[active=true]:bg-indigo-50' },
  emerald: { hex: '#10b981', badge: 'bg-emerald-100 text-emerald-700', bg: 'bg-emerald-50 border-emerald-200', border: 'border-l-emerald-400', tab: 'data-[active=true]:border-emerald-500 data-[active=true]:text-emerald-700 data-[active=true]:bg-emerald-50' },
  amber:   { hex: '#f59e0b', badge: 'bg-amber-100 text-amber-700',   bg: 'bg-amber-50 border-amber-200',   border: 'border-l-amber-400',   tab: 'data-[active=true]:border-amber-500 data-[active=true]:text-amber-700 data-[active=true]:bg-amber-50' },
  purple:  { hex: '#8b5cf6', badge: 'bg-purple-100 text-purple-700', bg: 'bg-purple-50 border-purple-200', border: 'border-l-purple-400',  tab: 'data-[active=true]:border-purple-500 data-[active=true]:text-purple-700 data-[active=true]:bg-purple-50' },
  pink:    { hex: '#ec4899', badge: 'bg-pink-100 text-pink-700',     bg: 'bg-pink-50 border-pink-200',     border: 'border-l-pink-400',    tab: 'data-[active=true]:border-pink-500 data-[active=true]:text-pink-700 data-[active=true]:bg-pink-50' },
  teal:    { hex: '#14b8a6', badge: 'bg-teal-100 text-teal-700',     bg: 'bg-teal-50 border-teal-200',     border: 'border-l-teal-400',    tab: 'data-[active=true]:border-teal-500 data-[active=true]:text-teal-700 data-[active=true]:bg-teal-50' },
  orange:  { hex: '#f97316', badge: 'bg-orange-100 text-orange-700', bg: 'bg-orange-50 border-orange-200', border: 'border-l-orange-400',  tab: 'data-[active=true]:border-orange-500 data-[active=true]:text-orange-700 data-[active=true]:bg-orange-50' },
  rose:    { hex: '#f43f5e', badge: 'bg-rose-100 text-rose-700',     bg: 'bg-rose-50 border-rose-200',     border: 'border-l-rose-400',    tab: 'data-[active=true]:border-rose-500 data-[active=true]:text-rose-700 data-[active=true]:bg-rose-50' },
  cyan:    { hex: '#06b6d4', badge: 'bg-cyan-100 text-cyan-700',     bg: 'bg-cyan-50 border-cyan-200',     border: 'border-l-cyan-400',    tab: 'data-[active=true]:border-cyan-500 data-[active=true]:text-cyan-700 data-[active=true]:bg-cyan-50' },
}

// Fallback shown only until the real list loads from /api/accounts (each
// household's accounts live in its own database). Mirrors the backend default.
export const DEFAULT_ACCOUNTS: Account[] = [
  { id: 'income',      label: 'Income',      color: 'blue',    accountType: 'income'      },
  { id: 'everyday',    label: 'Everyday',    color: 'indigo',  accountType: 'transaction' },
  { id: 'bills',       label: 'Bills',       color: 'emerald', accountType: 'transaction' },
  { id: 'credit_card', label: 'Credit card', color: 'amber',   accountType: 'transaction' },
  { id: 'savings',     label: 'Savings',     color: 'purple',  accountType: 'savings'     },
]

// Dynamic helpers — build lookup records from a live accounts list
export function buildAccountLabels(accounts: Account[]): Record<string, string> {
  return Object.fromEntries(accounts.map(a => [a.id, a.label]))
}

export function buildAccountColors(accounts: Account[]): Record<string, string> {
  return Object.fromEntries(accounts.map(a => [a.id, COLOR_PALETTE[a.color]?.hex ?? '#3b82f6']))
}

export function buildAccountBadge(accounts: Account[]): Record<string, string> {
  return Object.fromEntries(accounts.map(a => [a.id, COLOR_PALETTE[a.color]?.badge ?? 'bg-blue-100 text-blue-700']))
}

export function buildAccountBg(accounts: Account[]): Record<string, string> {
  return Object.fromEntries(accounts.map(a => [a.id, COLOR_PALETTE[a.color]?.bg ?? 'bg-blue-50 border-blue-200']))
}

export function buildAccountBorder(accounts: Account[]): Record<string, string> {
  return Object.fromEntries(accounts.map(a => [a.id, COLOR_PALETTE[a.color]?.border ?? 'border-l-blue-400']))
}

/** Accounts whose budget lines are money coming in. */
export function isIncome(a: Account): boolean {
  return a.accountType === 'income'
}

/** Accounts whose budget lines are money going out (incl. planned savings transfers). */
export function isOutgoing(a: Account): boolean {
  return a.accountType !== 'income'
}

export function getVarianceColor(budget: number, actual: number): string {
  if (actual === 0) return 'text-muted-foreground'
  const pct = ((actual - budget) / budget) * 100
  if (pct > 10) return 'text-red-600'
  if (pct > 0) return 'text-amber-600'
  return 'text-emerald-600'
}

export function getProgressColor(pct: number): string {
  if (pct >= 100) return 'bg-red-500'
  if (pct >= 85) return 'bg-amber-500'
  return 'bg-emerald-500'
}
