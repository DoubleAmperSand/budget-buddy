import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { accountsApi } from '@/lib/api'
import { DEFAULT_ACCOUNTS, buildAccountLabels, buildAccountBadge, buildAccountColors } from '@/lib/utils'
import type { Account } from '@/types'

export function useAccounts() {
  return useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: accountsApi.list,
    staleTime: 5 * 60_000,
    placeholderData: DEFAULT_ACCOUNTS,
  })
}

/** Label / badge / colour lookups keyed by account id, from the live list. */
export function useAccountLookups() {
  const { data: accounts = DEFAULT_ACCOUNTS } = useAccounts()
  return useMemo(() => ({
    accounts,
    labels: buildAccountLabels(accounts),
    badge:  buildAccountBadge(accounts),
    colors: buildAccountColors(accounts),
  }), [accounts])
}
