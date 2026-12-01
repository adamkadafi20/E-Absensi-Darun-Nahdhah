// Pengaturan penugasan pengabsen sholat, waktu sholat per cabang, dan tampilan Wali.
// Semua kewenangan diverifikasi ulang di backend dari User/Role akun yang login.
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import {
  asyncHandler, auditLog, authenticate, HttpError, requireRoles,
} from '../lib/auth.js'
import {
  dateOnly, optionalDateOnly, optionalId, pagination, parseBody, parseDate, parseQuery, timeOnly,
} from '../lib/validate.js'
import { displayNameOf, userDto } from '../lib/serialize.js'
import { SHOLAT_PRAYERS } from '../lib/attendance.js'
import {
  JAKARTA_TIMEZONE, PRAYER_FIELDS, assignmentDto, findAssignments, guardianPrayerRows,
  jakartaNow, normalizeGuardianPrayer, resolveAdminAssignment, resolveGuardianPrayers,
  timeConfigDto,
} from '../lib/prayer.js'

const router = Router()
router.use(authenticate)

const GENDERS = ['IKHWAN', 'AKHWAT']
const STATUSES = ['AKTIF', 'NONAKTIF']

const assignmentInclude = {
  user: { include: { role: true } },
  creator: { select: { id: true, displayName: true, name: true, username: true } },
  branch: { select: { id: true, name: true } },
}

const roleOptions = async () => prisma.role.findMany({
  where: { name: { not: 'WALI_MURID' } },
  orderBy: { name: 'asc' },
})

const assignmentSchema = z.object({
  userId: z.string().min(1, 'Pengabsen wajib dipilih.'),
  branchId: z.string().min(1, 'Cabang wajib dipilih.'),
  gender: z.enum(GENDERS),
  date: dateOnly,
  status: z.enum(STATUSES).default('AKTIF'),
})

const assignmentPatchSchema = assignmentSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  'Tidak ada perubahan yang dikirim.',
)

const prayerTimeSchema = z.object({
  subuh: timeOnly,
  dzuhur: timeOnly,
  ashar: timeOnly,
  maghrib: timeOnly,
  isya: timeOnly,
})

const assertTarget = async ({ userId, branchId, gender }) => {
  const allowedRoles = (await roleOptions()).map((role) => role.name)
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { role: true, branch: true } })
  if (!user) throw new HttpError(404, 'Pengabsen tidak ditemukan.', 'USER_NOT_FOUND')
  if (user.status !== 'AKTIF') throw new HttpError(422, 'Pengabsen harus berstatus aktif.', 'USER_INACTIVE')
  if (!allowedRoles.includes(user.role.name)) {
    throw new HttpError(422, 'Wali Murid tidak boleh menjadi pengabsen.', 'GUARDIAN_NOT_ALLOWED')
  }
  const branch = await prisma.branch.findUnique({ where: { id: branchId } })
  if (!branch) throw new HttpError(404, 'Cabang tidak ditemukan.', 'BRANCH_NOT_FOUND')
  if (!GENDERS.includes(gender)) throw new HttpError(422, 'Kategori santri tidak dikenal.', 'VALIDATION_ERROR')
  return { user, branch }
}

const identityWhere = (values, excludeId = null) => ({
  userId: values.userId,
  branchId: values.branchId,
  genderCategory: values.gender,
  assignmentDate: parseDate(values.date),
  ...(excludeId ? { id: { not: excludeId } } : {}),
})

// Jadwal yang dibatalkan tetap disimpan. Jika dibuat lagi dengan identitas sama,
// baris lama diaktifkan kembali agar tidak ada duplikat NONAKTIF yang bentrok.
const findCancelledByIdentity = async (values) => prisma.prayerAttendanceAssignment.findFirst({
  where: { ...identityWhere(values), status: 'NONAKTIF' },
  include: assignmentInclude,
})

