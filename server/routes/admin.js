import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, auditLog, authenticate, HttpError, requireRoles, ROLE_NAMES } from '../lib/auth.js'
import { optionalId, pagination, parseBody, parseQuery } from '../lib/validate.js'
import { userDto } from '../lib/serialize.js'
import { invalidateSettings, settingsObject } from '../lib/settings.js'

const router = Router()
router.use(authenticate)

const userInclude = {
  role: true, branch: true,
  guardianStudents: { include: { student: { select: { id: true, nis: true, fullName: true } } } },
  portalStudent: { select: { id: true, nis: true, fullName: true } },
}

const roleNames = ROLE_NAMES

const userSchema = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi.').max(120),
  username: z.string().trim().min(3, 'Username minimal 3 karakter.').max(60).regex(/^[a-zA-Z0-9._-]+$/, 'Username hanya boleh huruf, angka, titik, garis bawah, dan strip.'),
  email: z.string().trim().email('Email tidak valid.').max(160),
  password: z.string().min(8, 'Password minimal 8 karakter.').max(128).optional(),
  role: z.enum(roleNames),
  branchId: optionalId,
  studentId: optionalId,
  canTeach: z.coerce.boolean().optional(),
  status: z.enum(['AKTIF', 'NONAKTIF']).optional(),
})

router.get('/users', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({ search: z.string().trim().optional(), role: z.string().optional(), branchId: optionalId }), req.query)
  const where = {}
  if (query.search) where.OR = [{ name: { contains: query.search } }, { username: { contains: query.search } }, { email: { contains: query.search } }]
  if (query.role) where.role = { name: query.role }
  if (query.branchId) where.branchId = query.branchId
  const [total, items] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where, include: userInclude, orderBy: { name: 'asc' },
      skip: (query.page - 1) * query.pageSize, take: query.pageSize,
    }),
  ])
  res.json({ items: items.map(userDto), total, page: query.page, pageSize: query.pageSize, pageCount: Math.max(1, Math.ceil(total / query.pageSize)) })
}))

const resolveUserRelations = async (body, existingId = null) => {
  const role = await prisma.role.findUnique({ where: { name: body.role } })
  if (!role) throw new HttpError(422, 'Role tidak ditemukan.', 'VALIDATION_ERROR')
  let branchId = body.branchId || null
  let studentId = body.studentId || null
  if (body.role === 'ADMIN') {
    if (!branchId) throw new HttpError(422, 'Admin wajib ditugaskan ke cabang.', 'VALIDATION_ERROR')
    const branch = await prisma.branch.findUnique({ where: { id: branchId } })
    if (!branch) throw new HttpError(422, 'Cabang tidak ditemukan.', 'VALIDATION_ERROR')
  }
  if (body.role === 'WALI_MURID') {
    branchId = null
    if (!studentId && !existingId) throw new HttpError(422, 'Akun wali wajib dihubungkan ke satu santri.', 'VALIDATION_ERROR')
    if (studentId) {
      const student = await prisma.student.findUnique({ where: { id: studentId } })
      if (!student) throw new HttpError(422, 'Santri tidak ditemukan.', 'VALIDATION_ERROR')
      const linked = await prisma.guardianStudent.findUnique({ where: { studentId } })
      if (linked && linked.userId !== existingId) throw new HttpError(409, 'Santri sudah terhubung ke akun wali lain.', 'GUARDIAN_DUPLICATE')
    }
  }
  if (body.role === 'SUPER_ADMIN') branchId = null
  return { role, branchId, studentId }
}

const assertUniqueUser = async (body, existingId = null) => {
  const duplicates = await prisma.user.findMany({
    where: { OR: [{ username: body.username }, { email: body.email }] },
    select: { id: true, username: true, email: true },
  })
  const clash = duplicates.find((item) => item.id !== existingId)
  if (clash) {
    throw new HttpError(409, clash.username === body.username ? 'Username sudah digunakan.' : 'Email sudah digunakan.', 'USER_DUPLICATE')
  }
}

router.post('/users', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(userSchema.extend({ password: z.string().min(8, 'Password minimal 8 karakter.').max(128) }), req.body)
  const { role, branchId, studentId } = await resolveUserRelations(body)
  await assertUniqueUser(body)
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        name: body.name, username: body.username, email: body.email,
        passwordHash: await bcrypt.hash(body.password, 12),
        roleId: role.id, branchId,
        portalStudentId: null,
        canTeach: body.canTeach || body.role === 'ADMIN',
        status: body.status || 'AKTIF',
      },
      include: userInclude,
    })
    if (body.role === 'WALI_MURID' && studentId) {
      await tx.guardianStudent.create({ data: { userId: created.id, studentId, relationship: 'Wali' } })
    }
    return tx.user.findUnique({ where: { id: created.id }, include: userInclude })
  })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'users', recordId: user.id, newValues: userDto(user) })
  res.status(201).json({ item: userDto(user) })
}))

