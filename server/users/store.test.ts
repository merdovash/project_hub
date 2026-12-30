import { describe, expect, it } from 'vitest'
import { toAuthUser } from '../auth/session'
import { parsePermissionChange, roleChangeError } from './store'

describe('roleChangeError', () => {
  const revoke = { permission: 'admin', value: false } as const

  it('forbids removing own admin rights', () => {
    expect(roleChangeError('abc', 'abc', revoke)).not.toBeNull()
    expect(roleChangeError('abc', 'ABC', revoke)).not.toBeNull()
  })

  it('allows changing other users', () => {
    expect(roleChangeError('abc', 'def', revoke)).toBeNull()
    expect(roleChangeError('abc', 'def', { permission: 'can_view_logs', value: true })).toBeNull()
  })
})

describe('permissions', () => {
  it('accepts exactly one known flag', () => {
    expect(parsePermissionChange({ can_view_users: true })).toEqual({ permission: 'can_view_users', value: true })
    expect(parsePermissionChange({ email: true })).toBeNull()
    expect(parsePermissionChange({ admin: 'true' })).toBeNull()
    expect(parsePermissionChange({ admin: true, can_view_logs: true })).toBeNull()
  })

  it('grants each view separately and everything to admins', () => {
    const row = { id: '1', email: 'a@b.c', admin: false, can_view_logs: true, can_view_users: false }
    expect(toAuthUser(row)).toMatchObject({ canViewLogs: true, canViewUsers: false })
    expect(toAuthUser({ ...row, admin: true, can_view_logs: false })).toMatchObject({
      canViewLogs: true,
      canViewUsers: true,
    })
  })
})
