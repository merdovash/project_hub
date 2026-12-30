import type { IncomingMessage, ServerResponse } from 'node:http'
import { getUserFromRequest } from '../auth/session'
import { listPublicServices, loadServicesConfig } from '../services/config'
import { recordsToCsv } from './csv'
import { isUuid, MAX_BATCH, parseRecord, tokenMatches, type LogRecord } from './records'
import { insertRecords, listRequests, requestRecords } from './store'

const MAX_BODY = 8 * 1024 * 1024
const MAX_EXPORT = 20000

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of req) {
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    size += bytes.length
    if (size > MAX_BODY) return null
    chunks.push(bytes)
  }
  return Buffer.concat(chunks).toString('utf-8')
}

export async function handleIngest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Запросы через Caddy несут X-Forwarded-For: приём доступен только напрямую.
  if (req.headers['x-forwarded-for'] || req.method !== 'POST') {
    sendJson(res, 404, { error: 'Not found' })
    return
  }
  if (!tokenMatches(req.headers.authorization)) {
    sendJson(res, 401, { error: 'Unauthorized' })
    return
  }
  const raw = await readBody(req)
  if (raw === null) {
    sendJson(res, 413, { error: 'Batch too large' })
    return
  }
  let body: { records?: unknown; dropped?: unknown }
  try {
    body = JSON.parse(raw) ?? {}
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON' })
    return
  }
  if (!Array.isArray(body.records) || body.records.length > MAX_BATCH) {
    sendJson(res, 400, { error: 'Invalid batch' })
    return
  }
  const records = body.records.map(parseRecord).filter((r): r is LogRecord => r !== null)
  const dropped =
    typeof body.dropped === 'number' && Number.isSafeInteger(body.dropped) && body.dropped > 0
      ? body.dropped
      : 0
  try {
    const inserted = await insertRecords(records, dropped)
    sendJson(res, 200, { inserted, rejected: body.records.length - records.length })
  } catch (err) {
    console.error('[logs] insert failed', err)
    sendJson(res, 503, { error: 'Storage unavailable' })
  }
}

function positive(value: string | null, max: number): number {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0
}

export async function handleLogsApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<boolean> {
  const { pathname, searchParams } = url
  if (req.method !== 'GET' || (pathname !== '/api/logs' && !pathname.startsWith('/api/logs/'))) {
    return false
  }
  const user = await getUserFromRequest(req)
  if (!user) {
    sendJson(res, 401, { error: 'Требуется вход' })
    return true
  }
  if (!user.canViewLogs) {
    sendJson(res, 403, { error: 'Нет доступа к логам' })
    return true
  }

  if (pathname === '/api/logs') {
    const level = searchParams.get('level') ?? ''
    const before = searchParams.get('before') ?? ''
    const limit = positive(searchParams.get('limit'), 200) || 100
    const records = await listRequests({
      app: (searchParams.get('app') ?? '').slice(0, 64),
      level: ['info', 'warn', 'error'].includes(level) ? level : '',
      route: (searchParams.get('route') ?? '').replace(/\u0000/g, '').slice(0, 200),
      sinceMinutes: positive(searchParams.get('since'), 60 * 24 * 365),
      minMs: positive(searchParams.get('minMs'), 1_000_000_000),
      before: /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(before) && !Number.isNaN(Date.parse(before)) ? before : '',
      limit,
    })
    const apps = ['portal', ...listPublicServices(loadServicesConfig()).map((s) => s.id)]
    sendJson(res, 200, { records, apps, hasMore: records.length === limit })
    return true
  }

  const tail = pathname.slice('/api/logs/'.length)
  const csv = tail.endsWith('/csv')
  const requestId = csv ? tail.slice(0, -'/csv'.length) : tail
  if (!isUuid(requestId)) {
    sendJson(res, 400, { error: 'Некорректный идентификатор запроса' })
    return true
  }
  if (csv) {
    const records = await requestRecords(requestId, MAX_EXPORT)
    if (records.length === 0) {
      sendJson(res, 404, { error: 'Записи запроса не найдены' })
      return true
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="request-${requestId}.csv"`)
    res.setHeader('Cache-Control', 'no-store')
    res.end(recordsToCsv(records))
    return true
  }
  sendJson(res, 200, { records: await requestRecords(requestId) })
  return true
}
