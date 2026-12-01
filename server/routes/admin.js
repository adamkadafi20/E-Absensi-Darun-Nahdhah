import crypto from 'node:crypto'
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, auditLog, authenticate, HttpError, requireRoles, ROLE_NAMES } from '../lib/auth.js'
import { optionalId, pagination, parseBody, parseQuery } from '../lib/validate.js'
import { displayNameOf, userDto } from '../lib/serialize.js'
import { invalidateSettings, settingsObject } from '../lib/settings.js'
import { provisionExistingStudent } from '../lib/guardian.js'

const router = Router()
router.use(authenticate)

const MANAGED_ROLES = ['SUPER_ADMIN', 'ADMIN']
const ACCOUNT_STATUSES = ['AKTIF', 'NONAKTIF']
const usernameSchema = z.string().trim().min(3, 'Username minimal 3 karakter.').max(60)
  .regex(/^[a-zA-Z0-9._-]+$/, 'Username hanya boleh huruf, angka, titik, garis bawah, dan strip.')

// Nama tampilan boleh memuat spasi dan gelar, tetapi tidak boleh multibaris.
const displayNameSchema = z.string().trim().min(2, 'Nama tampilan minimal 2 karakter.').max(100, 'Nama tampilan maksimal 100 karakter.')
  .refine((value) => !/[\r\n\t]/.test(value), 'Nama tampilan tidak boleh mengandung baris baru.')

const userInclude = {
  role: true,
  branch: true,
  guardianStudents: {
    include: {
      student: {
        include: { branch: { select: { name: true } }, dormitory: { select: { name: true } } },
      },
    },
  },
  portalStudent: {
    include: { branch: { select: { name: true } }, dormitory: { select: { name: true } } },
  },
}

const loadUser = (id) => prisma.user.findUnique({ where: { id }, include: userInclude })

const roleIdFor = async (name) => {
  const role = await prisma.role.findUnique({ where: { name } })
  if (!role || !ROLE_NAMES.includes(role.name)) throw new HttpError(422, 'Role tidak ditemukan.', 'VALIDATION_ERROR')
  return role.id
}

const assertUsernameAvailable = async (username, existingId = null) => {
  const clash = await prisma.user.findUnique({ where: { username } })
  if (clash && clash.id !== existingId) throw new HttpError(409, 'Username sudah digunakan.', 'USER_DUPLICATE')
}

const roleCounts = async () => {
  const [roles, active] = await Promise.all([
    prisma.role.findMany({ where: { name: { in: ROLE_NAMES } }, include: { _count: { select: { users: true } } } }),
    prisma.user.groupBy({ by: ['roleId'], where: { status: 'AKTIF' }, _count: { _all: true } }),
  ])
  const activeByRole = new Map(active.map((row) => [row.roleId, row._count._all]))
  const result = { SUPER_ADMIN: { total: 0, aktif: 0 }, ADMIN: { total: 0, aktif: 0 }, WALI_MURID: { total: 0, aktif: 0 } }
  roles.forEach((role) => {
    result[role.name] = { total: role._count.users, aktif: activeByRole.get(role.id) || 0 }
  })
  return result
}

router.get('/users/counts', requireRoles('SUPER_ADMIN'), asyncHandler(async (_req, res) => {
  res.json({ counts: await roleCounts() })
}))