router.patch('/users/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.user.findUnique({ where: { id: req.params.id }, include: userInclude })
  if (!existing) throw new HttpError(404, 'Pengguna tidak ditemukan.', 'USER_NOT_FOUND')
  const body = parseBody(userSchema.partial(), req.body)
  if (req.user?.id === existing.id && body.role && body.role !== existing.role.name) {
    throw new HttpError(403, 'Anda tidak dapat mengubah role akun sendiri.', 'SELF_ROLE_FORBIDDEN')
  }
  const merged = {
    name: body.name || existing.name,
    username: body.username || existing.username,
    email: body.email || existing.email,
    role: body.role || existing.role.name,
    branchId: body.branchId !== undefined ? body.branchId : existing.branchId,
    studentId: body.studentId !== undefined ? body.studentId : existing.guardianStudents[0]?.studentId || null,
    canTeach: body.canTeach !== undefined ? body.canTeach : existing.canTeach,
    status: body.status || existing.status,
  }
  const { role, branchId, studentId } = await resolveUserRelations(merged, existing.id)
  await assertUniqueUser(merged, existing.id)
  const user = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: existing.id },
      data: {
        name: merged.name, username: merged.username, email: merged.email,
        roleId: role.id, branchId,
        portalStudentId: null,
        canTeach: merged.canTeach, status: merged.status,
        ...(body.password ? { passwordHash: await bcrypt.hash(body.password, 12) } : {}),
      },
    })
    if (role.name === 'WALI_MURID') {
      if (studentId) {
        await tx.guardianStudent.upsert({
          where: { userId: existing.id },
          update: { studentId, relationship: 'Wali' },
          create: { userId: existing.id, studentId, relationship: 'Wali' },
        })
      }
    } else {
      await tx.guardianStudent.deleteMany({ where: { userId: existing.id } })
    }
    return tx.user.findUnique({ where: { id: existing.id }, include: userInclude })
  })
  await auditLog(prisma, req, { action: 'UPDATE', tableName: 'users', recordId: user.id, oldValues: userDto(existing), newValues: userDto(user) })
  res.json({ item: userDto(user) })
}))

router.post('/users/:id/reset-password', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(z.object({ newPassword: z.string().min(8, 'Password minimal 8 karakter.').max(128) }), req.body)
  const existing = await prisma.user.findUnique({ where: { id: req.params.id } })
  if (!existing) throw new HttpError(404, 'Pengguna tidak ditemukan.', 'USER_NOT_FOUND')
  await prisma.user.update({ where: { id: existing.id }, data: { passwordHash: await bcrypt.hash(body.newPassword, 12) } })
  await prisma.passwordReset.create({
    data: {
      userId: existing.id,
      tokenHash: `admin-reset-${Date.now()}-${existing.id}`,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      usedAt: new Date(),
    },
  })
  await auditLog(prisma, req, { action: 'RESET_PASSWORD', tableName: 'users', recordId: existing.id })
  res.json({ ok: true, message: 'Password berhasil direset. Sampaikan password baru secara aman.' })
}))

router.get('/settings', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (_req, res) => {
  const rows = await prisma.appSetting.findMany({ orderBy: { settingKey: 'asc' } })
  res.json({ items: rows.map((row) => ({ key: row.settingKey, value: row.settingValue, valueType: row.valueType, description: row.description, updatedAt: row.updatedAt })) })
}))

router.put('/settings', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(z.object({
    items: z.array(z.object({
      key: z.string().min(1), value: z.union([z.string(), z.number(), z.boolean()]).transform(String),
    })).min(1),
  }), req.body)
  for (const item of body.items) {
    const existing = await prisma.appSetting.findUnique({ where: { settingKey: item.key } })
    if (!existing) throw new HttpError(404, `Pengaturan ${item.key} tidak ditemukan.`, 'SETTING_NOT_FOUND')
    if (existing.valueType === 'number' && !Number.isFinite(Number(item.value))) throw new HttpError(422, `${item.key} harus berupa angka.`, 'VALIDATION_ERROR')
    if (existing.valueType === 'boolean' && !['true', 'false'].includes(item.value)) throw new HttpError(422, `${item.key} harus true/false.`, 'VALIDATION_ERROR')
    await prisma.appSetting.update({ where: { settingKey: item.key }, data: { settingValue: item.value } })
  }
  invalidateSettings()
  await auditLog(prisma, req, { action: 'UPDATE', tableName: 'app_settings', newValues: body.items })
  res.json({ settings: await settingsObject() })
}))

router.get('/audit-logs', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    search: z.string().trim().optional(), tableName: z.string().trim().optional(), action: z.string().trim().optional(), userId: optionalId,
  }), req.query)
  const where = {}
  if (query.tableName) where.tableName = query.tableName
  if (query.action) where.action = query.action
  if (query.userId) where.userId = query.userId
  if (query.search) where.OR = [{ action: { contains: query.search } }, { tableName: { contains: query.search } }, { reason: { contains: query.search } }]
  const [total, items] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where, include: { user: { select: { name: true, username: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize, take: query.pageSize,
    }),
  ])
  res.json({
    items: items.map((log) => ({
      id: log.id, action: log.action, tableName: log.tableName, recordId: log.recordId,
      userName: log.user?.name || 'Sistem', username: log.user?.username || '-',
      oldValues: log.oldValues, newValues: log.newValues, reason: log.reason,
      ipAddress: log.ipAddress, createdAt: log.createdAt,
    })),
    total, page: query.page, pageSize: query.pageSize, pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
  })
}))

router.get('/notifications', asyncHandler(async (req, res) => {
  const items = await prisma.notification.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  res.json({
    items,
    unreadCount: items.filter((item) => !item.readAt).length,
  })
}))

router.post('/notifications/:id/read', asyncHandler(async (req, res) => {
  const item = await prisma.notification.findUnique({ where: { id: req.params.id } })
  if (!item || item.userId !== req.user.id) throw new HttpError(404, 'Notifikasi tidak ditemukan.', 'NOTIFICATION_NOT_FOUND')
  const updated = await prisma.notification.update({ where: { id: item.id }, data: { readAt: new Date() } })
  res.json({ item: updated })
}))

router.post('/notifications/read-all', asyncHandler(async (req, res) => {
  const result = await prisma.notification.updateMany({ where: { userId: req.user.id, readAt: null }, data: { readAt: new Date() } })
  res.json({ updated: result.count })
}))

export default router
