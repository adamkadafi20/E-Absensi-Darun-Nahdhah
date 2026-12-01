import express from 'express'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import crypto from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import { env } from './env.js'
import { HttpError, authenticate, asyncHandler } from './lib/auth.js'
import authRoutes from './routes/auth.js'
import metaRoutes from './routes/meta.js'
import studentRoutes from './routes/students.js'
import orgRoutes from './routes/org.js'
import activityRoutes from './routes/activities.js'
import calendarRoutes from './routes/calendar.js'
import attendanceRoutes, { listAttendance } from './routes/attendance.js'
import prayerRoutes from './routes/prayer.js'
import tahfidzRoutes from './routes/tahfidz.js'
import reportRoutes from './routes/reports.js'
import rewardRoutes from './routes/rewards.js'
import adminRoutes from './routes/admin.js'
import dashboardRoutes from './routes/dashboard.js'
import learningRoutes from './routes/learning.js'

export const createApp = () => {
  const app = express()
  app.set('trust proxy', env.trustProxy)
  app.disable('x-powered-by')

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))

  // Satu origin utama, tetapi localhost/127.0.0.1 tetap konsisten saat development
  // dan smoke test memakai port Vite yang berbeda. Production hanya APP_ORIGIN.
  const isAllowedOrigin = (origin) => {
    if (!origin || origin === env.appOrigin) return true
    if (env.nodeEnv === 'production') return false
    try {
      const url = new URL(origin)
      return ['localhost', '127.0.0.1'].includes(url.hostname)
    } catch {
      return false
    }
  }
  app.use(cors({
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    credentials: true,
  }))

  app.use(express.json({ limit: '2mb' }))
  app.use(express.urlencoded({ extended: true, limit: '2mb' }))
  app.use(cookieParser())

  // Log diagnostik aman: tidak pernah mencatat body, cookie, token, atau kredensial.
  app.use((req, res, next) => {
    req.requestId = crypto.randomUUID()
    res.setHeader('X-Request-Id', req.requestId)
    const startedAt = Date.now()
    res.on('finish', () => {
      if (env.nodeEnv === 'test' && res.statusCode < 500) return
      console.log(JSON.stringify({
        time: new Date().toISOString(),
        requestId: req.requestId,
        method: req.method,
        endpoint: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Date.now() - startedAt,
        errorType: res.locals.errorType || null,
      }))
    })
    next()
  })

  // Endpoint publik pentru monitoring; harus sebelum router yang memakai authenticate.
  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'E-Absensi Darun Nahdhah', time: new Date().toISOString() }))

  app.use('/api/auth', rateLimit({
    windowMs: 15 * 60 * 1000, limit: env.nodeEnv === 'test' ? 100000 : 50,
    standardHeaders: true, legacyHeaders: false,
    message: { error: { message: 'Terlalu banyak percobaan login. Coba lagi nanti.', code: 'RATE_LIMITED' } },
  }), authRoutes)

  app.use('/api/meta', metaRoutes)
  app.use('/api/students', studentRoutes)
  app.use('/api', orgRoutes)
  app.use('/api', activityRoutes)
  app.use('/api/calendar', calendarRoutes)
  app.use('/api/attendance', attendanceRoutes)
  // Alias untuk filter Pengabsen; handler yang sama dengan /api/attendance.
  app.get('/api/prayer-attendance', authenticate, asyncHandler(listAttendance))
  app.use('/api', prayerRoutes)
  app.use('/api/tahfidz', tahfidzRoutes)
  app.use('/api/reports', reportRoutes)
  app.use('/api', rewardRoutes)
  app.use('/api', adminRoutes)
  app.use('/api', dashboardRoutes)
  app.use('/api/learning', learningRoutes)

  // Bukti laporan hanya bisa diakses pengguna terautentikasi (bukan static publik).
  app.get('/api/evidence/:filename', authenticate, asyncHandler(async (req, res) => {
    const safeName = path.basename(req.params.filename)
    const filePath = path.resolve(env.uploadDir, safeName)
    if (!filePath.startsWith(path.resolve(env.uploadDir)) || !fs.existsSync(filePath)) {
      throw new HttpError(404, 'Berkas tidak ditemukan.', 'FILE_NOT_FOUND')
    }
    res.sendFile(filePath)
  }))

  if (env.nodeEnv === 'production') {
    const dist = path.resolve('dist')
    if (fs.existsSync(dist)) {
      app.use(express.static(dist))
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) return next()
        return res.sendFile(path.join(dist, 'index.html'))
      })
    }
  }

  app.use((req, _res, next) => next(new HttpError(404, `Endpoint ${req.method} ${req.path} tidak ditemukan.`, 'NOT_FOUND')))

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, _next) => {
    const requestId = req.requestId || null
    const send = (status, message, code, details = null) => {
      res.locals.errorType = code
      return res.status(status).json({ error: { message, code, details, requestId } })
    }
    if (error instanceof HttpError) return send(error.status, error.message, error.code, error.details)
    if (error?.code === 'P2002') return send(409, 'Data duplikat. Periksa kembali nilai unik.', 'DUPLICATE', error.meta)
    if (error?.code === 'P2025') return send(404, 'Data tidak ditemukan.', 'NOT_FOUND')
    if (error?.code === 'LIMIT_FILE_SIZE') return send(413, `Ukuran berkas maksimal ${env.maxUploadMb} MB.`, 'FILE_TOO_LARGE')
    if (error?.name === 'MulterError') return send(422, 'Berkas unggahan tidak valid.', 'UPLOAD_ERROR')
    if (error?.type === 'entity.too.large') return send(413, 'Payload terlalu besar.', 'PAYLOAD_TOO_LARGE')
    if (error?.type === 'entity.parse.failed') return send(400, 'Format JSON tidak valid.', 'INVALID_JSON')
    return send(500, 'Terjadi kesalahan pada server.', 'INTERNAL_ERROR')
  })

  return app
}

export default createApp
