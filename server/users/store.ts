import { getPool } from '../db/pool'
import { logged } from '../logging/logger'

export const PERMISSIONS = ['admin', 'can_view_logs', 'can_view_users'] as const
export type Permission = (typeof PERMISSIONS)[number]

export interface PortalUser {
  id: string
  email: string
  admin: boolean
  can_view_logs: boolean
  can_view_users: boolean
  created_at: string
}

export interface PermissionChange {
  permission: Permission
  value: boolean
}

export type RoleChange =
  | { ok: true; user: PortalUser }
  | { ok: false; status: 400 | 403 | 404; error: string }

const FIELDS = `jsonb_build_object('id', id, 'email', email, 'admin', admin,
  'can_view_logs', can_view_logs, 'can_view_users', can_view_users, 'created_at', created_at) AS data`

/** Имя колонки берётся только из белого списка. */
export function parsePermissionChange(body: unknown): PermissionChange | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const entries = Object.entries(body)
  if (entries.length !== 1) return null
  const [key, value] = entries[0]!
  const permission = PERMISSIONS.find((item) => item === key)
  return permission && typeof value === 'boolean' ? { permission, value } : null
}

export const listUsers = logged('sql', 'users.list', async (): Promise<PortalUser[]> => {
  const result = await getPool().query<{ data: PortalUser }>(
    `SELECT ${FIELDS} FROM users ORDER BY created_at DESC, email`,
  )
  return result.rows.map((row) => row.data)
})

export function roleChangeError(actorId: string, targetId: string, change: PermissionChange): string | null {
  if (actorId.toLowerCase() === targetId.toLowerCase() && change.permission === 'admin' && !change.value) {
    return 'Нельзя снять права администратора с самого себя'
  }
  return null
}

export const changeRole = logged(
  'sql',
  'users.change_role',
  async (actorId: string, targetId: string, change: PermissionChange): Promise<RoleChange> => {
    const denied = roleChangeError(actorId, targetId, change)
    if (denied) return { ok: false, status: 400, error: denied }
    return getPool().transaction(async (query): Promise<RoleChange> => {
      // Блокировка не даёт двум администраторам одновременно разжаловать друг друга.
      const admins = await query<{ id: string }>(
        'SELECT id FROM users WHERE admin ORDER BY id FOR UPDATE',
      )
      if (!admins.rows.some((row) => String(row.id) === actorId)) {
        return { ok: false, status: 403, error: 'Нужны права администратора' }
      }
      const updated = await query<{ data: PortalUser }>(
        `UPDATE users SET ${change.permission} = $2 WHERE id = $1::uuid RETURNING ${FIELDS}`,
        [targetId, change.value],
      )
      const user = updated.rows[0]?.data
      return user ? { ok: true, user } : { ok: false, status: 404, error: 'Пользователь не найден' }
    })
  },
)

export async function setAdminByEmail(email: string, admin: boolean): Promise<PortalUser | null> {
  const result = await getPool().query<{ data: PortalUser }>(
    `UPDATE users SET admin = $2 WHERE lower(email) = $1 RETURNING ${FIELDS}`,
    [email.trim().toLowerCase(), admin],
  )
  return result.rows[0]?.data ?? null
}
