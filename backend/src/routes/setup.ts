// First-run setup and onboarding.
//
// A brand-new install has no users. Instead of hard-coding an owner (or leaving
// sign-up open to anyone who can reach the URL), the server prints a one-time
// setup code to its log on boot. Whoever creates the first account must enter
// that code — proving they can see the server's logs, i.e. they installed it.
//
// After the owner signs in, the onboarding wizard (frontend /welcome) walks
// them through naming the household, choosing accounts, connecting the bank
// and starting a budget. Everything it collects is stored in the database —
// nothing about a household lives in the code.
import { Router, Request, Response } from 'express'
import { PrismaClient } from '@prisma/client'
import { randomInt, timingSafeEqual } from 'crypto'
import { z } from 'zod'
import { auth } from '../auth'
import { getSetting, setSetting } from './settings'
import { ACCOUNT_TYPES, DEFAULT_ACCOUNTS, getAccounts, type BankAccount } from './accounts'

const prisma = new PrismaClient()

// ─── Setup code ───────────────────────────────────────────────────────────────

let setupCode: string | null = null

function newSetupCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O/1/I
  const pick = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('')
  return `${pick()}-${pick()}`
}

export async function needsOwner(): Promise<boolean> {
  return (await prisma.user.count()) === 0
}

/** Called on boot (after any env-based admin creation). */
export async function announceSetupCode(): Promise<void> {
  if (!(await needsOwner())) { setupCode = null; return }
  setupCode = process.env.SETUP_CODE?.trim().toUpperCase() || newSetupCode()
  const line = '═'.repeat(58)
  console.log(`\n${line}\n  First-time setup: open the app and enter this code\n\n      ${setupCode}\n\n  (a new code is printed each time the server starts)\n${line}\n`)
}

function codeMatches(input: string): boolean {
  if (!setupCode) return false
  const a = Buffer.from(input.trim().toUpperCase().replace(/\s+/g, ''))
  const b = Buffer.from(setupCode)
  return a.length === b.length && timingSafeEqual(a, b)
}

// ─── Public routes (mounted before requireAuth) ──────────────────────────────

export const setupPublicRouter = Router()

// GET /api/setup/status — does this install still need its first account?
setupPublicRouter.get('/status', async (_req, res) => {
  try {
    res.json({ needsOwner: await needsOwner() })
  } catch {
    res.status(500).json({ error: 'Could not read setup status' })
  }
})

const ownerSchema = z.object({
  setupCode: z.string().min(1),
  name:      z.string().trim().min(1).max(80),
  email:     z.string().trim().toLowerCase().email(),
  password:  z.string().min(10, 'Use at least 10 characters').max(128),
})

// POST /api/setup/owner — create the first account. Only works while the
// install has no users, and only with the code from the server log.
setupPublicRouter.post('/owner', async (req: Request, res: Response) => {
  try {
    if (!(await needsOwner())) {
      return res.status(409).json({ error: 'This app is already set up. Sign in instead.' })
    }
    const parsed = ownerSchema.safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check the form and try again' })
    }
    if (!codeMatches(parsed.data.setupCode)) {
      return res.status(403).json({ error: 'That setup code is wrong. Copy it from the server log (it changes on every restart).' })
    }
    const { name, email, password } = parsed.data
    await auth.api.signUpEmail({ body: { name, email, password } })
    setupCode = null
    console.log(`[Setup] Owner account created (${name})`)
    res.json({ ok: true })
  } catch (err) {
    console.error('[Setup] Failed to create owner:', (err as Error).message)
    res.status(500).json({ error: 'Could not create the account' })
  }
})

// ─── Authenticated routes ─────────────────────────────────────────────────────

export const setupRouter = Router()

/**
 * Onboarding counts as done once the wizard finishes — or, for installs that
 * predate the wizard, as soon as there is real data in the database.
 */
async function onboardingComplete(): Promise<boolean> {
  if ((await getSetting('ONBOARDING_COMPLETE')) === 'true') return true
  const [cats, txs] = await Promise.all([prisma.budgetCategory.count(), prisma.transaction.count()])
  if (cats > 0 || txs > 0) {
    await setSetting('ONBOARDING_COMPLETE', 'true')
    return true
  }
  return false
}

// GET /api/setup/onboarding
setupRouter.get('/onboarding', async (_req, res) => {
  try {
    res.json({
      complete: await onboardingComplete(),
      householdName: (await getSetting('HOUSEHOLD_NAME')) ?? '',
    })
  } catch {
    res.status(500).json({ error: 'Could not read onboarding status' })
  }
})

// GET /api/setup/account-templates — the editable starting list for the wizard
setupRouter.get('/account-templates', async (_req, res) => {
  const stored = await getSetting('BANK_ACCOUNTS')
  res.json(stored ? await getAccounts() : DEFAULT_ACCOUNTS)
})