const assertNoConflict = async (values, excludeId = null) => {
  // Satu user hanya boleh memiliki satu penugasan aktif per tanggal, cabang, dan kategori.
  // Baris NONAKTIF lama tetap disimpan, tetapi identitas aktif baru tidak boleh bentrok.
  const conflict = await prisma.prayerAttendanceAssignment.findFirst({
    where: {
      userId: values.userId,
      branchId: values.branchId,
      genderCategory: values.gender,
      assignmentDate: parseDate(values.date),
      status: values.status,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    include: assignmentInclude,
  })
  if (conflict) throw new HttpError(409, 'Jadwal pengabsen bentrok dengan penugasan yang sudah ada.', 'ASSIGNMENT_CONFLICT', { existing: assignmentDto(conflict) })
  if (values.status === 'AKTIF') {
    const anyActive = await prisma.prayerAttendanceAssignment.findFirst({
      where: {
        userId: values.userId,
        assignmentDate: parseDate(values.date),
        status: 'AKTIF',
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      include: assignmentInclude,
    })
    if (anyActive) throw new HttpError(409, 'Pengabsen sudah memiliki jadwal aktif pada tanggal ini.', 'ASSIGNMENT_CONFLICT', { existing: assignmentDto(anyActive) })
  }
}

const loadAssignment = async (id) => {
  const row = await prisma.prayerAttendanceAssignment.findUnique({ where: { id }, include: assignmentInclude })
  if (!row) throw new HttpError(404, 'Jadwal pengabsen tidak ditemukan.', 'ASSIGNMENT_NOT_FOUND')
  return row
}

const loadBranch = async (branchId) => {
  const branch = await prisma.branch.findUnique({ where: { id: branchId } })
  if (!branch) throw new HttpError(404, 'Cabang tidak ditemukan.', 'BRANCH_NOT_FOUND')
  return branch
}

// Opsi berasal dari tabel User/Role/Branch. Tidak ada nama atau label peran hardcoded di UI.
router.get('/prayer-assignments/options', requireRoles('SUPER_ADMIN'), asyncHandler(async (_req, res) => {
  const [roles, users, branches] = await Promise.all([
    roleOptions(),
    prisma.user.findMany({
      where: { status: 'AKTIF', role: { name: { not: 'WALI_MURID' } } },
      include: { role: true, branch: true },
      orderBy: { name: 'asc' },
    }),
    prisma.branch.findMany({ where: { status: 'AKTIF' }, orderBy: { name: 'asc' } }),
  ])
  res.json({
    roles: roles.map((role) => ({ name: role.name, label: role.description || role.name })),
    users: users.map((user) => ({
      id: user.id, name: displayNameOf(user), displayName: displayNameOf(user), username: user.username,
      role: user.role.name, roleLabel: user.role.description || user.role.name,
      branchId: user.branchId, branchName: user.branch?.name || '',
    })),
    branches: branches.map((branch) => ({ id: branch.id, name: branch.name })),
    genders: GENDERS.map((value) => ({ value, label: value === 'IKHWAN' ? 'Ikhwan' : 'Akhwat' })),
    prayers: SHOLAT_PRAYERS,
    timezone: JAKARTA_TIMEZONE,
  })
}))

// Riwayat recordedBy dipakai Super Admin untuk filter, termasuk akun lama yang sudah nonaktif.
router.get('/prayer-assignments/recorders', requireRoles('SUPER_ADMIN'), asyncHandler(async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { OR: [{ status: 'AKTIF' }, { attendanceRecorded: { some: {} } }] },
    include: { role: true, branch: true, _count: { select: { attendanceRecorded: true } } },
    orderBy: { name: 'asc' },
  })
  const allowedRoles = (await roleOptions()).map((role) => role.name)
  const items = users.map((user) => ({
    ...userDto(user),
    roleLabel: user.role.description || userDto(user).roleLabel,
    branchName: user.branch?.name || '',
    hasHistory: user._count.attendanceRecorded > 0,
    recordCount: user._count.attendanceRecorded,
    eligible: user.status === 'AKTIF' && allowedRoles.includes(user.role.name),
  }))
  res.json({ items, total: items.length, timezone: JAKARTA_TIMEZONE })
}))