// Pratinjau provisioning Wali Murid untuk santri lama. Tidak mengubah data.
const buildProvisioningPreview = async () => {
  const [students, users] = await Promise.all([
    prisma.student.findMany({
      include: {
        guardians: { include: { user: { include: { role: true } } } },
        branch: { select: { name: true } },
        dormitory: { select: { name: true } },
      },
      orderBy: { fullName: 'asc' },
    }),
    prisma.user.findMany({
      include: { role: true, guardianStudents: { select: { studentId: true } } },
    }),
  ])
  // Kolom username memakai collation case-insensitive; kunci pratinjau
  // dinormalisasi agar konflik huruf besar/kecil tidak terlewat.
  const usernameKey = (value) => String(value || '').toLowerCase()
  const byUsername = new Map(users.map((user) => [usernameKey(user.username), user]))
  const candidates = []
  const migrationCandidates = []
  const conflicts = []
  let alreadyCount = 0

  students.forEach((student) => {
    const entry = {
      studentId: student.id, studentName: student.fullName, nis: student.nis,
      branch: student.branch?.name || null, dormitory: student.dormitory?.name || null,
    }
    const link = student.guardians?.[0]
    if (link) {
      if (link.user.role.name !== 'WALI_MURID') {
        conflicts.push({ ...entry, reason: 'Relasi guardian bukan WALI_MURID.', code: 'GUARDIAN_ROLE_CONFLICT' })
      } else if (link.user.username === student.nis) {
        alreadyCount += 1
      } else {
        const clash = byUsername.get(usernameKey(student.nis))
        migrationCandidates.push({
          ...entry, currentUsername: link.user.username,
          conflict: clash && clash.id !== link.user.id ? `Username ${student.nis} sudah dipakai akun lain.` : null,
        })
      }
      return
    }
    const clash = byUsername.get(usernameKey(student.nis))
    if (clash && (clash.role.name !== 'WALI_MURID' || clash.guardianStudents?.length)) {
      conflicts.push({
        ...entry,
        reason: `Username ${student.nis} sudah dipakai ${clash.role.name}${clash.guardianStudents?.length ? ' yang terhubung ke santri lain' : ''}.`,
        code: 'USERNAME_CONFLICT',
      })
      return
    }
    candidates.push({ ...entry, action: clash ? 'link' : 'create' })
  })

  return {
    total: students.length,
    alreadyCount,
    migrationCount: migrationCandidates.length,
    conflictCount: conflicts.length,
    toCreateCount: candidates.filter((item) => item.action === 'create').length,
    toLinkCount: candidates.filter((item) => item.action === 'link').length,
    candidates,
    migrationCandidates,
    conflicts,
  }
}

router.get('/users/provisioning/preview', requireRoles('SUPER_ADMIN'), asyncHandler(async (_req, res) => {
  res.json({ preview: await buildProvisioningPreview() })
}))

router.post('/users/provisioning/bulk', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(z.object({
    migrateLegacyUsernames: z.coerce.boolean().optional().default(false),
  }), req.body)
  const students = await prisma.student.findMany({ select: { id: true, nis: true, fullName: true } })
  const result = {
    total: students.length, created: 0, linked: 0, migrated: 0, already: 0,
    migrationPending: 0, conflicts: [],
  }

  // Satu transaksi per santri: konflik pada satu baris tidak membatalkan
  // santri lain dan proses dapat dijalankan ulang (idempoten).
  for (const student of students) {
    try {
      const outcome = await prisma.$transaction((tx) => provisionExistingStudent(tx, student.id, {
        migrateLegacyUsernames: body.migrateLegacyUsernames,
      }))
      if (outcome.status === 'already') result.already += 1
      else if (outcome.status === 'migration_pending') result.migrationPending += 1
      else result[outcome.status] = (result[outcome.status] || 0) + 1

      if (['created', 'linked', 'migrated'].includes(outcome.status)) {
        await auditLog(prisma, req, {
          action: outcome.status === 'created' ? 'CREATE_GUARDIAN' : 'UPDATE',
          tableName: 'users', recordId: outcome.id,
          oldValues: outcome.before || null,
          newValues: outcome.after || { username: outcome.username, mustChangePassword: true },
          reason: `Provisioning Wali Murid untuk NIS ${student.nis}`,
        })
      }
    } catch (error) {
      result.conflicts.push({
        studentId: student.id, nis: student.nis, studentName: student.fullName,
        code: error.code || 'PROVISIONING_FAILED', reason: error.message,
      })
    }
  }

  res.json({
    ok: true,
    result,
    message: `Provisioning selesai: ${result.created} akun dibuat, ${result.linked} akun dihubungkan, ${result.migrated} akun dimigrasi, ${result.conflicts.length} konflik.`,
  })
}))

router.get('/users', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    search: z.string().trim().optional(),
    role: z.enum(ROLE_NAMES).optional(),
    branchId: optionalId,
    status: z.enum(ACCOUNT_STATUSES).optional(),
    all: z.coerce.boolean().optional(),
  }), req.query)
  const where = {}
  if (query.search) {
    where.OR = [
      { username: { contains: query.search } },
      { name: { contains: query.search } },
      { guardianStudents: { some: { student: { nis: { contains: query.search } } } } },
      { guardianStudents: { some: { student: { fullName: { contains: query.search } } } } },
    ]
  }
  if (query.role) where.role = { name: query.role }
  if (query.branchId) where.branchId = query.branchId
  if (query.status) where.status = query.status
  const [total, items] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where, include: userInclude, orderBy: { username: 'asc' },
      ...(query.all ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    }),
  ])
  res.json({
    items: items.map(userDto), total,
    page: query.all ? 1 : query.page,
    pageSize: query.all ? total : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(total / query.pageSize)),
    counts: await roleCounts(),
  })
}))

