import { describe, expect, it } from 'vitest'
import { recordsToCsv } from './csv'
import type { LogRecord } from './records'

const base: LogRecord = {
  id: '1', ts: '2026-12-30T10:00:00Z', app: 'futures', request_id: 'r', seq: 1,
  level: 'error', kind: 'error', method: 'GET', route: '/api/x', message: 'a,"b"',
  duration_ms: 12.5, outcome: 'error', status: null,
  error: { type: 'E', message: 'm', stack: 'line1\nline2', causes: [{ type: 'C', message: 'c' }], step: 's' },
}

describe('recordsToCsv', () => {
  it('escapes values and flattens errors', () => {
    const csv = recordsToCsv([base])
    expect(csv.startsWith('\uFEFFts,app,')).toBe(true)
    expect(csv).toContain('"a,""b""",12.5,error,,E,m,s,C: c,"line1\nline2"\r\n')
  })

  it('neutralizes formulas', () => {
    expect(recordsToCsv([{ ...base, message: '=1+1', error: null }])).toContain(",'=1+1,")
  })
})
