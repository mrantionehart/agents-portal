import type { NextResponse } from 'next/server'

// Opening a setup link only parks its token in this cookie. Nothing is used up
// until the agent submits a password, so email scanners, link previews and
// repeated opens are harmless. Page scripts cannot read it.
export const SETUP_COOKIE = 'ap-setup-token'
export const SETUP_PAGE = '/reset-password?setup=1'
export type SetupType = 'recovery' | 'invite'
const TOKEN = /^[A-Za-z0-9_-]{16,256}$/

export const isSetupType = (t: string | null): t is SetupType => t === 'recovery' || t === 'invite'
export const isSetupToken = (t: string | null): t is string => !!t && TOKEN.test(t)

export function holdSetupToken(res: NextResponse, type: SetupType, token: string) {
  res.cookies.set(SETUP_COOKIE, `${type}.${token}`, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/setup-password', maxAge: 3600,
  })
}

export function dropSetupToken(res: NextResponse) {
  res.cookies.set(SETUP_COOKIE, '', { httpOnly: true, path: '/api/setup-password', maxAge: 0 })
}

export function readSetupToken(value: string | undefined): { type: SetupType; token_hash: string } | null {
  const i = value?.indexOf('.') ?? -1
  if (!value || i < 0) return null
  const type = value.slice(0, i), token_hash = value.slice(i + 1)
  return isSetupType(type) && isSetupToken(token_hash) ? { type, token_hash } : null
}
