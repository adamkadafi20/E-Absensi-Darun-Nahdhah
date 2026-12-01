/* Menyiapkan database uji TANPA reset/drop/create database.
   Database e_absensi_darun_nahdhah_test harus sudah dibuat sebelumnya. */
import 'dotenv/config'
import { spawnSync } from 'node:child_process'
import { PrismaClient } from '@prisma/client'
import { assertTestDatabase, databaseNameFromUrl } from '../lib/db-target.js'

const testUrl = process.env.DATABASE_URL_TEST
const testName = assertTestDatabase(testUrl)
console.log(`[test] Target database pengujian: ${testName}`)

const adminClient = new PrismaClient({ datasources: { db: { url: testUrl } } })
try {
  const rows = await adminClient.$queryRawUnsafe(
    'SELECT SCHEMA_NAME AS name FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?', testName,
  )
  if (!rows.length) {
    throw new Error(`Database ${testName} belum ada. Buat manual melalui XAMPP/phpMyAdmin sebelum menjalankan test.`)
  }
  console.log(`[test] Database ${testName} ditemukan; tidak ada reset/drop yang dilakukan.`)
} finally {
  await adminClient.$disconnect()
}

const run = (command) => {
  const result = spawnSync(command, {
    shell: true,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: testUrl, NODE_ENV: 'test' },
  })
  if (result.status !== 0) throw new Error(`Perintah gagal: ${command}`)
}

run('node server/scripts/migrate.js --test')
if (process.env.SKIP_SEED === '1') {
  console.log('[test] SKIP_SEED=1 — seed dilewati; database uji yang sudah ada dipakai apa adanya.')
} else {
  run('node prisma/seed.js')
}
console.log(`[test] Migrasi selesai pada ${databaseNameFromUrl(testUrl)}.`)
