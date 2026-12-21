import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { twoFactor } from 'better-auth/plugins'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: 'sqlite' }),

  secret: process.env.BETTER_AUTH_SECRET || 'budget-app-local-secret-change-in-production',

  trustedOrigins: [
    // Public tunnel / production URL
    ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
    // Local dev origins always trusted
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:3001',
  ],

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    // Allow password changes through the standard API
    autoSignIn: true,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 365,     // 1 year
    updateAge: 60 * 60 * 24,            // refresh token if >1 day old
    cookieCache: { enabled: true, maxAge: 60 * 5 },
  },

  plugins: [
    twoFactor({
      issuer: 'Budget App',
      otpOptions: { digits: 6, period: 30 },
    }),
  ],
})

export type Auth = typeof auth
