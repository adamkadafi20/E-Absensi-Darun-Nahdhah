/* Diagnosa akun seed tanpa mencetak password, hash, token, atau isi .env. */
import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const databaseName = () => {
  const value = process.env.DATABASE_URL || ''
  return decodeURIComponent((value.split('?')[0].split('/').pop() || ''))
}

const accounts = [
  ['SUPER_ADMIN', process.env.SEED_SUPERADMIN_USERNAME, process.env.SEED_SUPERADMIN_PASSWORD],
  ['ADMIN', process.env.SEED_ADMIN_USERNAME, process.env.SEED_ADMIN_PASSWORD],
  ['WALI_MURID', process.env.SEED_WALI_USERNAME, process.env.SEED_WALI_PASSWORD],
]

const main = async () => {
  console.log(`[diagnosa] Database target: ${databaseName()}`)
  const users = await prisma.user.findMany({ include: { role: true, branch: true, guardianStudents: true } })
  console.log(`[diagnosa] Jumlah akun: ${users.length}`)
  for (const [roleName, username, password] of accounts) {
    const user = users.find((item) => item.username === username)
    if (!user) {
      console.log(`[diagnosa] ${roleName} (${username}): AKUN TIDAK ADA`)
      continue
    }
    const hashLooksValid = /^\$2[aby]\$/.test(user.passwordHash)
    const passwordMatches = password ? await bcrypt.compare(password, user.passwordHash) : null
    console.log([
      `[diagnosa] ${roleName} (${username})`,
      `role=${user.role?.name || '-'}`,
      `status=${user.status}`,
      `branch=${user.branch?.name || '-'}`,
      `hash=bcrypt(${hashLooksValid ? 'valid' : 'tidak valid'})`,
      `cocok_dengan_env=${passwordMatches === null ? 'env_tidak_ada' : passwordMatches ? 'YA' : 'TIDAK'}`,
      `wali_terhubung=${user.guardianStudents.length ? 'YA' : 'TIDAK'}`,
    ].join(' | '))
  }
}

main()
  .catch((error) => { console.error('[diagnosa] Gagal:', error.message); process.exitCode = 1 })
  .finally(async () => { await prisma.$disconnect() })
