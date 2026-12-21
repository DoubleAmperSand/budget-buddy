import { createAuthClient } from 'better-auth/react'
import { twoFactorClient } from 'better-auth/client/plugins'

// Use current window origin so requests go through Vite's /api proxy —
// avoids cross-origin issues when accessing via a tunnel or non-localhost URL.
export const authClient = createAuthClient({
  baseURL: typeof window !== 'undefined' ? window.location.origin : (import.meta.env.VITE_API_URL ?? 'http://localhost:3001'),
  plugins: [twoFactorClient()],
})

export const {
  signIn,
  signOut,
  signUp,
  useSession,
  twoFactor,
} = authClient
