import { useState, FormEvent } from 'react'
import { DollarSign, Lock, Eye, EyeOff, Mail, Fingerprint } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { startAuthentication } from '@simplewebauthn/browser'

export function LoginPage() {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [passkeyLoading, setPasskeyLoading] = useState(false)

  async function handlePasskey() {
    setError('')
    setPasskeyLoading(true)
    try {
      const optRes = await fetch('/api/passkeys/authenticate-options', { method: 'POST' })
      if (!optRes.ok) throw new Error('Could not get passkey options')
      const options = await optRes.json()

      const assertion = await startAuthentication({ optionsJSON: options })

      const verRes = await fetch('/api/passkeys/authenticate-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(assertion),
        credentials: 'include',
      })
      if (!verRes.ok) {
        const body = await verRes.json().catch(() => ({}))
        throw new Error(body.error || 'Passkey verification failed')
      }
      // Session cookie is set by the server — reload to pick it up
      window.location.reload()
    } catch (err: unknown) {
      const msg = (err as Error)?.message || ''
      // User cancelled the passkey prompt — don't show error
      if (!msg.includes('cancelled') && !msg.includes('abort') && !msg.includes('NotAllowed')) {
        setError(msg || 'Passkey sign-in failed')
      }
    } finally {
      setPasskeyLoading(false)
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(email, password, remember)
    } catch (err) {
      setError((err as Error).message || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary flex items-center justify-center shadow-md mb-4">
            <DollarSign className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-xl font-semibold text-foreground">Budget Manager</h1>
          <p className="text-sm text-muted-foreground mt-1">Family Finance Hub</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl border border-border shadow-sm p-6">
          <h2 className="text-base font-semibold text-foreground mb-5">Sign in</h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-1.5">Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-border text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors"
                  placeholder="you@example.com"
                  autoFocus
                  required
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-1.5">Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-border text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors"
                  placeholder="Enter password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember me */}
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <div className="relative">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={e => setRemember(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 rounded-full bg-muted peer-checked:bg-primary transition-colors" />
                <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
              </div>
              <span className="text-sm text-foreground">Keep me signed in</span>
            </label>

            {/* Error */}
            {error && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-primary text-white text-sm font-medium rounded-lg hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          {/* Divider */}
          <div className="flex items-center gap-3 my-4">
            <div className="flex-1 h-px bg-border" />
            <span className="text-xs text-muted-foreground">or</span>
            <div className="flex-1 h-px bg-border" />
          </div>

          {/* Passkey */}
          <button
            type="button"
            onClick={handlePasskey}
            disabled={passkeyLoading}
            className="w-full flex items-center justify-center gap-2 py-2.5 border border-border text-sm font-medium rounded-lg hover:bg-muted transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <Fingerprint className="w-4 h-4" />
            {passkeyLoading ? 'Waiting for passkey…' : 'Sign in with passkey'}
          </button>
        </div>

      </div>
    </div>
  )
}
