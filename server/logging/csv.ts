import type { LogRecord } from './records'

const COLUMNS = [
  'ts', 'app', 'request_id', 'seq', 'level', 'kind', 'method', 'route', 'message',
  'duration_ms', 'outcome', 'status',
  'error_type', 'error_message', 'error_step', 'error_causes', 'error_stack',
]

function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return String(value)
  // Табличные редакторы не должны исполнять текст лога как формулу.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** CSV с BOM, чтобы Excel правильно открыл кириллицу. */
export function recordsToCsv(records: LogRecord[]): string {
  const rows = records.map((r) => [
    r.ts, r.app, r.request_id, r.seq, r.level, r.kind, r.method, r.route, r.message,
    r.duration_ms, r.outcome, r.status,
    r.error?.type, r.error?.message, r.error?.step,
    r.error?.causes.map((c) => `${c.type}: ${c.message}`).join('\n'),
    r.error?.stack,
  ])
  return '\uFEFF' + [COLUMNS, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
