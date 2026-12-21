import { createContext, useContext, ReactNode } from 'react'
import { authClient } from '@/lib/authClient'

interface AuthContextValue {
  checked: boolean
  authenticated: boolean
  user: { id: string; name: string; email: string } | null
  login: (email: string, password: string, remember?: boolean) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession()

  async function login(email: string, password: string, remember = false) {
    const result = await authClient.signIn.email({
      email,
      password,
      rememberMe: remember,
    })
    if (result.error) throw new Error(result.error.message || 'Login failed')
  }

  async function logout() {
    await authClient.signOut()
  }

  const value: AuthContextValue = {
    checked: !isPending,
    authenticated: !!session?.user,
    user: session?.user
      ? { id: session.user.id, name: session.user.name, email: session.user.email }
      : null,
    login,
    logout,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
