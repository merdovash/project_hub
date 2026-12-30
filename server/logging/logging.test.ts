import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_MAX_RECORDS, ingestToken, maxRecords, parseRecord, tokenMatches } from './records'
import { LogCleaner } from './store'

const valid = {
  id: '0b6f6c1e-6d0a-4c55-9a57-2f4f3f0f8a11',
  ts: '2026-01-02T03:04:05.123456+00:00',
  app: 'futures',
  level: 'info',
  kind: 'sql',
  message: 'load',
}

afterEach(() => {
  delete process.env.LOG_TOKEN
})

describe('log settings', () => {
  it('falls back to the default limit', () => {
    expect(maxRecords('')).toBe(DEFAULT_MAX_RECORDS)
    expect(maxRecords('abc')).toBe(DEFAULT_MAX_RECORDS)
    expect(maxRecords('0')).toBe(DEFAULT_MAX_RECORDS)
    expect(maxRecords('250')).toBe(250)
  })

  it('checks the ingest token', () => {
    process.env.LOG_TOKEN = 'secret'
    expect(tokenMatches(`Bearer ${ingestToken()}`)).toBe(true)
    expect(tokenMatches('Bearer nope')).toBe(false)
  })

  it('validates records', () => {
    const record = parseRecord({ ...valid, extra: 1, message: 'a\u0000b' })
    expect(record?.ts).toBe('2026-01-02T03:04:05.123456Z')
    expect(record?.message).toBe('ab')
    expect(record).not.toHaveProperty('extra')
    expect(parseRecord({ ...valid, kind: 'other' })).toBeNull()
  })
})

describe('LogCleaner', () => {
  it('trims the oldest records once over the limit', async () => {
    let rows = [1, 2, 3]
    let counts = 0
    const cleaner = new LogCleaner(
      {
        count: async () => {
          counts += 1
          return rows.length
        },
        deleteOldest: async (n) => {
          rows = rows.slice(n)
          return n
        },
        deleteExpired: async () => 0,
      },
      () => 5,
    )
    cleaner.afterInsert(3)
    await cleaner.idle()
    const before = counts
    rows.push(4)
    cleaner.afterInsert(1)
    await cleaner.idle()
    expect(counts).toBe(before)

    rows.push(5, 6, 7)
    cleaner.afterInsert(3)
    cleaner.afterInsert(0)
    await cleaner.idle()
    expect(rows).toEqual([3, 4, 5, 6, 7])
  })
})
