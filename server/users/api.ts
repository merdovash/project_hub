import type { IncomingMessage, ServerResponse } from 'node:http'
import { getUserFromRequest } from '../auth/session'
import { log } from '../logging/logger'
import { isUuid } from '../logging/records'
import { changeRole, listUsers, parsePermissionChange, type PermissionChange } from './store'

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readChange(req: IncomingMessage): Promise<PermissionChange | null> {
  // JSON-заголовок не даёт отправить запрос обычной формой с чужого сайта.
  const type = req.headers['content-type']
  if (typeof type !== 'string' || !type.toLowerCase().startsWith('application/json')) return null
  let raw = ''
  for await (const chunk of req) {
    raw += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf-8')
    if (raw.length > 1000) return null
  }
  try {
    return parsePermissionChange(JSON.parse(raw))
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
  if (isList) {
    if (!actor.canViewUsers) sendJson(res, 403, { error: 'Нет доступа к списку пользователей' })
    else sendJson(res, 200, { users: await listUsers() })
    return true
  }
  if (!actor.admin) {
    sendJson(res, 403, { error: 'Нужны права администратора' })
    return true
  }

  const change = await readChange(req)
  if (!isUuid(target) || !change) {
    sendJson(res, 400, { error: 'Некорректный запрос' })
    return true
  }
  const result = await changeRole(actor.id, target.toLowerCase(), change)
  if (!result.ok) {
    sendJson(res, result.status, { error: result.error })
    return true
  }
  log.info(`Пользователь ${actor.id} установил ${change.permission}=${change.value} для ${target}`)
  sendJson(res, 200, { user: result.user })
  return true
}
