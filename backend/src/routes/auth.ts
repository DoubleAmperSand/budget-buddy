import { PrismaClient } from '@prisma/client'
import { auth } from '../auth'

const prisma = new PrismaClient()

// ── Optional: create the first user from env vars ─────────────────────────────
// For unattended installs. Normally the first account is created in the
// browser with the setup code (routes/setup.ts), so this is a no-op.
export async function ensureAdminUser() {
  const email = process.env.AUTH_EMAIL || ''
  const password = process.env.AUTH_PASSWORD || ''
  if (!email || !password) return

  if ((await prisma.user.count()) > 0) return // already set up

  try {
    await auth.api.signUpEmail({
      body: { email, password, name: process.env.AUTH_NAME || 'Owner' },
    })
    console.log(`[Auth] Admin user created: ${email}`)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[Auth] Failed to create admin user:', msg)
  }
}