router.get('/prayer-assignments/my', asyncHandler(async (req, res) => {
  if (req.role === 'WALI_MURID') throw new HttpError(403, 'Wali Murid tidak memiliki jadwal pengabsen.', 'FORBIDDEN')
  const query = parseQuery(z.object({
    date: optionalDateOnly, from: optionalDateOnly, to: optionalDateOnly,
  }), req.query)
  const filters = query.date ? { date: query.date } : { from: query.from, to: query.to }
  const assignments = await findAssignments({ userId: req.user.id, activeOnly: true, ...filters })
  res.json({ role: req.role, timezone: JAKARTA_TIMEZONE, assignments, total: assignments.length })
}))
router.get('/prayer-assignments/me', asyncHandler(async (req, res) => {
  if (req.role === 'WALI_MURID') throw new HttpError(403, 'Wali Murid tidak memiliki jadwal pengabsen.', 'FORBIDDEN')
  const query = parseQuery(z.object({ date: optionalDateOnly }), req.query)
  const assignments = await findAssignments({ userId: req.user.id, activeOnly: true, ...(query.date ? { date: query.date } : {}) })
  res.json({ role: req.role, timezone: JAKARTA_TIMEZONE, assignments, total: assignments.length })
}))

router.get('/prayer-assignments', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    date: optionalDateOnly, from: optionalDateOnly, to: optionalDateOnly,
    branchId: optionalId, userId: optionalId,
    gender: z.enum(GENDERS).optional(), status: z.enum(STATUSES).optional(),
    all: z.coerce.boolean().optional(),
  }), req.query)
  const filters = query.date ? { date: query.date } : { from: query.from, to: query.to }
  const assignments = await findAssignments({
    ...filters, branchId: query.branchId, userId: query.userId,
    gender: query.gender, status: query.status, activeOnly: false,
  })
  res.json({
    items: query.all ? assignments : assignments.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    total: assignments.length,
    page: query.all ? 1 : query.page,
    pageSize: query.all ? assignments.length : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(assignments.length / query.pageSize)),
    timezone: JAKARTA_TIMEZONE,
  })
}))

router.get('/prayer-assignments/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  res.json({ item: assignmentDto(await loadAssignment(req.params.id)) })
}))

router.post('/prayer-assignments', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const values = parseBody(assignmentSchema, req.body)
  const { user } = await assertTarget(values)
  await assertNoConflict(values)
  const cancelled = values.status === 'AKTIF' ? await findCancelledByIdentity(values) : null
  const row = cancelled
    ? await prisma.prayerAttendanceAssignment.update({
      where: { id: cancelled.id },
      data: { status: 'AKTIF', userId: values.userId, roleSnapshot: user.role.name },
      include: assignmentInclude,
    })
    : await prisma.prayerAttendanceAssignment.create({
      data: {
        userId: values.userId,
        roleSnapshot: user.role.name,
        branchId: values.branchId,
        genderCategory: values.gender,
        assignmentDate: parseDate(values.date),
        status: values.status,
        createdBy: req.user.id,
      },
      include: assignmentInclude,
    })
  await auditLog(prisma, req, {
    action: 'CREATE_PRAYER_ASSIGNMENT', tableName: 'PrayerAttendanceAssignment', recordId: row.id,
    newValues: { ...assignmentDto(row), changedAt: new Date().toISOString() },
    reason: cancelled ? 'Penugasan aktif dibuat ulang dari jadwal yang pernah dibatalkan.' : null,
  })
  res.status(201).json({ item: assignmentDto(row) })
}))

