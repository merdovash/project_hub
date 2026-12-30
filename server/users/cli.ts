import { migrate } from '../db/migrate'
import { listUsers, setAdminByEmail } from './store'

const USAGE = `Использование:
  set-admin.sh <email>           выдать права администратора
  set-admin.sh <email> --revoke  снять права администратора
  set-admin.sh --list            показать пользователей`

async function main(): Promise<number> {
  const args = process.argv.slice(2).filter((arg) => arg !== '--')
  const flags = args.filter((arg) => arg.startsWith('--'))
  const emails = args.filter((arg) => !arg.startsWith('--'))
  const list = flags.length === 1 && flags[0] === '--list' && emails.length === 0
  const revoke = flags.length === 1 && flags[0] === '--revoke'
  const change = emails.length === 1 && (flags.length === 0 || revoke)
  if (!list && !change) {
    console.error(USAGE)
    return 1
  }

  await migrate()
  if (list) {
    const users = await listUsers()
    if (users.length === 0) console.log('Пользователей нет')
    for (const user of users) {
      const extra = user.admin
        ? []
        : [user.can_view_logs && 'logs', user.can_view_users && 'users'].filter(Boolean)
      console.log(`${user.admin ? 'admin' : 'user '}  ${user.email}${extra.length ? `  [${extra.join(', ')}]` : ''}`)
    }
    return 0
  }

  const user = await setAdminByEmail(emails[0]!, !revoke)
  if (!user) {
    console.error(`Пользователь ${emails[0]} не найден. Список: --list`)
    return 1
  }
  console.log(`${user.email}: ${user.admin ? 'администратор' : 'обычный пользователь'}`)
  return 0
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err)
    process.exit(1)
  },
)
