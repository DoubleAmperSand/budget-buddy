import { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react'
import {
  MASK,
  setPrivateFlag,
  maskValue,
  readStoredPrivacy,
  writeStoredPrivacy,
} from '@/lib/privacyStore'

interface PrivacyContextValue {
  private: boolean
  toggle: () => void
  mask: (value: string) => string
}

const PrivacyContext = createContext<PrivacyContextValue | null>(null)

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [isPrivate, setIsPrivate] = useState(readStoredPrivacy)

  // Mirror state into the module store during render. Children render after
  // the provider, so formatCurrency() sees the new value in the same pass that
  // flips the state — no one-render lag. Idempotent, so re-running is safe.
  setPrivateFlag(isPrivate)

  const toggle = useCallback(() => setIsPrivate(prev => !prev), [])

  useEffect(() => { writeStoredPrivacy(isPrivate) }, [isPrivate])

  return (
    <PrivacyContext.Provider value={{ private: isPrivate, toggle, mask: maskValue }}>
      {children}
    </PrivacyContext.Provider>
  )
}

export function usePrivacy() {
  const ctx = useContext(PrivacyContext)
  if (!ctx) throw new Error('usePrivacy must be used within PrivacyProvider')
  return ctx
}

export { MASK }
