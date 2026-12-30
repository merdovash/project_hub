import { getPool } from '../db/pool'
import { logged } from '../logging/logger'

export interface PortalUser {
  id: string
  email: string
  admin: boolean
  created_at: string
}

export type RoleChange =
  | { ok: true; user: PortalUser }
  | { ok: false; status: 400 | 403 | 404; error: string }

const FIELDS = `jsonb_build_object('id', id, 'email', email, 'admin', admin, 'created_at', created_at) AS data`

export const listUsers = logged('sql', 'users.list', async (): Promise<PortalUser[]> => {
  const result = await getPool().query<{ data: PortalUser }>(
    `SELECT ${FIELDS} FROM users ORDER BY created_at DESC, email`,
  )
  return result.rows.map((row) => row.data)
})

export function roleChangeError(actorId: string, targetId: string, admin: boolean): string | null {
  if (actorId.toLowerCase() === targetId.toLowerCase() && !admin) {
    return 'Нельзя снять права администратора с самого себя'
  }
  return null
}

export const changeRole = logged(
  'sql',
  'users.change_role',
  async (actorId: string, targetId: string, admin: boolean): Promise<RoleChange> => {
    const denied = roleChangeError(actorId, targetId, admin)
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
        `UPDATE users SET admin = $2 WHERE id = $1::uuid RETURNING ${FIELDS}`,
        [targetId, admin],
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
