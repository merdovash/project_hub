import { useCallback, useEffect, useRef, useState } from 'react'

interface LogRecord {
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
  error: {
    type: string
    message: string
    stack: string
    causes: { type: string; message: string }[]
    step: string
  } | null
}

interface Filters {
  app: string
  level: string
  route: string
  since: string
  minMs: string
}

interface ListResponse {
  records: LogRecord[]
  apps: string[]
  hasMore: boolean
}

const DEFAULT_FILTERS: Filters = { app: '', level: '', route: '', since: '1440', minMs: '' }
const PERIODS = [
  ['15', '15 минут'],
  ['60', '1 час'],
  ['360', '6 часов'],
  ['1440', '24 часа'],
  ['10080', '7 дней'],
  ['', 'Всё время'],
]
const field =
  'rounded-lg border border-[var(--line)] bg-white/80 px-3 py-1.5 text-sm outline-none focus:border-[var(--accent)]'
const button =
  'rounded-lg border border-[var(--line)] bg-white/70 px-3 py-1.5 text-sm font-medium hover:bg-white disabled:opacity-50'
const panel = 'rounded-2xl border border-[var(--line)] bg-[var(--panel)]/80'

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { credentials: 'include' })
  const body = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Не удалось загрузить логи')
  return body
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'Не удалось загрузить логи'
}

function formatTime(ts: string, ms = false): string {
  const date = new Date(ts)
  const time = date.toLocaleTimeString('ru-RU')
  if (ms) return `${time}.${String(date.getMilliseconds()).padStart(3, '0')}`
  return `${date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })} ${time}`
}

