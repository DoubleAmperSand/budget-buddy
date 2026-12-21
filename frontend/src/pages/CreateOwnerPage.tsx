import { useState, FormEvent } from 'react'
import { DollarSign, KeyRound, Mail, Lock, User, Eye, EyeOff } from 'lucide-react'
import { setupApi } from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'

const inputCls =
  'w-full pl-9 pr-3 py-2.5 rounded-lg border border-border text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors'

/** First visit to a fresh install: create the owner account with the setup code. */
export function CreateOwnerPage() {
  const { login } = useAuth()
  const [setupCode, setSetupCode] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 10) { setError('Use a password of at least 10 characters.'); return }
    setLoading(true)
    try {
      await setupApi.createOwner({ setupCode, name, email, password })
      await login(email, password, true)
    } catch (err) {
      setError((err as Error).message || 'Could not create the account')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary flex items-center justify-center shadow-md mb-4">
            <DollarSign className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-xl font-semibold text-foreground">Welcome to Budget Manager</h1>
          <p className="text-sm text-muted-foreground mt-1 text-center text-balance">
            Create the first account. You'll be the owner of this household's budget.
          </p>
        </div>

        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-border shadow-sm p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="setup-code" className="block text-sm font-medium text-foreground mb-1.5">Setup code</label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input id="setup-code" value={setupCode} onChange={e => setSetupCode(e.target.value)}
                  className={`${inputCls} font-mono tracking-widest uppercase`} placeholder="XXXX-XXXX"
                  autoComplete="off" autoFocus required />
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">
                Printed in the server log when the app starts (on Unraid: the container's log).
                It proves you're the person who installed it.
              </p>
            </div>

            <div>
              <label htmlFor="owner-name" className="block text-sm font-medium text-foreground mb-1.5">Your name</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input id="owner-name" value={name} onChange={e => setName(e.target.value)}
                  className={inputCls} placeholder="Alex" autoComplete="name" required />
              </div>
            </div>

            <div>
              <label htmlFor="owner-email" className="block text-sm font-medium text-foreground mb-1.5">Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input id="owner-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
                  className={inputCls} placeholder="you@example.com" autoComplete="email" required />
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">Used only to sign in. Nothing is emailed.</p>
            </div>

            <div>
              <label htmlFor="owner-password" className="block text-sm font-medium text-foreground mb-1.5">Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input id="owner-password" type={showPassword ? 'text' : 'password'} value={password}
                  onChange={e => setPassword(e.target.value)} className={`${inputCls} pr-10`}
                  placeholder="At least 10 characters" autoComplete="new-password" minLength={10} required />
                <button type="button" onClick={() => setShowPassword(v => !v)} tabIndex={-1}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>
            )}

            <button type="submit" disabled={loading}
              className="w-full py-2.5 bg-primary text-white text-sm font-medium rounded-lg hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors">
              {loading ? 'Creating account…' : 'Create account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
