/* Menjalankan `prisma migrate deploy` hanya ke database yang sudah divalidasi.
   Tidak pernah membuat, mereset, atau menghapus database. */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { env } from '../env.js'

const isTestTarget = process.argv.includes('--test')
const url = isTestTarget ? env.databaseUrlTest : env.databaseUrl
const name = isTestTarget ? env.testDatabaseName : env.databaseName

console.log(`[migrate] Target database: ${name}`)

const prismaCli = fileURLToPath(new URL('../../node_modules/prisma/build/index.js', import.meta.url))
const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url },
})

if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)
console.log(`[migrate] Selesai pada ${name}.`)