const accountSchema = z.object({
  id:          z.string().regex(/^[a-z0-9_]+$/, 'Account ids use lowercase letters, numbers and _').max(40),
  label:       z.string().trim().min(1).max(60),
  color:       z.string().min(1).max(20),
  accountType: z.enum(ACCOUNT_TYPES as [BankAccount['accountType'], ...BankAccount['accountType'][]]),
})

// PUT /api/setup/accounts — replace the account list (wizard step 2)
setupRouter.put('/accounts', async (req: Request, res: Response) => {
  try {
    const parsed = z.array(accountSchema).min(1, 'Add at least one account').safeParse(req.body?.accounts)
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid accounts' })
    }
    const accounts = parsed.data
    const ids = new Set(accounts.map(a => a.id))
    if (ids.size !== accounts.length) return res.status(400).json({ error: 'Two accounts have the same name' })

    // Never drop an account that already has data attached.
    const current = await getAccounts()
    for (const old of current) {
      if (ids.has(old.id)) continue
      const [tx, cat] = await Promise.all([
        prisma.transaction.count({ where: { account: old.id } }),
        prisma.budgetCategory.count({ where: { account: old.id } }),
      ])
      if (tx + cat > 0) {
        return res.status(409).json({ error: `"${old.label}" already has transactions or budget lines, so it can't be removed here.` })
      }
    }
    await setSetting('BANK_ACCOUNTS', JSON.stringify(accounts))
    res.json(accounts)
  } catch {
    res.status(500).json({ error: 'Could not save accounts' })
  }
})

const categoriesSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  categories: z.array(z.object({
    account: z.string().min(1),
    name:    z.string().trim().min(1).max(80),
    monthly: z.number().min(0).max(10_000_000).nullable().optional(),
  })).max(300),
})

// POST /api/setup/categories — create starter budget lines (wizard step 4)
setupRouter.post('/categories', async (req: Request, res: Response) => {
  try {
    const parsed = categoriesSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid categories' })
    const { year, categories } = parsed.data
    const valid = new Set((await getAccounts()).map(a => a.id))
    const budgetYear = await prisma.budgetYear.upsert({ where: { year }, update: {}, create: { year } })

    let created = 0
    for (const [i, c] of categories.entries()) {
      if (!valid.has(c.account)) continue
      const exists = await prisma.budgetCategory.findUnique({
        where: { yearId_account_name: { yearId: budgetYear.id, account: c.account, name: c.name } },
      })
      if (exists) continue
      await prisma.budgetCategory.create({
        data: {
          name: c.name, account: c.account, yearId: budgetYear.id, displayOrder: i + 1,
          entries: c.monthly != null
            ? { create: Array.from({ length: 12 }, (_, m) => ({ month: m + 1, amount: c.monthly! })) }
            : undefined,
        },
      })
      created++
    }
    res.json({ created })
  } catch (err) {
    console.error('[Setup] categories:', err)
    res.status(500).json({ error: 'Could not create budget lines' })
  }
})

// POST /api/setup/complete — finish the wizard
setupRouter.post('/complete', async (req: Request, res: Response) => {
  try {
    const name = typeof req.body?.householdName === 'string' ? req.body.householdName.trim().slice(0, 60) : ''
    if (name) await setSetting('HOUSEHOLD_NAME', name)
    await setSetting('ONBOARDING_COMPLETE', 'true')
    res.json({ ok: true })
  } catch {
    res.status(500).json({ error: 'Could not finish setup' })
  }
})

// PUT /api/setup/household — rename the household later (Settings)
setupRouter.put('/household', async (req: Request, res: Response) => {
  const name = typeof req.body?.householdName === 'string' ? req.body.householdName.trim().slice(0, 60) : ''
  await setSetting('HOUSEHOLD_NAME', name)
  res.json({ householdName: name })
})

// ─── Household members ────────────────────────────────────────────────────────
// Everyone signed in sees the same household budget. Open sign-up is disabled,
// so new people are added here by someone who is already a member.

type AuthedRequest = Request & { user?: { id: string } }

setupRouter.get('/members', async (req: AuthedRequest, res: Response) => {
  const users = await prisma.user.findMany({
    select: { id: true, name: true, email: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  })
  res.json(users.map(u => ({ ...u, isYou: u.id === req.user?.id })))
})

const memberSchema = z.object({
  name:     z.string().trim().min(1).max(80),
  email:    z.string().trim().toLowerCase().email(),
  password: z.string().min(10, 'Use at least 10 characters').max(128),
})

setupRouter.post('/members', async (req: Request, res: Response) => {
  const parsed = memberSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check the form' })
  if (await prisma.user.findUnique({ where: { email: parsed.data.email } })) {
    return res.status(409).json({ error: 'Someone with that email is already a member' })
  }
  try {
    await auth.api.signUpEmail({ body: parsed.data })
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Could not add the member' })
  }
})

setupRouter.delete('/members/:id', async (req: AuthedRequest, res: Response) => {
  const id = String(req.params.id)
  if (id === req.user?.id) return res.status(400).json({ error: "You can't remove yourself" })
  await prisma.user.deleteMany({ where: { id } })
  res.json({ ok: true })
})
