import { timingSafeEqual } from 'node:crypto'
import type { RequestHandler } from 'express'

// The hosted demo is a shared sandbox. No reviewer credentials are stored in Git.
export function reviewerAccess(password: string | undefined): RequestHandler {
  if (!password || !password.trim()) {
    throw new Error('Set DEMO_PASSWORD before exposing the demo outside localhost.')
  }
  const expected = Buffer.from('reviewer:' + password, 'utf8')
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.set('X-Robots-Tag', 'noindex, nofollow')
    const encoded = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(req.get('Authorization') ?? '')?.[1]
    const supplied = Buffer.from(encoded ?? '', 'base64')
    if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) {
      return next()
    }
    res.set('WWW-Authenticate', 'Basic realm="Duck Store review", charset="UTF-8"')
    res.status(401).send('Sign in with the reviewer credentials.')
  }
}
