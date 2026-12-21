import { Router, Request, Response } from 'express'
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server'
import type {
  AuthenticatorTransport,
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from '@simplewebauthn/server/script/types'
import { PrismaClient } from '@prisma/client'
import { fromNodeHeaders } from 'better-auth/node'
import { auth } from '../auth'
import { createHmac } from 'crypto'

const prisma = new PrismaClient()
export const passkeysRouter = Router()

const RP_NAME = 'Budget Manager'
const RP_ID = process.env.RP_ID || 'localhost'
const ORIGIN = process.env.FRONTEND_URL || `https://${RP_ID}`

// In-memory challenge store with 5-minute TTL (single-process app)
const challenges = new Map<string, { challenge: string; expiresAt: number }>()

function storeChallenge(userId: string, challenge: string) {
  challenges.set(userId, { challenge, expiresAt: Date.now() + 5 * 60 * 1000 })
}

function consumeChallenge(userId: string): string | null {
  const entry = challenges.get(userId)
  if (!entry) return null
  challenges.delete(userId)
  if (Date.now() > entry.expiresAt) return null
  return entry.challenge
}

// ─── Registration ─────────────────────────────────────────────────────────────

passkeysRouter.post('/register-options', async (req: Request, res: Response) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
  if (!session) return res.status(401).json({ error: 'Not authenticated' })

  const user = session.user
  const existingPasskeys = await prisma.passkey.findMany({ where: { userId: user.id } })

  const excludeCredentials = existingPasskeys.map(p => ({
    id: p.credentialId,
    transports: p.transports
      ? (JSON.parse(p.transports) as AuthenticatorTransport[])
      : undefined,
  }))

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: RP_ID,
    userName: user.email,
    userDisplayName: user.name || user.email,
    attestationType: 'none',
    excludeCredentials,
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
  })

  storeChallenge(user.id, options.challenge)
  res.json(options)
})

passkeysRouter.post('/register-verify', async (req: Request, res: Response) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
  if (!session) return res.status(401).json({ error: 'Not authenticated' })

  const user = session.user
  const expectedChallenge = consumeChallenge(user.id)
  if (!expectedChallenge) return res.status(400).json({ error: 'Challenge expired — try again' })

  const body: RegistrationResponseJSON & { name?: string } = req.body

  let verification
  try {
    verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
    })
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message })
  }

  if (!verification.verified || !verification.registrationInfo) {
    return res.status(400).json({ error: 'Verification failed' })
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo

  await prisma.passkey.create({
    data: {
      userId: user.id,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey),
      counter: credential.counter,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      transports: body.response.transports ? JSON.stringify(body.response.transports) : null,
      name: body.name?.trim() || null,
    },
  })

  res.json({ verified: true })
})

// ─── Authentication ───────────────────────────────────────────────────────────

// Public — called before user is logged in
passkeysRouter.post('/authenticate-options', async (req: Request, res: Response) => {
  const options = await generateAuthenticationOptions({
    rpID: RP_ID,
    userVerification: 'preferred',
    // No allowCredentials — browser discovers resident keys automatically
  })

  // Use 'anon' key since we don't know the user yet
  storeChallenge('anon', options.challenge)
  res.json(options)
})

// Public — verifies assertion, creates Better Auth session, sets cookie
passkeysRouter.post('/authenticate-verify', async (req: Request, res: Response) => {
  const body: AuthenticationResponseJSON = req.body

  const expectedChallenge = consumeChallenge('anon')
  if (!expectedChallenge) return res.status(400).json({ error: 'Challenge expired — try again' })

  // Look up the passkey by credential ID
  const passkey = await prisma.passkey.findUnique({ where: { credentialId: body.id } })
  if (!passkey) return res.status(400).json({ error: 'Passkey not found' })

  let verification
  try {
    verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: Number(passkey.counter),
        transports: passkey.transports
          ? (JSON.parse(passkey.transports) as AuthenticatorTransport[])
          : undefined,
      },
    })
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message })
  }

  if (!verification.verified) return res.status(400).json({ error: 'Verification failed' })

  // Update counter + lastUsedAt
  await prisma.passkey.update({
    where: { id: passkey.id },
    data: {
      counter: verification.authenticationInfo.newCounter,
      lastUsedAt: new Date(),
    },
  })

  // Hand off to Better Auth for the session so it's indistinguishable from a
  // password login: same id/token generation, same expiry, same cookie.
  //
  // The cookie has two properties that are easy to get wrong by hand, and
  // getting either wrong makes Better Auth silently ignore it (the user
  // verifies their passkey, reloads, and is still logged out):
  //   - name: prefixed with "__Secure-" whenever the base URL is https
  //   - value: signed as `${token}.${base64(HMAC-SHA256(secret, token))}` —
  //     getSession() reads it with getSignedCookie(), never the raw token
  // So both come from Better Auth's own runtime context rather than constants.
  const authCtx = await auth.$context
  const session = await authCtx.internalAdapter.createSession(passkey.userId)
  const signature = createHmac('sha256', authCtx.secret).update(session.token).digest('base64')
  const { name, attributes } = authCtx.authCookies.sessionToken

  res.cookie(name, `${session.token}.${signature}`, {
    ...attributes,
    // Better Auth's type allows "Lax"/"Strict"/"None"; Express's wants lowercase
    sameSite: attributes.sameSite
      ? (attributes.sameSite.toLowerCase() as 'lax' | 'strict' | 'none')
      : undefined,
    // Better Auth expresses maxAge in seconds; Express wants milliseconds
    maxAge: attributes.maxAge !== undefined ? attributes.maxAge * 1000 : undefined,
  })

  res.json({ verified: true })
})

// ─── Passkey management (authenticated) ───────────────────────────────────────

passkeysRouter.get('/', async (req: Request, res: Response) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
  if (!session) return res.status(401).json({ error: 'Not authenticated' })

  const passkeys = await prisma.passkey.findMany({
    where: { userId: session.user.id },
    select: { id: true, name: true, deviceType: true, backedUp: true, createdAt: true, lastUsedAt: true },
    orderBy: { createdAt: 'desc' },
  })

  res.json(passkeys)
})

passkeysRouter.delete('/:id', async (req: Request, res: Response) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
  if (!session) return res.status(401).json({ error: 'Not authenticated' })

  const passkeyId = String(req.params.id)
  const passkey = await prisma.passkey.findFirst({
    where: { id: passkeyId, userId: session.user.id },
  })
  if (!passkey) return res.status(404).json({ error: 'Passkey not found' })

  await prisma.passkey.delete({ where: { id: passkeyId } })
  res.json({ ok: true })
})
