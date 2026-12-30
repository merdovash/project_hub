import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { isUuid, redact, type LogError, type LogRecord } from './records'
import { insertRecords } from './store'

const APP = 'portal'
const FLUSH_MS = 5000
const BATCH = 100
const QUEUE_LIMIT = 5000

interface Context {
  requestId: string
  method: string
  route: string
  seq: number
  failed: boolean
  steps: string[]
  seen: Set<unknown>
}

const storage = new AsyncLocalStorage<Context>()
const queue: LogRecord[] = []
let dropped = 0
let timer: unknown = null

function make(kind: string, message: string, level = 'info'): LogRecord {
  const ctx = storage.getStore()
  if (ctx) ctx.seq += 1
  return {
    id: randomUUID(),
    ts: new Date().toISOString(),
    app: APP,
    request_id: ctx?.requestId ?? null,
    seq: ctx?.seq ?? 0,
    level,
    kind,
    method: ctx?.method ?? '',
    route: ctx?.route ?? '',
    message: redact(message).slice(0, 2000),
    duration_ms: null,
    outcome: null,
    status: null,
    error: null,
  }
}

function push(record: LogRecord): void {
  if (queue.length >= QUEUE_LIMIT) {
    const index = queue.findIndex((item) => item.level !== 'error')
    queue.splice(Math.max(index, 0), 1)
    dropped += 1
  }
  queue.push(record)
  if (queue.length >= BATCH) void flushLogs()
  else if (!timer) timer = setTimeout(() => void flushLogs(), FLUSH_MS)
}

export async function flushLogs(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = null
  while (queue.length > 0) {
    const batch = queue.splice(0, BATCH)
    const lost = dropped
    dropped = 0
    try {
      await insertRecords(batch, lost)
    } catch (err) {
      console.error('[logs] flush failed', err)
      for (const record of batch) console.log(JSON.stringify(record))
    }
  }
}

function safeUrl(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.host + parsed.pathname
  } catch {
    return url.split(/[?#]/)[0] ?? ''
  }
}

function describe(err: unknown, step: string): LogError {
  const causes: LogError['causes'] = []
  const seen = new Set<unknown>([err])
  let cause = err instanceof Error ? err.cause : undefined
  while (cause !== undefined && cause !== null && !seen.has(cause) && causes.length < 10) {
    seen.add(cause)
    causes.push({
      type: cause instanceof Error ? cause.name : typeof cause,
      message: redact(cause instanceof Error ? cause.message : String(cause)).slice(0, 2000),
    })
    cause = cause instanceof Error ? cause.cause : undefined
  }
  const message = err instanceof Error ? err.message : String(err)
  return {
    type: err instanceof Error ? err.name : 'Error',
    message: redact(message).slice(0, 2000),
    stack: redact((err instanceof Error && err.stack) || message).slice(0, 16000),
    causes,
    step,
  }
}

export const log = {
  info(message: string): void {
    push(make('info', message))
  },
  sql(name: string): void {
    push(make('sql', name))
  },
  call(url: string): void {
    push(make('call', safeUrl(url)))
  },
  error(problem: unknown, err?: unknown): void {
    const ctx = storage.getStore()
    const exception = typeof problem === 'string' ? err : problem
    if (ctx && exception !== undefined) {
      if (ctx.seen.has(exception)) return
      ctx.seen.add(exception)
    }
    const info =
      exception === undefined ? null : describe(exception, ctx?.steps[ctx.steps.length - 1] ?? '')
    const record = make('error', typeof problem === 'string' ? problem : `${info?.type}: ${info?.message}`, 'error')
    record.outcome = 'error'
    record.error = info
    if (ctx) ctx.failed = true
    push(record)
  },
}

/** Обёртка-декоратор: пишет имя, длительность, результат и ошибку. */
export function logged<A extends unknown[], R>(
  kind: 'sql' | 'call' | 'step',
  name: string,
  fn: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args: A) => {
    const ctx = storage.getStore()
    if (!ctx) return fn(...args)
    const record = make(kind, name)
    const started = Date.now()
    ctx.steps.push(name)
    try {
      const result = await fn(...args)
      record.outcome = 'ok'
      return result
    } catch (err) {
      record.outcome = 'error'
      log.error(err)
      throw err
    } finally {
      ctx.steps.pop()
      record.duration_ms = Date.now() - started
      push(record)
    }
  }
}

export async function withRequestLog(
  method: string,
  route: string,
  incoming: string | string[] | undefined,
  onId: (id: string) => void,
  status: () => number,
  run: () => Promise<void>,
): Promise<void> {
  const forwarded = isUuid(incoming)
  const ctx: Context = {
    requestId: forwarded ? incoming.toLowerCase() : randomUUID(),
    method,
    route,
    seq: 0,
    failed: false,
    steps: [],
    seen: new Set(),
  }
  onId(ctx.requestId)
  const started = Date.now()
  await storage.run(ctx, async () => {
    // Вызов из другого сервиса показывается шагом внутри исходного запроса.
    const record = make(forwarded ? 'step' : 'request', `${method} ${route}`)
    try {
      await run()
    } finally {
      const code = status()
      const failed = ctx.failed || code >= 500
      record.status = code
      record.duration_ms = Date.now() - started
      record.outcome = failed ? 'error' : 'ok'
      record.level = failed ? 'error' : code >= 400 ? 'warn' : 'info'
      if (!forwarded) record.ts = new Date().toISOString()
      push(record)
    }
  })
}
