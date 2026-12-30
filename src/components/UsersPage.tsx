import { useCallback, useEffect, useState } from 'react'

interface PortalUser {
  id: string
  email: string
  admin: boolean
  created_at: string
}

const button =
  'rounded-lg border border-[var(--line)] bg-white/70 px-3 py-1.5 text-sm font-medium hover:bg-white disabled:opacity-50'

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    ...(body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  const data = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new Error(data.error ?? 'Не удалось выполнить запрос')
  return data
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'Не удалось выполнить запрос'
}

export function UsersPage({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<PortalUser[] | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      setUsers((await request<{ users: PortalUser[] }>('/api/users')).users)
    } catch (err) {
      setError(errorText(err))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const changeRole = async (user: PortalUser) => {
    setSaving(user.id)
    setConfirming(null)
    setError('')
    try {
      const data = await request<{ user: PortalUser }>(`/api/users/${user.id}/role`, { admin: !user.admin })
      setUsers((prev) => prev?.map((item) => (item.id === user.id ? data.user : item)) ?? prev)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(null)
    }
  }

  return (
    <section>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-[Fraunces,serif] text-2xl font-semibold">
          Пользователи{users ? ` (${users.length})` : ''}
        </h2>
        <button type="button" className={button} onClick={() => void load()}>Обновить</button>
      </div>
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
      {!users && !error && <p className="text-sm text-[var(--muted)]">Загрузка…</p>}
      {users && (
        <ul className="divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--panel)]/80">
          {users.map((user) => {
            const self = user.id === currentUserId
            const action = user.admin ? 'Снять права' : 'Сделать администратором'
            return (
              <li key={user.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium break-all">
                    {user.email}
                    {self && <span className="font-normal text-[var(--muted)]"> (вы)</span>}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    Регистрация: {new Date(user.created_at).toLocaleDateString('ru-RU')}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    user.admin ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {user.admin ? 'Администратор' : 'Пользователь'}
                </span>
                <div className="flex min-w-56 flex-wrap justify-end gap-2">
                  {self ? (
                    <span className="text-xs text-[var(--muted)]">Свою роль изменить нельзя</span>
                  ) : confirming === user.id ? (
                    <>
                      <button
                        type="button"
                        className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-white"
                        onClick={() => void changeRole(user)}
                      >
                        Подтвердить
                      </button>
                      <button type="button" className={button} onClick={() => setConfirming(null)}>Отмена</button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className={button}
                      disabled={saving !== null}
                      onClick={() => setConfirming(user.id)}
                    >
                      {saving === user.id ? 'Сохранение…' : action}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