// Form Tambah Pengguna hanya menerima Super Admin / Admin. Wali otomatis dari NIS.
const createUserSchema = z.object({
  displayName: displayNameSchema.optional(),
  username: usernameSchema,
  password: z.string().min(8, 'Password minimal 8 karakter.').max(128),
  role: z.enum(MANAGED_ROLES),
  branchId: optionalId,
})

router.post('/users', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(createUserSchema, req.body)
  await assertUsernameAvailable(body.username)
  const roleId = await roleIdFor(body.role)
  let branchId = null
  if (body.role === 'ADMIN') {
    if (!body.branchId) throw new HttpError(422, 'Admin wajib ditugaskan ke cabang.', 'VALIDATION_ERROR')
    const branch = await prisma.branch.findUnique({ where: { id: body.branchId } })
    if (!branch) throw new HttpError(422, 'Cabang tidak ditemukan.', 'VALIDATION_ERROR')
    branchId = branch.id
  }
  const displayName = body.displayName || body.username
  const user = await prisma.user.create({
    data: {
      name: displayName,
      displayName,
      username: body.username,
      email: null,
      passwordHash: await bcrypt.hash(body.password, 12),
      roleId,
      branchId,
      status: 'AKTIF',
      mustChangePassword: false,
      canTeach: body.role === 'ADMIN',
    },
    include: userInclude,
  })
  await auditLog(prisma, req, {
    action: 'CREATE', tableName: 'users', recordId: user.id,
    newValues: { ...userDto(user), password: undefined },
  })
  res.status(201).json({ item: userDto(user) })
}))

router.get('/users/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const user = await loadUser(req.params.id)
  if (!user) throw new HttpError(404, 'Pengguna tidak ditemukan.', 'USER_NOT_FOUND')
  res.json({ item: userDto(user) })
}))

const updateUserSchema = z.object({
  displayName: displayNameSchema.optional(),
  username: usernameSchema.optional(),
  password: z.string().min(8, 'Password minimal 8 karakter.').max(128).optional(),
  role: z.enum(MANAGED_ROLES).optional(),
  branchId: z.string().min(1).nullable().optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
  canTeach: z.coerce.boolean().optional(),
})

