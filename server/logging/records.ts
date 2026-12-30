import { createHash, timingSafeEqual } from 'node:crypto'

export const DEFAULT_MAX_RECORDS = 1_000_000
export const MAX_BATCH = 500

const LEVELS = new Set(['info', 'warn', 'error'])
const KINDS = new Set(['request', 'info', 'sql', 'call', 'step', 'error'])
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface LogError {
  type: string
  message: string
  stack: string
  causes: { type: string; message: string }[]
  step: string
}

export interface LogRecord {
  id: string
  ts: string
  app: string
  request_id: string | null
  seq: number
  level: string
  kind: string
  method: string
  route: string
  message: string
  duration_ms: number | null
  outcome: string | null
  status: number | null
  error: LogError | null
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function maxRecords(raw: string | undefined = process.env.LOG_MAX_RECORDS): number {
  const text = (raw ?? '').trim().replace(/_/g, '')
  if (!/^\d+$/.test(text)) return DEFAULT_MAX_RECORDS
  const value = Number(text)
  return Number.isSafeInteger(value) && value > 0 ? value : DEFAULT_MAX_RECORDS
}

/** Явный LOG_TOKEN или производный от общей DATABASE_URL. Та же формула в sync-services.mjs. */
export function ingestToken(): string {
  const explicit = process.env.LOG_TOKEN?.trim()
  if (explicit) return explicit
  const db = process.env.DATABASE_URL?.trim()
  if (!db) return ''
  return createHash('sha256').update(`portal-logs:${db}`).digest('hex')
}

export function tokenMatches(header: string | string[] | undefined): boolean {
  const expected = ingestToken()
  if (!expected || typeof header !== 'string') return false
  const digest = (value: string) => Buffer.from(createHash('sha256').update(value).digest('hex'), 'hex')
  return timingSafeEqual(digest(header), digest(`Bearer ${expected}`))
}

export function redact(text: string): string {
  return text
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [скрыто]')
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[скрыто]@')
    .replace(
      /(["']?\b(?:[\w-]*(?:token|secret|password|passwd|api[_-]?key|verifier|session[_-]?id)[\w-]*|authorization|cookie|set-cookie|session)["']?\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;&"'}\])]+)/gi,
      '$1[скрыто]',
    )
}

function text(value: unknown, limit: number): string {
  if (typeof value !== 'string') return ''
  // PostgreSQL не принимает NUL и одиночные суррогаты.
  return value
    .replace(/\u0000/g, '')
    .slice(0, limit)
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (m) => (m.length === 2 ? m : '\uFFFD'))
}

function int(value: unknown, fallback: number | null): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const rounded = Math.round(value)
  return Math.abs(rounded) <= 2_000_000_000 ? rounded : fallback
}

function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function parseError(value: unknown): LogError | null {
  const raw = obj(value)
  if (!raw) return null
  const causes = Array.isArray(raw.causes) ? raw.causes.slice(0, 10) : []
  return {
    type: text(raw.type, 200),
    message: text(raw.message, 4000),
    stack: text(raw.stack, 20000),
    causes: causes.map((cause) => ({
      type: text(obj(cause)?.type, 200),
      message: text(obj(cause)?.message, 4000),
    })),
    step: text(raw.step, 500),
  }
}

export function parseRecord(value: unknown): LogRecord | null {
  const raw = obj(value)
  if (!raw || !isUuid(raw.id)) return null
  const app = text(raw.app, 64).trim()
  const level = text(raw.level, 16)
  const kind = text(raw.kind, 16)
  if (!app || !LEVELS.has(level) || !KINDS.has(kind)) return null
  if (typeof raw.ts !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(raw.ts)) return null
  const time = Date.parse(raw.ts)
  if (!Number.isFinite(time) || time < 0 || time > Date.now() + 86_400_000) return null
  const duration = raw.duration_ms
  // Микросекунды сохраняем, чтобы порядок записей не терялся.
  const micros = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(\d{1,3})/.exec(raw.ts)?.[1] ?? ''
  return {
    id: raw.id.toLowerCase(),
    ts: new Date(time).toISOString().replace('Z', `${micros}Z`),
    app,
    request_id: isUuid(raw.request_id) ? raw.request_id.toLowerCase() : null,
    seq: int(raw.seq, 0) ?? 0,
    level,
    kind,
    method: text(raw.method, 16),
    route: text(raw.route, 300),
    message: text(raw.message, 4000),
    duration_ms:
      typeof duration === 'number' && Number.isFinite(duration) && duration >= 0 ? duration : null,
    outcome: raw.outcome === 'ok' || raw.outcome === 'error' ? raw.outcome : null,
    status: int(raw.status, null),
    error: parseError(raw.error),
  }
}
