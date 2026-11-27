/* Uji endpoint login untuk akun seed. Tidak mencetak cookie/token/password. */
import 'dotenv/config'
import request from 'supertest'
import { createApp } from '../app.js'
import { databaseNameFromUrl } from '../lib/db-target.js'
import { env } from '../env.js'

const app = createApp()
const accounts = [
  ['SUPER_ADMIN', process.env.SEED_SUPERADMIN_USERNAME, process.env.SEED_SUPERADMIN_PASSWORD],
  ['ADMIN', process.env.SEED_ADMIN_USERNAME, process.env.SEED_ADMIN_PASSWORD],
  ['WALI_MURID', process.env.SEED_WALI_USERNAME, process.env.SEED_WALI_PASSWORD],
]

console.log(`[login check] Database: ${databaseNameFromUrl(env.databaseUrl)} | origin: ${env.appOrigin}`)
let failed = false
for (const [expectedRole, username, password] of accounts) {
  const agent = request.agent(app)
  const response = await agent.post('/api/auth/login').send({ username, password })
  const role = response.body?.user?.role
  const ok = response.status === 200 && role === expectedRole
  if (!ok) failed = true
  console.log(`[login check] ${username}: HTTP ${response.status} | role=${role || '-'} | ${ok ? 'LULUS' : `GAGAL (${response.body?.error?.code || 'tanpa kode'})`}`)
  if (ok) {
    const me = await agent.get('/api/auth/me')
    console.log(`[login check] ${username}: /auth/me HTTP ${me.status} | sesi=${me.status === 200 ? 'valid' : 'tidak valid'}`)
  }
}
process.exitCode = failed ? 1 : 0