router.patch('/users/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const existing = await loadUser(req.params.id)
  if (!existing) throw new HttpError(404, 'Pengguna tidak ditemukan.', 'USER_NOT_FOUND')
  const body = parseBody(updateUserSchema, req.body)
  const roleName = existing.role.name
  const isManaged = roleName !== 'WALI_MURID'
  const data = {}

  // Nama tampilan diubah sendiri. Tidak menyentuh username/password/role/cabang.
  if (body.displayName && body.displayName !== existing.displayName) {
    data.displayName = body.displayName
    data.name = body.displayName
  }

  // Username diubah sendiri. Validasi format sudah dilakukan oleh schema.
  if (body.username && body.username !== existing.username) {
    if (roleName === 'WALI_MURID') {
      const nis = existing.guardianStudents?.[0]?.student?.nis
      if (body.username !== nis) {
        throw new HttpError(422, 'Username Wali Murid harus sama dengan NIS santri yang terhubung.', 'GUARDIAN_USERNAME_IMMUTABLE')
      }
    }
    await assertUsernameAvailable(body.username, existing.id)
    data.username = body.username
  }

  let effectiveRole = roleName
  if (body.role && body.role !== roleName) {
    if (!isManaged) throw new HttpError(422, 'Role akun Wali Murid tidak diubah dari halaman ini.', 'VALIDATION_ERROR')
    if (roleName === 'SUPER_ADMIN' && body.role !== 'SUPER_ADMIN') {
      const activeCount = await prisma.user.count({ where: { roleId: existing.roleId, status: 'AKTIF' } })
      if (activeCount <= 1) throw new HttpError(403, 'Super Admin aktif terakhir tidak dapat diubah perannya.', 'LAST_SUPER_ADMIN_FORBIDDEN')
    }
    effectiveRole = body.role
    data.roleId = await roleIdFor(body.role)
    data.canTeach = body.canTeach !== undefined ? body.canTeach : body.role === 'ADMIN'
  }

  let branchId = existing.branchId
  if (body.branchId !== undefined) {
    if (effectiveRole !== 'ADMIN') throw new HttpError(422, 'Cabang hanya berlaku untuk akun Admin.', 'VALIDATION_ERROR')
    if (!body.branchId) throw new HttpError(422, 'Admin wajib ditugaskan ke cabang.', 'VALIDATION_ERROR')
    const branch = await prisma.branch.findUnique({ where: { id: body.branchId } })
    if (!branch) throw new HttpError(422, 'Cabang tidak ditemukan.', 'VALIDATION_ERROR')
    branchId = branch.id
  }
  if (effectiveRole === 'ADMIN' && !branchId) throw new HttpError(422, 'Admin wajib ditugaskan ke cabang.', 'VALIDATION_ERROR')
  if (effectiveRole === 'SUPER_ADMIN') branchId = null
  if (branchId !== existing.branchId) data.branchId = branchId
  if (body.canTeach !== undefined && body.role === undefined) data.canTeach = body.canTeach

  if (body.password) {
    data.passwordHash = await bcrypt.hash(body.password, 12)
    data.mustChangePassword = false
  }

  if (body.status === 'NONAKTIF') {
    if (req.user.id === existing.id) throw new HttpError(403, 'Anda tidak dapat menonaktifkan akun sendiri.', 'SELF_DEACTIVATE_FORBIDDEN')
    if (roleName === 'SUPER_ADMIN') {
      const activeCount = await prisma.user.count({ where: { roleId: existing.roleId, status: 'AKTIF' } })
      if (activeCount <= 1) throw new HttpError(403, 'Super Admin aktif terakhir tidak dapat dinonaktifkan.', 'LAST_SUPER_ADMIN_FORBIDDEN')
    }
  }
  if (body.status) data.status = body.status

  const user = await prisma.user.update({
    where: { id: existing.id },
    data,
    include: userInclude,
  })
  await auditLog(prisma, req, {
    action: 'UPDATE', tableName: 'users', recordId: user.id,
    oldValues: userDto(existing), newValues: userDto(user),
  })
  res.json({ item: userDto(user) })
}))

router.post('/users/:id/reset-password', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(z.object({ newPassword: z.string().min(8).max(128).optional() }), req.body)
  const existing = await loadUser(req.params.id)
  if (!existing) throw new HttpError(404, 'Pengguna tidak ditemukan.', 'USER_NOT_FOUND')

  const isWali = existing.role.name === 'WALI_MURID'
  const nis = isWali ? existing.guardianStudents?.[0]?.student?.nis : null
  if (isWali && !nis) throw new HttpError(409, 'Santri terkait tidak ditemukan.', 'GUARDIAN_NOT_LINKED')
  const temporaryPassword = isWali ? nis : body.newPassword
  if (!temporaryPassword) throw new HttpError(422, 'Password baru minimal 8 karakter.', 'VALIDATION_ERROR')

  await prisma.$transaction([
    prisma.user.update({
      where: { id: existing.id },
      data: {
        passwordHash: await bcrypt.hash(temporaryPassword, 12),
        mustChangePassword: isWali,
      },
    }),
    prisma.passwordReset.create({
      data: {
        userId: existing.id,
        tokenHash: `admin-reset-${Date.now()}-${crypto.randomUUID()}-${existing.id}`,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        usedAt: new Date(),
      },
    }),
  ])
  await auditLog(prisma, req, {
    action: 'RESET_PASSWORD', tableName: 'users', recordId: existing.id,
    reason: isWali ? 'Password Wali Murid direset ke NIS dan wajib diganti' : 'Password direset Super Admin',
  })
  const response = {
    ok: true,
    message: isWali
      ? 'Password Wali Murid direset ke NIS. Wali wajib menggantinya pada login berikutnya.'
      : 'Password berhasil direset. Sampaikan password baru secara aman.',
  }
  // Password sementara hanya dikirim ke Super Admin yang melakukan reset.
  if (isWali) response.temporaryPassword = temporaryPassword
  res.json(response)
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
      where, include: { user: { select: { displayName: true, name: true, username: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize, take: query.pageSize,
    }),
  ])
  res.json({
    items: items.map((log) => ({
      id: log.id, action: log.action, tableName: log.tableName, recordId: log.recordId,
      userName: log.user ? displayNameOf(log.user) : 'Sistem', username: log.user?.username || '-',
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
