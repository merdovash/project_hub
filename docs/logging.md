# Общие логи portal

Сервисы копят записи в памяти и раз в 5 секунд или по 100 записей отправляют их в portal. Записи лежат в таблице `request_logs`. Просмотр: вкладка «Логи» в portal или ссылка `/?logs=<request_id>`.

Кнопка «Скачать CSV» в карточке запроса выгружает его записи через `GET /api/logs/<request_id>/csv`, до 20 000 записей.

## Настройки

| Переменная | Назначение |
| --- | --- |
| `LOG_MAX_RECORDS` | максимум хранимых записей, по умолчанию 1 000 000 |
| `LOG_URL` | адрес приёма. Sync выставляет `http://127.0.0.1:<portalPort>/internal/logs` |
| `LOG_APP` | имя приложения. Sync подставляет `id` сервиса |
| `LOG_TOKEN` | секрет приёма. Если не задан, выводится из `DATABASE_URL` |

Логи видят администраторы (`users.admin = true`) и пользователи с правом `users.can_view_logs`. Первого администратора назначают на сервере командой `./scripts/set-admin.sh user@example.com`. После изменения `.env` перезапустите portal.

## Приём

`POST /internal/logs` с заголовком `Authorization: Bearer <LOG_TOKEN>` и телом `{ "records": [...], "dropped": 0 }`. В пачке до 500 записей. Повторная запись с тем же `id` игнорируется. Caddy закрывает `/internal/*` снаружи.

```json
{
  "id": "0b6f6c1e-6d0a-4c55-9a57-2f4f3f0f8a11",
  "ts": "2026-12-30T17:44:00.120Z",
  "app": "futures",
  "request_id": "7d1c2a90-3b1e-4f0e-8a51-9c2d4e6f8a10",
  "seq": 3,
  "level": "info",
  "kind": "call",
  "method": "GET",
  "route": "/api/watchlist",
  "message": "walt.perps_list_positions",
  "duration_ms": 310,
  "outcome": "ok",
  "status": null,
  "error": null
}
```

- `level`: `info`, `warn`, `error`.
- `kind`: `request`, `info`, `sql`, `call`, `step`, `error`.
- `error`: `{ type, message, stack, causes: [{ type, message }], step }`.
- В конце запроса клиент пишет одну запись `request`. Если внутри была ошибка, её `level` равен `error`.
- Между своими сервисами идентификатор передаётся в заголовке `X-Request-Id`.

В логи не попадают текст и параметры SQL, query-строки, тела запросов, заголовки и cookie. Из текста ошибок вырезаются известные секреты.

## Очистка

После вставки пачки сервис сравнивает число записей с `LOG_MAX_RECORDS` и при превышении асинхронно удаляет самые старые. Одновременно идёт одна очистка. Не чаще раза в час при вставке удаляются записи старше 14 дней.

## Код в portal

Модуль `server/logging/logger.ts`:

```ts
log.info('Кэш устарел')
log.sql('sessions.find')
log.call(url)
log.error(err)
const find = logged('sql', 'sessions.find', async (id: string) => { ... })
```

Шаги `logged` пишутся только внутри контекста запроса. Если сервис недоступен, клиент пишет пачку в stdout.
