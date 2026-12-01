import { Router } from 'express'
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../db.js'
import {
  asyncHandler, authenticate, clearCookieOptions, cookieOptions, HttpError, publicUser, signSession, auditLog, ROLE_NAMES,
} from '../lib/auth.js'
import { parseBody } from '../lib/validate.js'
import { emailConfigured, sendPasswordResetEmail } from '../lib/mailer.js'
import { env } from '../env.js'

const router = Router()

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi.'),
  password: z.string().min(1, 'Password wajib diisi.'),
})

const userInclude = {
  role: true,
  branch: true,
  guardianStudents: { include: { student: { select: { id: true, nis: true, fullName: true, currentPoints: true } } } },
  portalStudent: { select: { id: true, nis: true, fullName: true, currentPoints: true } },
}

const buildSessionUser = (user) => ({
  ...publicUser(user),
  student: user.guardianStudents?.[0]?.student || null,
  permissions: permissionsFor(user.role.name),
})

// Tiga role kanonik. Izin di sini dipakai UI; keputusan akhir tetap ada di guard server.
const permissionsFor = (role) => {
  if (role === 'SUPER_ADMIN') return ['*']
  if (role === 'ADMIN') {
    return [
      'students:manage', 'attendance:manage', 'activities:manage', 'tahfidz:manage',
      'reports:create', 'dashboard:read', 'settings:read', 'notifications:read', 'learning:manage',
    ]
  }
  return [
    'students:read:self', 'attendance:read:self', 'tahfidz:read:self', 'reports:read:approved',
    'points:read:self', 'learning:read:self', 'notifications:read',
  ]
}

router.post('/login', asyncHandler(async (req, res) => {
  const body = parseBody(loginSchema, req.body)
  const user = await prisma.user.findUnique({
    where: { username: body.username },
    include: userInclude,
  })
  if (!user) throw new HttpError(401, 'Username atau password salah.', 'INVALID_CREDENTIALS')
  if (user.status !== 'AKTIF' || !ROLE_NAMES.includes(user.role.name)) {
    throw new HttpError(403, 'Akun Anda tidak aktif. Hubungi Super Admin.', 'ACCOUNT_INACTIVE')
  }
  const valid = await bcrypt.compare(body.password, user.passwordHash)
  if (!valid) throw new HttpError(401, 'Username atau password salah.', 'INVALID_CREDENTIALS')
  if (user.role.name === 'WALI_MURID' && !user.guardianStudents?.length) {
    throw new HttpError(403, 'Akun wali murid belum terhubung ke santri. Hubungi Super Admin.', 'GUARDIAN_NOT_LINKED')
  }
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
  res.cookie(env.cookieName, signSession(user), cookieOptions())
  await auditLog(prisma, { ...req, user }, { action: 'LOGIN', tableName: 'users', recordId: user.id })
  res.json({ user: buildSessionUser(user) })
}))

router.post('/logout', authenticate, asyncHandler(async (req, res) => {
  await auditLog(prisma, req, { action: 'LOGOUT', tableName: 'users', recordId: req.user.id })
  res.clearCookie(env.cookieName, clearCookieOptions())
  res.json({ ok: true })
}))

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  res.json({ user: buildSessionUser(req.user) })
}))

const forgotSchema = z.object({
  identifier: z.string().trim().min(1, 'Email atau username wajib diisi.'),
})

const resetSchema = z.object({
  token: z.string().trim().min(32, 'Token tidak valid.'),
  password: z.string().min(8, 'Password baru minimal 8 karakter.').max(128),
})

const genericResetMessage = 'Jika akun ditemukan, tautan pengaturan ulang telah dikirim.'

router.post('/forgot-password', asyncHandler(async (req, res) => {
  const body = parseBody(forgotSchema, req.body)
  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { email: body.identifier },
        { username: body.identifier },
      ],
    },
    select: { id: true, email: true, status: true },
  })

  // Jangan mengungkap keberadaan akun.
  if (!user || user.status !== 'AKTIF') return res.json({ ok: true, message: genericResetMessage })

  const token = crypto.randomBytes(32).toString('hex')
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
  await prisma.passwordReset.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt: new Date(Date.now() + env.resetTokenTtlMinutes * 60 * 1000),
    },
  })

  const sent = await sendPasswordResetEmail(user.email, token).catch(() => false)
  await auditLog(prisma, req, {
    action: 'PASSWORD_RESET_REQUEST', tableName: 'password_resets', recordId: user.id,
    reason: sent ? 'Email terkirim' : 'Email tidak terkirim',
  })

  const response = { ok: true, message: sent ? genericResetMessage : 'Email belum dikonfigurasi; gunakan token sekali pakai mode development.' }
  if (!sent && env.nodeEnv !== 'production' && env.allowDevResetToken) response.devToken = token
  return res.json(response)
}))

router.post('/reset-password', asyncHandler(async (req, res) => {
  const body = parseBody(resetSchema, req.body)
  const tokenHash = crypto.createHash('sha256').update(body.token).digest('hex')
  const record = await prisma.passwordReset.findUnique({ where: { tokenHash }, include: { user: true } })
  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    throw new HttpError(400, 'Token tidak valid atau sudah kedaluwarsa.', 'INVALID_RESET_TOKEN')
  }
  const passwordHash = await bcrypt.hash(body.password, 12)
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash, mustChangePassword: false } }),
    prisma.passwordReset.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: new Date() } }),
  ])
  await auditLog(prisma, req, {
    action: 'PASSWORD_RESET_COMPLETE', tableName: 'users', recordId: record.userId,
  })
  res.clearCookie(env.cookieName, clearCookieOptions())
  return res.json({ ok: true, message: 'Password berhasil diatur ulang. Silakan login kembali.' })
}))

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Password saat ini wajib diisi.'),
  newPassword: z.string().min(8, 'Password baru minimal 8 karakter.').max(128),
})

router.post('/change-password', authenticate, asyncHandler(async (req, res) => {
  const body = parseBody(changePasswordSchema, req.body)
  const user = await prisma.user.findUnique({ where: { id: req.user.id } })
  const valid = await bcrypt.compare(body.currentPassword, user.passwordHash)
  if (!valid) throw new HttpError(401, 'Password saat ini salah.', 'INVALID_PASSWORD')
  if (body.currentPassword === body.newPassword) throw new HttpError(422, 'Password baru harus berbeda dari password lama.', 'VALIDATION_ERROR')
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(body.newPassword, 12), mustChangePassword: false },
  })
  await auditLog(prisma, req, {
    action: 'CHANGE_PASSWORD', tableName: 'users', recordId: user.id,
    reason: user.mustChangePassword ? 'Kata sandi sementara diganti pada login pertama' : null,
  })
  res.clearCookie(env.cookieName, clearCookieOptions())
  res.json({ ok: true, message: 'Password berhasil diubah. Silakan login kembali.' })
}))

export default router
