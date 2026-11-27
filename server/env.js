import 'dotenv/config'
import { assertPrimaryDatabase, assertTestDatabase, databaseNameFromUrl } from './lib/db-target.js'

const required = (key, fallback) => {
  const value = process.env[key] ?? fallback
  if (!value) throw new Error(`Environment variable ${key} wajib diisi. Lihat .env.example.`)
  return value
}

export const nodeEnv = process.env.NODE_ENV || 'development'
export const isTest = nodeEnv === 'test'

// Saat test, DATABASE_URL diganti ke database _test oleh env-setup.js.
export const databaseUrl = required('DATABASE_URL')
export const databaseName = isTest ? databaseNameFromUrl(databaseUrl) : assertPrimaryDatabase(databaseUrl)

export const databaseUrlTest = required('DATABASE_URL_TEST', 'mysql://root:@127.0.0.1:3306/e_absensi_darun_nahdhah_test')
export const testDatabaseName = assertTestDatabase(databaseUrlTest)

export const env = {
  nodeEnv,
  isTest,
  port: Number(process.env.PORT || 4000),
  databaseUrl,
  databaseName,
  databaseUrlTest,
  testDatabaseName,
  jwtSecret: required('JWT_SECRET'),
  cookieName: process.env.SESSION_COOKIE_NAME || 'dn_session',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 8),
  appOrigin: process.env.APP_ORIGIN || 'http://localhost:5173',
  trustProxy: String(process.env.TRUST_PROXY || 'false') === 'true',
  uploadDir: process.env.UPLOAD_DIR || 'server/uploads/evidence',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 5),
  resetTokenTtlMinutes: Number(process.env.RESET_TOKEN_TTL_MINUTES || 30),
  allowDevResetToken: String(process.env.ALLOW_DEV_RESET_TOKEN ?? 'true') === 'true',
  smtpUrl: process.env.SMTP_URL || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: String(process.env.SMTP_SECURE || 'false') === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPassword: process.env.SMTP_PASSWORD || '',
  mailFrom: process.env.MAIL_FROM || 'E-Absensi Darun Nahdhah <noreply@darunnahdhah.id>',
}

if (env.nodeEnv === 'production' && env.jwtSecret.includes('ganti-dengan')) {
  throw new Error('JWT_SECRET masih memakai nilai contoh. Ganti sebelum produksi.')
}
