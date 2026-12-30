import { randomUUID } from 'node:crypto'
import { getPool } from '../db/pool'
import { maxRecords, type LogRecord } from './records'

const DELETE_CHUNK = 5000
const RETENTION_DAYS = 14
const AGE_CHECK_MS = 60 * 60 * 1000

export interface CleanupBackend {
  count(): Promise<number>
  deleteOldest(limit: number): Promise<number>
  deleteExpired(limit: number): Promise<number>
}

/** Держит число записей в памяти и асинхронно срезает самые старые. */
export class LogCleaner {
  private backend: CleanupBackend
  private limit: () => number
  private total: number | null = null
  private insertedDuringRun = 0
  private lastAgeCheck = 0
  private running: Promise<void> | null = null

  constructor(backend: CleanupBackend, limit: () => number = () => maxRecords()) {
    this.backend = backend
    this.limit = limit
  }

  afterInsert(inserted: number): void {
    if (this.running) {
      this.insertedDuringRun += inserted
      return
    }
    if (this.total !== null) this.total += inserted
    const ageDue = Date.now() - this.lastAgeCheck >= AGE_CHECK_MS
    if (this.total !== null && this.total <= this.limit() && !ageDue) return
    this.insertedDuringRun = 0
    this.running = this.run(ageDue)
      .catch((err: unknown) => {
        this.total = null
        console.error('[logs] cleanup failed', err)
      })
      .finally(() => {
        this.running = null
      })
  }

  async idle(): Promise<void> {
    await this.running
  }

  private async run(ageDue: boolean): Promise<void> {
    if (ageDue) {
      this.lastAgeCheck = Date.now()
      while ((await this.backend.deleteExpired(DELETE_CHUNK)) === DELETE_CHUNK) {
        /* следующая порция */
      }
    }
    this.insertedDuringRun = 0
    let total = await this.backend.count()
    const limit = this.limit()
    while (total + this.insertedDuringRun > limit) {
      const excess = Math.min(DELETE_CHUNK, total + this.insertedDuringRun - limit)
      const deleted = await this.backend.deleteOldest(excess)
      if (deleted === 0) break
      total -= deleted
    }
    this.insertedDuringRun = 0
    const actual = await this.backend.count()
    this.total = actual + this.insertedDuringRun
  }
}

const cleaner = new LogCleaner({
  async count() {
    const result = await getPool().query<{ n: number }>('SELECT COUNT(*) AS n FROM request_logs')
    return Number(result.rows[0]?.n ?? 0)
  },
  async deleteOldest(limit) {
    const result = await getPool().query(
      `DELETE FROM request_logs WHERE id IN (
         SELECT id FROM request_logs ORDER BY ts ASC LIMIT $1)`,
      [limit],
    )
    return result.rowCount
  },
  async deleteExpired(limit) {
    const result = await getPool().query(
      `DELETE FROM request_logs WHERE id IN (
         SELECT id FROM request_logs
         WHERE ts < now() - make_interval(days => $1) ORDER BY ts ASC LIMIT $2)`,
      [RETENTION_DAYS, limit],
    )
    return result.rowCount
  },
})

const COLUMNS = `id, ts, app, request_id, seq, level, kind, method, route, message,
  duration_ms, outcome, status, error`

export async function insertRecords(records: LogRecord[], dropped = 0): Promise<number> {
  if (records.length === 0) return 0
  const rows = [...records]
  if (dropped > 0) {
    rows.push({
      id: randomUUID(),
      ts: new Date().toISOString(),
      app: records[0]!.app,
      request_id: null,
      seq: 0,
      level: 'warn',
      kind: 'info',
      method: '',
      route: '',
      message: `Очередь логов переполнена, отброшено записей: ${dropped}`,
      duration_ms: null,
      outcome: null,
      status: null,
      error: null,
    })
  }
  const result = await getPool().query(
    `INSERT INTO request_logs (${COLUMNS})
     SELECT ${COLUMNS} FROM jsonb_populate_recordset(NULL::request_logs, $1)
     ON CONFLICT (id) DO NOTHING`,
    [rows],
  )
  cleaner.afterInsert(result.rowCount)
  return result.rowCount
}

export interface LogFilter {
  app: string
  level: string
  route: string
  sinceMinutes: number
  minMs: number
  before: string
  limit: number
}

/** Читаем через JSONB: клиент БД иначе приводит текстовые значения к числам и булевым. */
async function selectRecords(where: string, order: string, limit: number, params: unknown[]) {
  const result = await getPool().query<{ data: LogRecord[] }>(
    `SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY ${order}), '[]'::jsonb) AS data
     FROM (SELECT ${COLUMNS} FROM request_logs WHERE ${where} ORDER BY ${order} LIMIT ${limit}) r`,
    params,
  )
  return result.rows[0]?.data ?? []
}

export async function listRequests(filter: LogFilter): Promise<LogRecord[]> {
  const where = [`(kind = 'request' OR request_id IS NULL)`]
  const params: unknown[] = []
  const add = (clause: string, value: unknown) => {
    params.push(value)
    where.push(clause.replace('?', `$${params.length}`))
  }
  if (filter.app) add('app = ?', filter.app)
  if (filter.level) add('level = ?', filter.level)
  if (filter.route) add('strpos(lower(route), lower(?)) > 0', filter.route)
  if (filter.sinceMinutes > 0) add('ts >= now() - make_interval(mins => ?)', filter.sinceMinutes)
  if (filter.minMs > 0) add('duration_ms >= ?', filter.minMs)
  if (filter.before) add('ts < ?::timestamptz', filter.before)
  return selectRecords(where.join(' AND '), 'ts DESC, id DESC', filter.limit, params)
}

export async function requestRecords(requestId: string, limit = 2000): Promise<LogRecord[]> {
  return selectRecords('request_id = $1::uuid', 'ts ASC, seq ASC', limit, [requestId])
}
