import type { Plugin } from 'vite'
import { handleAuthApi } from './server/auth/api'
import { loadEnvFile } from './server/db/pool'
import { logServerError, publicErrorMessage } from './server/logger'
import { handleIngest, handleLogsApi } from './server/logging/api'
import { log, withRequestLog } from './server/logging/logger'
import { handleServicesApi } from './server/services/api'
import { handleUsersApi } from './server/users/api'

const KNOWN_ROUTES = new Set([
  '/api/auth/me',
  '/api/auth/register',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/services',
  '/api/users',
])

function routeName(pathname: string): string {
  if (KNOWN_ROUTES.has(pathname)) return pathname
  if (/^\/api\/users\/[^/]+\/role$/.test(pathname)) return '/api/users/:id/role'
  return '(unknown)'
}

function apiMiddleware() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (req: any, res: any, next: () => void) => {
    const rawUrl: string = req.url ?? ''
    if (!rawUrl.startsWith('/api/') && !rawUrl.startsWith('/internal/')) {
      next()
      return
    }

    const url = new URL(rawUrl, 'http://localhost')
    const pathname = url.pathname
    const method = req.method ?? 'GET'

    const notFound = () => {
      res.statusCode = 404
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'Not found' }))
    }
    const fail = (err: unknown, route: string) => {
      logServerError(`${method} ${route}`, err)
      const { status, error } = publicErrorMessage(err)
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error }))
    }

    // Приём и просмотр логов сами не логируются.
    if (rawUrl.startsWith('/internal/')) {
      if (pathname === '/internal/logs') {
        handleIngest(req, res).catch((err: unknown) => fail(err, pathname))
      } else {
        notFound()
      }
      return
    }
    if (pathname === '/api/logs' || pathname.startsWith('/api/logs/')) {
      handleLogsApi(req, res, url)
        .then((handled) => {
          if (!handled) notFound()
        })
        .catch((err: unknown) => fail(err, '/api/logs'))
      return
    }

    const run = async () => {
      if (pathname.startsWith('/api/auth')) {
        return handleAuthApi(req, res, pathname)
      }
      if (pathname.startsWith('/api/services')) {
        return handleServicesApi(req, res, pathname, method)
      }
      if (pathname.startsWith('/api/users')) {
        return handleUsersApi(req, res, pathname)
      }
      return false
    }

    const handle = async () => {
      try {
        if (!(await run())) notFound()
      } catch (err) {
        log.error(err)
        fail(err, pathname)
      }
    }

    void withRequestLog(
      method,
      routeName(pathname),
      req.headers['x-request-id'],
      (id) => res.setHeader('X-Request-Id', id),
      () => res.statusCode,
      handle,
    )
  }
}

export function apiPlugin(): Plugin {
  return {
    name: 'portal-api',
    configureServer(server) {
      loadEnvFile()
      server.middlewares.use(apiMiddleware())
    },
    configurePreviewServer(server) {
      loadEnvFile()
      server.middlewares.use(apiMiddleware())
    },
  }
}