router.patch('/prayer-assignments/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const current = await loadAssignment(req.params.id)
  const patch = parseBody(assignmentPatchSchema, req.body)
  const next = {
    userId: patch.userId ?? current.userId,
    branchId: patch.branchId ?? current.branchId,
    gender: patch.gender ?? current.gender,
    date: patch.date ?? assignmentDto(current).date,
    status: patch.status ?? current.status,
  }
  await assertTarget(next)
  await assertNoConflict(next, current.id)
  const row = await prisma.prayerAttendanceAssignment.update({
    where: { id: current.id },
    data: {
      userId: next.userId,
      branchId: next.branchId,
      genderCategory: next.gender,
      assignmentDate: parseDate(next.date),
      status: next.status,
    },
    include: assignmentInclude,
  })
  const cancelled = current.status === 'AKTIF' && next.status === 'NONAKTIF'
  await auditLog(prisma, req, {
    action: cancelled ? 'CANCEL_PRAYER_ASSIGNMENT' : 'UPDATE_PRAYER_ASSIGNMENT',
    tableName: 'PrayerAttendanceAssignment', recordId: row.id,
    oldValues: assignmentDto(current),
    newValues: { ...assignmentDto(row), changedAt: new Date().toISOString() },
    reason: cancelled ? 'Pembatalan jadwal pengabsen (data lama tetap disimpan).' : null,
  })
  res.json({ item: assignmentDto(row) })
}))

// Pembatalan lunak: jadwal lama tetap tersimpan untuk audit.
router.delete('/prayer-assignments/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const current = await loadAssignment(req.params.id)
  if (current.status === 'NONAKTIF') return res.json({ item: assignmentDto(current) })
  const duplicateCancelled = await prisma.prayerAttendanceAssignment.findFirst({
    where: {
      ...identityWhere(assignmentDto(current)),
      status: 'NONAKTIF',
    },
  })
  const cancelledDto = assignmentDto({ ...current, status: 'NONAKTIF' })
  // Duplikat jadwal batal dari data lama dihapus; jejak audit tetap tersimpan.
  if (duplicateCancelled) {
    await prisma.prayerAttendanceAssignment.delete({ where: { id: current.id } })
    await auditLog(prisma, req, {
      action: 'CANCEL_PRAYER_ASSIGNMENT', tableName: 'PrayerAttendanceAssignment', recordId: current.id,
      oldValues: assignmentDto(current),
      newValues: { ...cancelledDto, changedAt: new Date().toISOString() },
      reason: 'Pembatalan jadwal pengabsen (duplikat data lama dihapus, jejak audit tetap disimpan).',
    })
    return res.json({ item: cancelledDto })
  }
  const row = await prisma.prayerAttendanceAssignment.update({
    where: { id: current.id }, data: { status: 'NONAKTIF' }, include: assignmentInclude,
  })
  await auditLog(prisma, req, {
    action: 'CANCEL_PRAYER_ASSIGNMENT', tableName: 'PrayerAttendanceAssignment', recordId: row.id,
    oldValues: assignmentDto(current),
    newValues: { ...assignmentDto(row), changedAt: new Date().toISOString() },
    reason: 'Pembatalan jadwal pengabsen (data lama tetap disimpan).',
  })
  res.json({ item: assignmentDto(row) })
}))

// Frontend Admin memakai endpoint ini untuk mengunci cabang/kategori dari jadwal.
router.get('/prayer-attendance/assignment', asyncHandler(async (req, res) => {
  if (req.role === 'WALI_MURID') throw new HttpError(403, 'Wali Murid tidak memiliki penugasan pengabsen.', 'FORBIDDEN')
  const query = parseQuery(z.object({
    date: optionalDateOnly, branchId: optionalId, gender: z.enum(GENDERS).optional(), assignmentId: optionalId,
  }), req.query)
  const date = query.date || jakartaNow().date
  if (req.role === 'SUPER_ADMIN') {
    const assignments = await findAssignments({ date, activeOnly: true })
    return res.json({ role: req.role, date, locked: false, timezone: JAKARTA_TIMEZONE, assignments, assignment: null })
  }
  const { assignments, assignment } = await resolveAdminAssignment(req, {
    date, branchId: query.branchId, gender: query.gender, assignmentId: query.assignmentId,
  })
  res.json({
    role: req.role, date, locked: true, timezone: JAKARTA_TIMEZONE,
    branchId: assignment.branchId, gender: assignment.gender, assignmentId: assignment.id,
    assignments, assignment,
  })
}))

