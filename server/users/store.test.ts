import { describe, expect, it } from 'vitest'
import { roleChangeError } from './store'

describe('roleChangeError', () => {
  it('forbids removing own admin rights', () => {
    expect(roleChangeError('abc', 'abc', false)).not.toBeNull()
    expect(roleChangeError('abc', 'ABC', false)).not.toBeNull()
  })

  it('allows changing other users', () => {
    expect(roleChangeError('abc', 'def', false)).toBeNull()
    expect(roleChangeError('abc', 'def', true)).toBeNull()
  })
})
