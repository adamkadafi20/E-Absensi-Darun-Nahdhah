import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import {
  asyncHandler, auditLog, authenticate, HttpError, requireRoles,
  attendanceScopeWhere, studentScopeWhere,
} from '../lib/auth.js'
import { dateOnly, optionalDateOnly, optionalId, pagination, parseBody, parseDate, parseQuery } from '../lib/validate.js'
import { attendanceDto, attendanceLabel } from '../lib/serialize.js'
import {
  SHOLAT_INPUT_STATUSES, normalizePrayer, normalizeAttendanceStatus,
} from '../lib/attendance.js'
import {
  assertRecorderAllowed, jakartaNow, prayerLabel, resolveAdminAssignment,
} from '../lib/prayer.js'

const router = Router()
router.use(authenticate)

const todayKey = () => jakartaNow().date

const resolvePrayer = (value) => {
  const prayer = normalizePrayer(value)
  if (!prayer) throw new HttpError(422, 'Jenis sholat tidak dikenal.', 'VALIDATION_ERROR')
  return prayer
}

const buildWhere = (req, query) => {
  const where = { ...attendanceScopeWhere(req) }
  if (query.type) where.attendanceType = query.type
  if (query.date) where.attendanceDate = parseDate(query.date)
  else if (query.from || query.to) {
    where.attendanceDate = {
      ...(query.from ? { gte: parseDate(query.from) } : {}),
      ...(query.to ? { lte: parseDate(query.to) } : {}),
    }
  }
  if (query.activityId) where.activityId = query.activityId
  if (query.prayerName) where.prayerName = resolvePrayer(query.prayerName)
  if (query.recorderId) {
    assertRecorderAllowed(req)
    where.recordedBy = query.recorderId
  }
  const status = normalizeAttendanceStatus(query.status)
  if (query.status && !status) throw new HttpError(422, 'Status absensi tidak dikenal.', 'VALIDATION_ERROR')
  if (status) where.status = status
  if (query.branchId) {
    if (req.role === 'WALI_MURID') throw new HttpError(403, 'Anda hanya boleh mengakses data santri yang terhubung.', 'STUDENT_FORBIDDEN')
    if (req.role === 'ADMIN' && query.branchId !== req.user.branchId) throw new HttpError(403, 'Anda hanya boleh mengakses data cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
    where.student = { ...(where.student || {}), branchId: query.branchId }
  }
  if (query.dormitoryId) where.student = { ...(where.student || {}), dormitoryId: query.dormitoryId }
  if (query.gender === 'IKHWAN' || query.gender === 'AKHWAT') where.student = { ...(where.student || {}), gender: query.gender }
  if (query.search) {
    where.student = { ...(where.student || {}), OR: [{ fullName: { contains: query.search } }, { nis: { contains: query.search } }] }
  }
  return where
}

const attendanceInclude = {
  student: true,
  activity: true,
  recorder: { select: { id: true, displayName: true, name: true, username: true } },
}

// Handler ini juga dipakai sebagai alias /api/prayer-attendance untuk filter Pengabsen.
export const listAttendance = async (req, res) => {
  const query = parseQuery(pagination.extend({
    type: z.enum(['SHOLAT', 'KEGIATAN']).optional(),
    date: optionalDateOnly,
    from: optionalDateOnly,
    to: optionalDateOnly,
    activityId: optionalId,
    prayerName: z.string().optional(),
    branchId: optionalId,
    dormitoryId: optionalId,
    gender: z.string().optional(),
    status: z.string().optional(),
    search: z.string().trim().optional(),
    recorderId: optionalId,
    all: z.coerce.boolean().optional(),
  }), req.query)
  const where = buildWhere(req, query)
  const [total, items] = await Promise.all([
    prisma.attendance.count({ where }),
    prisma.attendance.findMany({
      where,
      include: attendanceInclude,
      orderBy: [{ attendanceDate: 'desc' }, { student: { fullName: 'asc' } }],
      ...(query.all ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    }),
  ])
  res.json({
    items: items.map(attendanceDto), total,
    page: query.all ? 1 : query.page, pageSize: query.all ? total : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(total / query.pageSize)),
    timezone: 'Asia/Jakarta',
  })
}

router.get('/', asyncHandler(listAttendance))

// Daftar santri yang harus diabsen pada kombinasi tanggal/sholat/cabang/kategori.
// Status "Belum Diabsen" berasal dari ketiadaan record — bukan dianggap sebagai Hadir.
router.get('/sholat/roster', asyncHandler(async (req, res) => {
  const query = parseQuery(z.object({
    date: optionalDateOnly,
    prayerName: z.string().min(1, 'Jenis sholat wajib dipilih.'),
    branchId: optionalId,
    gender: z.enum(['IKHWAN', 'AKHWAT']).optional(),
    assignmentId: optionalId,
  }), req.query)
  const date = query.date || todayKey()
  const prayer = resolvePrayer(query.prayerName)

  // Wali hanya boleh memakai filter tanggal + sholat; kategori/cabang tidak dipakai.
  if (req.role !== 'WALI_MURID' && !query.gender) {
    throw new HttpError(422, 'Kategori santri wajib dipilih.', 'VALIDATION_ERROR')
  }
  if (req.role === 'WALI_MURID' && query.branchId) {
    throw new HttpError(403, 'Anda hanya boleh mengakses data santri yang terhubung.', 'STUDENT_FORBIDDEN')
  }

  let lockedAssignment = null
  let effectiveBranchId = query.branchId
  let effectiveGender = query.gender
  if (req.role === 'ADMIN') {
    const resolved = await resolveAdminAssignment(req, {
      date, gender: query.gender, branchId: query.branchId, assignmentId: query.assignmentId,
    })
    lockedAssignment = resolved.assignment
    effectiveBranchId = lockedAssignment.branchId
    effectiveGender = lockedAssignment.gender
  }

  const studentWhere = { ...studentScopeWhere(req) }
  if (effectiveGender) studentWhere.gender = effectiveGender
  if (req.role === 'ADMIN') studentWhere.branchId = lockedAssignment.branchId
  else if (req.role === 'SUPER_ADMIN' && effectiveBranchId) studentWhere.branchId = effectiveBranchId

  const students = await prisma.student.findMany({
    where: studentWhere,
    select: { id: true, nis: true, fullName: true },
    orderBy: { fullName: 'asc' },
  })
  const ids = students.map((student) => student.id)
  const records = ids.length ? await prisma.attendance.findMany({
    where: {
      attendanceType: 'SHOLAT',
      prayerName: prayer,
      attendanceDate: parseDate(date),
      studentId: { in: ids },
    },
    select: { id: true, studentId: true, status: true },
  }) : []
  const recordMap = new Map(records.map((record) => [record.studentId, record]))

  const summary = {
    total: students.length,
    recorded: 0,
    unrecorded: 0,
    ...Object.fromEntries(SHOLAT_INPUT_STATUSES.map((status) => [status, 0])),
    legacy: 0,
  }
  const items = students.map((student) => {
    const record = recordMap.get(student.id)
    const statusRaw = record?.status || null
    if (record) {
      summary.recorded += 1
      if (statusRaw in summary) summary[statusRaw] += 1
      else summary.legacy += 1
    } else summary.unrecorded += 1
    return {
      studentId: student.id,
      nis: student.nis,
      name: student.fullName,
      date,
      prayerName: prayer,
      prayerLabel: prayerLabel(prayer),
      attendanceId: record?.id || null,
      statusRaw,
      status: statusRaw ? attendanceLabel(statusRaw) : 'Belum Diabsen',
      recorded: Boolean(record),
    }
  })

  res.json({
    role: req.role,
    date,
    prayerName: prayer,
    prayerLabel: prayerLabel(prayer),
    branchId: effectiveBranchId || null,
    gender: effectiveGender || null,
    assignmentId: lockedAssignment?.id || null,
    assignment: lockedAssignment ? {
      id: lockedAssignment.id,
      branchName: lockedAssignment.branchName,
      genderLabel: lockedAssignment.genderLabel,
      roleLabel: lockedAssignment.roleLabel,
    } : null,
    studentId: req.role === 'WALI_MURID' ? req.studentId : null,
    readOnly: req.role === 'WALI_MURID',
    summary,
    total: items.length,
    items,
  })
}))

const recordSchema = z.object({
  studentId: z.string().min(1),
  type: z.enum(['SHOLAT', 'KEGIATAN']),
  date: dateOnly,
  prayerName: z.string().trim().max(30).optional().nullable(),
  activityId: optionalId,
  status: z.string().min(1),
  notes: z.string().trim().max(500).optional().nullable(),
})

const contextSchema = z.object({
  type: z.enum(['SHOLAT', 'KEGIATAN']).optional(),
  date: optionalDateOnly,
  prayerName: z.string().trim().optional(),
  branchId: optionalId,
  gender: z.enum(['IKHWAN', 'AKHWAT']).optional(),
  assignmentId: optionalId,
}).optional()

const bulkSchema = z.object({
  records: z.array(recordSchema).min(1, 'Tidak ada data absensi.').max(1000),
  context: contextSchema,
})

const attendanceKeyOf = (record) => `${record.studentId}:${record.type}:${record.date}:${record.type === 'SHOLAT' ? record.prayerName : record.activityId}`

router.post('/bulk', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const { records, context } = parseBody(bulkSchema, req.body)
  const sholatRecords = records.filter((record) => record.type === 'SHOLAT')

  // Kewenangan Admin tidak boleh berasal dari query: backend memakai penugasan aktif.
  let lockedAssignment = null
  if (req.role === 'ADMIN' && (context?.type === 'SHOLAT' || sholatRecords.length)) {
    const resolved = await resolveAdminAssignment(req, {
      date: context?.date || sholatRecords[0]?.date || todayKey(),
      gender: context?.gender, branchId: context?.branchId, assignmentId: context?.assignmentId,
    })
    lockedAssignment = resolved.assignment
  }
  if (req.role === 'ADMIN' && !lockedAssignment) {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    if (context?.branchId && context.branchId !== req.user.branchId) {
      throw new HttpError(403, 'Anda hanya boleh mengakses data cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
    }
  }
  const contextPrayer = context?.prayerName ? normalizePrayer(context.prayerName) : null
  if (context?.prayerName && !contextPrayer) throw new HttpError(422, 'Jenis sholat pada konteks tidak dikenal.', 'VALIDATION_ERROR')

  const studentIds = [...new Set(records.map((record) => record.studentId))]
  const students = await prisma.student.findMany({
    where: { id: { in: studentIds } },
    select: { id: true, branchId: true, gender: true },
  })
  const studentMap = new Map(students.map((student) => [student.id, student]))
  const failedRows = []
  const prepared = []

  records.forEach((record, index) => {
    const reject = (message) => failedRows.push({ index, studentId: record.studentId, message })
    const student = studentMap.get(record.studentId)
    if (!student) return reject('Santri tidak ditemukan.')
    if (lockedAssignment && record.type === 'SHOLAT') {
      if (student.branchId !== lockedAssignment.branchId) return reject('Santri berada di luar cabang penugasan Anda.')
      if (student.gender !== lockedAssignment.gender) return reject('Kategori santri tidak sesuai penugasan Anda.')
      if (record.date !== lockedAssignment.date) return reject('Tanggal absensi tidak sesuai penugasan Anda.')
    } else if (req.role === 'ADMIN' && student.branchId !== req.user.branchId) {
      return reject('Santri berada di luar cabang yang ditugaskan.')
    }
    if (context?.branchId && student.branchId !== context.branchId) return reject('Santri tidak berada pada cabang yang dipilih.')
    if (context?.gender && student.gender !== context.gender) return reject('Kategori santri tidak sesuai filter yang dipilih.')
    if (context?.type && record.type !== context.type) return reject('Jenis absensi tidak sesuai kontrol utama.')
    if (context?.date && record.date !== context.date) return reject('Tanggal tidak sesuai kontrol utama.')

    const status = normalizeAttendanceStatus(record.status, { sholatOnly: record.type === 'SHOLAT' })
    if (!status) return reject(`Status "${record.status}" tidak dikenal untuk pencatatan ini.`)

    let prayerName = null
    if (record.type === 'SHOLAT') {
      prayerName = normalizePrayer(record.prayerName)
      if (!prayerName) return reject('Waktu sholat wajib dipilih.')
      if (contextPrayer && prayerName !== contextPrayer) return reject('Waktu sholat tidak sesuai kontrol utama.')
      if (student.gender !== 'IKHWAN' && student.gender !== 'AKHWAT') {
        return reject('Kategori santri belum ditentukan. Lengkapi melalui Data Santri.')
      }
    }
    if (record.type === 'KEGIATAN' && !record.activityId) return reject('Kegiatan wajib dipilih.')

    prepared.push({
      ...record,
      prayerName,
      status,
      notes: record.type === 'SHOLAT' ? null : (record.notes || null),
    })
  })

  if (failedRows.length) {
    throw new HttpError(422, `${failedRows.length} baris tidak valid; tidak ada absensi yang disimpan.`, 'BULK_VALIDATION_ERROR', failedRows)
  }

  const keys = prepared.map(attendanceKeyOf)
  const existingRows = await prisma.attendance.findMany({
    where: { attendanceKey: { in: keys } },
    select: { id: true, attendanceKey: true, status: true },
  })
  const existingMap = new Map(existingRows.map((row) => [row.attendanceKey, row]))
  const changes = []

  const items = await prisma.$transaction(async (tx) => {
    const saved = []
    for (const record of prepared) {
      const before = existingMap.get(attendanceKeyOf(record))
      const result = await tx.attendance.upsert({
        where: { attendanceKey: attendanceKeyOf(record) },
        update: { status: record.status, notes: record.notes, recordedBy: req.user.id },
        create: {
          attendanceKey: attendanceKeyOf(record),
          studentId: record.studentId,
          activityId: record.type === 'KEGIATAN' ? record.activityId : null,
          attendanceType: record.type,
          prayerName: record.type === 'SHOLAT' ? record.prayerName : null,
          attendanceDate: parseDate(record.date),
          status: record.status,
          notes: record.notes,
          recordedBy: req.user.id,
        },
        include: attendanceInclude,
      })
      changes.push({
        attendanceId: result.id,
        studentId: record.studentId,
        date: record.date,
        type: record.type,
        prayerName: record.prayerName || null,
        from: before?.status || null,
        to: record.status,
        recordedBy: req.user.id,
        recordedByName: req.user.name,
        changedAt: new Date().toISOString(),
      })
      saved.push(attendanceDto(result))
    }
    return saved
  })

  const created = prepared.filter((record) => !existingMap.has(attendanceKeyOf(record))).length
  await auditLog(prisma, req, {
    action: 'BULK_UPSERT', tableName: 'attendance',
    newValues: {
      count: items.length, created, updated: items.length - created, failed: 0,
      type: context?.type || records[0]?.type || null,
      date: context?.date || records[0]?.date || null,
      prayerName: contextPrayer || records[0]?.prayerName || null,
      recordedBy: req.user.id,
      recorderName: req.user.name,
      assignmentId: lockedAssignment?.id || null,
      changes,
      changedAt: new Date().toISOString(),
    },
  })
  res.json({
    items, count: items.length, created, updated: items.length - created, failed: 0,
    summary: {
      total: items.length, created, updated: items.length - created, failed: 0,
      assignmentId: lockedAssignment?.id || null,
    },
  })
}))

router.get('/summary', asyncHandler(async (req, res) => {
  const query = parseQuery(z.object({
    date: optionalDateOnly,
    branchId: optionalId,
    dormitoryId: optionalId,
    prayerName: z.string().optional(),
    gender: z.enum(['IKHWAN', 'AKHWAT']).optional(),
  }), req.query)
  const date = query.date || todayKey()
  const where = buildWhere(req, { ...query, date })
  const grouped = await prisma.attendance.groupBy({ by: ['status'], where, _count: { _all: true } })
  const total = grouped.reduce((sum, row) => sum + row._count._all, 0)
  const byStatus = Object.fromEntries(grouped.map((row) => [row.status, row._count._all]))
  res.json({
    date, total, byStatus,
    present: (byStatus.HADIR || 0) + (byStatus.TERLAMBAT || 0),
  })
}))

export default router