function formatMs(ms: number | null): string {
  if (ms === null) return ''
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} с` : `${Math.round(ms)} мс`
}

function title(record: LogRecord): string {
  return record.kind === 'request' ? `${record.method} ${record.route}` : record.message
}

function Status({ record }: { record: LogRecord }) {
  const bad = record.level === 'error' || record.outcome === 'error'
  const tone = bad ? 'text-red-700' : record.level === 'warn' ? 'text-amber-700' : 'text-[var(--accent)]'
  const label = record.status ?? (bad ? 'ошибка' : record.outcome === 'ok' ? 'ok' : '')
  return <span className={`font-medium ${tone}`}>{label}</span>
}

function ErrorDetails({ error }: { error: NonNullable<LogRecord['error']> }) {
  return (
    <div className="mt-2 space-y-2 text-xs">
      {error.step && <p>Шаг: {error.step}</p>}
      {error.causes.length > 0 && (
        <ul className="list-disc pl-5">
          {error.causes.map((cause, i) => (
            <li key={i} className="break-words">
              Причина: {cause.type}: {cause.message}
            </li>
          ))}
        </ul>
      )}
      <pre className="max-h-96 overflow-auto rounded-lg bg-[#1d2622] p-3 whitespace-pre-wrap break-words text-[#f1e4e4]">
        {error.stack || `${error.type}: ${error.message}`}
      </pre>
    </div>
  )
}

function RequestCard({ requestId, onBack }: { requestId: string; onBack: () => void }) {
  const [records, setRecords] = useState<LogRecord[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setError('')
    getJson<{ records: LogRecord[] }>(`/api/logs/${encodeURIComponent(requestId)}`)
      .then((data) => setRecords(data.records))
      .catch((err) => setError(errorText(err)))
  }, [requestId])

  useEffect(() => {
    setRecords(null)
    load()
  }, [load])

  const summary = records?.find((r) => r.kind === 'request') ?? records?.[0]
  const longest = Math.max(1, ...(records ?? []).filter((r) => r.kind !== 'request').map((r) => r.duration_ms ?? 0))

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={onBack}>← К списку</button>
        <button type="button" className={button} onClick={load}>Обновить</button>
        {records && records.length > 0 && (
          <a className={button} href={`/api/logs/${encodeURIComponent(requestId)}/csv`} download>
            Скачать CSV
          </a>
        )}
      </div>
      {summary && (
        <p className="mt-5 flex flex-wrap gap-3 text-base">
          <span className="text-[var(--muted)]">{summary.app}</span>
          <span className="font-semibold break-all">{summary.method} {summary.route}</span>
          <Status record={summary} />
          <span>{formatMs(summary.duration_ms)}</span>
          <span className="text-[var(--muted)]">{formatTime(summary.ts)}</span>
        </p>
      )}
      <p className="mt-2 font-mono text-xs break-all text-[var(--muted)]">{requestId}</p>
      {error && <p className="mt-6 text-sm text-red-700">{error}</p>}
      {!records && !error && <p className="mt-6 text-sm text-[var(--muted)]">Загрузка…</p>}
      {records?.length === 0 && (
        <p className="mt-6 text-sm text-[var(--muted)]">
          Записей нет. Логи приходят с задержкой до 5 секунд, обновите страницу чуть позже.
        </p>
      )}
      {records && records.length > 0 && (
        <ol className={`mt-5 divide-y divide-[var(--line)] ${panel}`}>
          {records.map((r) => (
            <li key={r.id} className={`px-4 py-2 text-sm ${r.level === 'error' ? 'bg-red-50' : ''}`}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-mono text-xs text-[var(--muted)]">{formatTime(r.ts, true)}</span>
                <span className="text-xs text-[var(--muted)]">{r.app}</span>
                <span className="w-14 font-mono text-xs text-[var(--accent)]">{r.kind}</span>
                <span className="min-w-0 flex-1 break-words">{title(r)}</span>
                <Status record={r} />
                <span className="w-20 text-right tabular-nums">{formatMs(r.duration_ms)}</span>
              </div>
              {r.kind !== 'request' && r.duration_ms !== null && (
                <div
                  className="mt-1 h-0.5 rounded bg-[var(--glow)]"
                  style={{ width: `${Math.max(1, (r.duration_ms / longest) * 100)}%` }}
                />
              )}
              {r.error && <ErrorDetails error={r.error} />}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function LogsPage({ requestId, onOpen }: { requestId: string; onOpen: (id: string) => void }) {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS)
  const [records, setRecords] = useState<LogRecord[]>([])
  const [apps, setApps] = useState<string[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const latest = useRef(0)

  const load = useCallback(
    async (before = '') => {
      const ticket = ++latest.current
      setLoading(true)
      setError('')
      const params = new URLSearchParams()
      for (const [key, value] of Object.entries({ ...filters, before })) {
        if (value.trim()) params.set(key, value.trim())
      }
      try {
        const data = await getJson<ListResponse>(`/api/logs?${params}`)
        if (ticket !== latest.current) return
        setRecords((prev) => (before ? [...prev, ...data.records] : data.records))
        setApps(data.apps)
        setHasMore(data.hasMore)
      } catch (err) {
        if (ticket === latest.current) setError(errorText(err))
      } finally {
        if (ticket === latest.current) setLoading(false)
      }
    },
    [filters],
  )

  useEffect(() => {
    const timer = setTimeout(() => void load(), 250)
    return () => clearTimeout(timer)
  }, [load])

  const set = (key: keyof Filters) => (e: { target: { value: string } }) =>
    setFilters((prev) => ({ ...prev, [key]: e.target.value }))

  return (
    <section>
      <h2 className="mb-5 font-[Fraunces,serif] text-2xl font-semibold">Логи</h2>
      {requestId ? (
        <RequestCard requestId={requestId} onBack={() => onOpen('')} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Приложение" className={field} value={filters.app} onChange={set('app')}>
              <option value="">Все приложения</option>
              {apps.map((app) => <option key={app}>{app}</option>)}
            </select>
            <select aria-label="Уровень" className={field} value={filters.level} onChange={set('level')}>
              <option value="">Все уровни</option>
              <option value="error">Ошибки</option>
              <option value="warn">Предупреждения</option>
              <option value="info">Обычные</option>
            </select>
            <select aria-label="Период" className={field} value={filters.since} onChange={set('since')}>
              {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <input aria-label="Маршрут" placeholder="Маршрут" className={`${field} w-44`} value={filters.route} onChange={set('route')} />
            <input aria-label="Минимальная длительность, мс" type="number" min="0" placeholder="От, мс" className={`${field} w-28`} value={filters.minMs} onChange={set('minMs')} />
            <button type="button" className={button} disabled={loading} onClick={() => void load()}>Обновить</button>
          </div>

          {error && <p className="mt-6 text-sm text-red-700">{error}</p>}
          {!error && records.length === 0 && (
            <p className="mt-6 text-sm text-[var(--muted)]">{loading ? 'Загрузка…' : 'Запросов по этим фильтрам нет.'}</p>
          )}
          {records.length > 0 && (
            <ul className={`mt-5 divide-y divide-[var(--line)] overflow-hidden ${panel}`}>
              {records.map((r) => {
                const row = (
                  <>
                    <span className="w-28 font-mono text-xs text-[var(--muted)]">{formatTime(r.ts)}</span>
                    <span className="w-16 text-xs text-[var(--muted)]">{r.app}</span>
                    <span className="min-w-0 flex-1 basis-48 break-words">{title(r)}</span>
                    {r.level === 'error' && r.status !== null && r.status < 400 && (
                      <span className="text-xs text-red-700">есть ошибка</span>
                    )}
                    <Status record={r} />
                    <span className="w-20 text-right tabular-nums">{formatMs(r.duration_ms)}</span>
                  </>
                )
                const cls = 'flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2 text-left text-sm'
                return (
                  <li key={r.id} className={r.level === 'error' ? 'bg-red-50' : ''}>
                    {r.request_id ? (
                      <button type="button" className={`${cls} hover:bg-[var(--accent-soft)]/60`} onClick={() => onOpen(r.request_id!)}>
                        {row}
                      </button>
                    ) : (
                      <div>
                        <div className={cls}>{row}</div>
                        {r.error && <div className="px-4 pb-3"><ErrorDetails error={r.error} /></div>}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {hasMore && (
            <button type="button" className={`${button} mt-4`} disabled={loading} onClick={() => void load(records[records.length - 1]?.ts)}>
              Показать ещё
            </button>
          )}
        </>
      )}
    </section>
  )
}