// Wali: lima waktu, read-only, hanya santri yang terhubung via GuardianStudent.
router.get('/guardian/prayer-attendance', requireRoles('WALI_MURID'), asyncHandler(async (req, res) => {
  const query = parseQuery(z.object({
    date: optionalDateOnly, prayerName: z.string().optional(),
  }), req.query)
  const date = query.date || jakartaNow().date
  const selected = normalizeGuardianPrayer(query.prayerName)
  const prayers = resolveGuardianPrayers(selected)
  const student = await prisma.student.findUnique({
    where: { id: req.studentId },
    select: { id: true, nis: true, fullName: true, gender: true, branchId: true },
  })
  if (!student) throw new HttpError(403, 'Akun wali belum terhubung ke santri yang valid.', 'GUARDIAN_NOT_LINKED')
  const day = parseDate(date)
  const records = await prisma.attendance.findMany({
    where: {
      studentId: student.id, attendanceType: 'SHOLAT', attendanceDate: day,
      prayerName: { in: SHOLAT_PRAYERS },
    },
    select: { prayerName: true, status: true, updatedAt: true },
  })
  const recordMap = new Map(records.map((record) => [record.prayerName, record]))
  const timeRow = student.branchId
    ? await prisma.prayerTime.findUnique({ where: { branchId: student.branchId } })
    : null
  const times = timeRow ? Object.fromEntries(SHOLAT_PRAYERS.map((prayer) => [prayer, timeRow[PRAYER_FIELDS[prayer]]])) : null
  const rows = guardianPrayerRows({ date, prayers, recordMap, times, now: jakartaNow() })
  res.json({
    role: req.role, readOnly: true, date, timezone: JAKARTA_TIMEZONE,
    student: { id: student.id, nis: student.nis, name: student.fullName, genderRaw: student.gender, branchId: student.branchId },
    timeConfigured: Boolean(timeRow),
    prayerName: selected,
    items: rows,
    prayers: rows,
  })
}))

router.get('/prayer-times', requireRoles('SUPER_ADMIN'), asyncHandler(async (_req, res) => {
  const [branches, times] = await Promise.all([
    prisma.branch.findMany({ orderBy: { name: 'asc' } }),
    prisma.prayerTime.findMany(),
  ])
  const timeMap = new Map(times.map((row) => [row.branchId, row]))
  const items = branches.map((branch) => timeConfigDto(timeMap.get(branch.id), branch.name))
  res.json({ items, total: items.length, timezone: JAKARTA_TIMEZONE })
}))

router.get('/prayer-times/:branchId', asyncHandler(async (req, res) => {
  if (req.role === 'WALI_MURID') throw new HttpError(403, 'Wali Murid tidak mengelola waktu sholat.', 'FORBIDDEN')
  if (req.role === 'ADMIN' && req.params.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Anda hanya boleh melihat waktu sholat cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  }
  const branch = await loadBranch(req.params.branchId)
  const row = await prisma.prayerTime.findUnique({ where: { branchId: branch.id } })
  res.json({ item: timeConfigDto(row, branch.name), timezone: JAKARTA_TIMEZONE })
}))

router.put('/prayer-times/:branchId', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const values = parseBody(prayerTimeSchema, req.body)
  const branch = await loadBranch(req.params.branchId)
  const oldRow = await prisma.prayerTime.findUnique({ where: { branchId: branch.id } })
  const row = await prisma.prayerTime.upsert({
    where: { branchId: branch.id },
    update: { ...values, updatedBy: req.user.id },
    create: { branchId: branch.id, ...values, updatedBy: req.user.id },
  })
  await auditLog(prisma, req, {
    action: 'UPSERT_PRAYER_TIME', tableName: 'PrayerTime', recordId: row.id,
    oldValues: oldRow ? timeConfigDto(oldRow, branch.name) : null,
    newValues: { ...timeConfigDto(row, branch.name), changedAt: new Date().toISOString() },
  })
  res.json({ item: timeConfigDto(row, branch.name) })
}))

export default router
