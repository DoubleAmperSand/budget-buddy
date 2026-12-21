// Module-level privacy flag.
//
// formatCurrency() is called from ~100 sites, many inside chart-library
// callbacks (e.g. `formatter={v => formatCurrency(v)}`) where React hooks
// cannot be used. Keeping the flag in a plain module lets the formatters
// themselves honour privacy mode without every call site needing a hook.
//
// PrivacyProvider owns the React state and mirrors it here during render,
// so the store is always up to date before any child renders.

export const MASK = '••••'

export const PRIVACY_STORAGE_KEY = 'budget:privacy'

let isPrivate = false

export function setPrivateFlag(value: boolean) {
  isPrivate = value
}

export function getPrivateFlag(): boolean {
  return isPrivate
}

/** Replace a formatted value with the mask when privacy mode is on. */
export function maskValue(value: string): string {
  return isPrivate ? MASK : value
}

/** Read the persisted preference. Safe against SSR and disabled storage. */
export function readStoredPrivacy(): boolean {
  try {
    return localStorage.getItem(PRIVACY_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export function writeStoredPrivacy(value: boolean) {
  try {
    localStorage.setItem(PRIVACY_STORAGE_KEY, String(value))
  } catch {
    // storage unavailable (private browsing / quota) — privacy still works
    // for this session, it just won't persist
  }
}
