import type { IncomingMessage, ServerResponse } from 'node:http'
import { getUserFromRequest } from '../auth/session'
import { log } from '../logging/logger'
import { isUuid } from '../logging/records'
import { changeRole, listUsers } from './store'

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readAdminFlag(req: IncomingMessage): Promise<boolean | null> {
  // JSON-заголовок не даёт отправить запрос обычной формой с чужого сайта.
  const type = req.headers['content-type']
  if (typeof type !== 'string' || !type.toLowerCase().startsWith('application/json')) return null
  let raw = ''
  for await (const chunk of req) {
    raw += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf-8')
    if (raw.length > 1000) return null
  }
  try {
    const body = JSON.parse(raw) as { admin?: unknown } | null
    return typeof body?.admin === 'boolean' ? body.admin : null
  } catch {
    return null
  }
}

export async function handleUsersApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<boolean> {
  const method = req.method ?? 'GET'
  const isList = pathname === '/api/users' && method === 'GET'
  const target = /^\/api\/users\/([^/]+)\/role$/.exec(pathname)?.[1]
  const isChange = target !== undefined && method === 'POST'
  if (!isList && !isChange) return false

  const actor = await getUserFromRequest(req)
  if (!actor) {
    sendJson(res, 401, { error: 'Требуется вход' })
    return true
  }
  if (!actor.admin) {
    sendJson(res, 403, { error: 'Нужны права администратора' })
    return true
  }
  if (isList) {
    sendJson(res, 200, { users: await listUsers() })
    return true
  }

  const admin = await readAdminFlag(req)
  if (!isUuid(target) || admin === null) {
    sendJson(res, 400, { error: 'Некорректный запрос' })
    return true
  }
  const result = await changeRole(actor.id, target.toLowerCase(), admin)
  if (!result.ok) {
    sendJson(res, result.status, { error: result.error })
    return true
  }
  log.info(`Пользователь ${actor.id} ${admin ? 'выдал' : 'снял'} права администратора: ${target}`)
  sendJson(res, 200, { user: result.user })
  return true
}
