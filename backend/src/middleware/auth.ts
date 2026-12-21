import { Request, Response, NextFunction } from 'express'
import { fromNodeHeaders } from 'better-auth/node'
import { auth } from '../auth'

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
    // Check the database every time, not the 5-minute cookie cache, so a
    // removed member or revoked session loses access immediately.
    query: { disableCookieCache: true },
  })

  if (!session) return res.status(401).json({ error: 'Not authenticated' })

  // Attach user/session to request for downstream use if needed
  ;(req as Request & { user: typeof session.user; session: typeof session.session }).user = session.user
  ;(req as Request & { user: typeof session.user; session: typeof session.session }).session = session.session

  next()
}
