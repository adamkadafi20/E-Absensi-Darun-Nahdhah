/* Menyiapkan environment pengujian. TIDAK pernah menyentuh database utama. */
import 'dotenv/config'
import { assertTestDatabase } from '../lib/db-target.js'

process.env.NODE_ENV = 'test'
const testUrl = process.env.DATABASE_URL_TEST
if (!testUrl) {
  throw new Error('DATABASE_URL_TEST wajib diisi di .env untuk menjalankan pengujian.')
}
assertTestDatabase(testUrl)
process.env.DATABASE_URL = testUrl
process.env.JWT_SECRET = process.env.TEST_JWT_SECRET || 'test-secret-only-for-integration-tests-0123456789'
process.env.APP_ORIGIN = process.env.APP_ORIGIN || 'http://localhost:5173'
process.env.UPLOAD_DIR = process.env.UPLOAD_DIR_TEST || 'server/uploads/evidence-test'
process.env.MAX_UPLOAD_MB = process.env.MAX_UPLOAD_MB || '5'
