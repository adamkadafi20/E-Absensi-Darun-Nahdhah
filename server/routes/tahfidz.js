import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, assertStudentQueryAccess, auditLog, authenticate, HttpError, requireRoles } from '../lib/auth.js'
import { dateOnly, optionalDateOnly, optionalId, pagination, parseBody, parseDate, parseQuery, timeOnly } from '../lib/validate.js'
import { scheduleDto, tahfidzRecordDto } from '../lib/serialize.js'

const router = Router()
router.use(authenticate)

const categoryMap = { MURAJAAH: 'MURAJAAH', ZIYADAH: 'ZIYADAH', "Muraja'ah": 'MURAJAAH', Ziyadah: 'ZIYADAH' }
const methodMap = { BINNADZAR: 'BINNADZAR', BIL_GHAIB: 'BIL_GHAIB', Binnadzar: 'BINNADZAR', 'Bil Ghaib': 'BIL_GHAIB' }
const assessmentMap = {
  LANCAR: 'LANCAR', KURANG_LANCAR: 'KURANG_LANCAR', TIDAK_LANCAR: 'TIDAK_LANCAR',
  Lancar: 'LANCAR', 'Kurang Lancar': 'KURANG_LANCAR', 'Tidak Lancar': 'TIDAK_LANCAR',
}

const scopeScheduleWhere = (req) => {
  if (req.role === 'SUPER_ADMIN') return {}
  if (req.role === 'ADMIN') {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    return { OR: [{ branchId: null }, { branchId: req.user.branchId }] }
  }
  return { students: { some: { studentId: req.studentId } } }
}

const scheduleInclude = { teacher: true, branch: true, dormitory: true, students: { include: { student: true } } }

router.get('/schedules', asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    date: optionalDateOnly, from: optionalDateOnly, to: optionalDateOnly, teacherId: optionalId, branchId: optionalId, all: z.coerce.boolean().optional(),
  }), req.query)
  const where = { ...scopeScheduleWhere(req) }
  if (query.date) where.scheduleDate = parseDate(query.date)
  else if (query.from || query.to) where.scheduleDate = { ...(query.from ? { gte: parseDate(query.from) } : {}), ...(query.to ? { lte: parseDate(query.to) } : {}) }
  if (query.teacherId) where.teacherId = query.teacherId
  if (query.branchId) where.branchId = query.branchId
  const [total, items] = await Promise.all([
    prisma.tahfidzSchedule.count({ where }),
    prisma.tahfidzSchedule.findMany({
      where, include: scheduleInclude,
      orderBy: [{ scheduleDate: 'desc' }, { startTime: 'asc' }],
      ...(query.all ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    }),
  ])
  res.json({
    items: items.map(scheduleDto), total,
    page: query.all ? 1 : query.page, pageSize: query.all ? total : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(total / query.pageSize)),
  })
}))

const scheduleSchema = z.object({
  teacherId: z.string().min(1, 'Muhafidz wajib dipilih.'),
  branchId: optionalId,
  dormitoryId: optionalId,
  date: dateOnly,
  startTime: timeOnly,
  endTime: timeOnly,
  studentIds: z.array(z.string()).default([]),
  santriNis: z.array(z.string()).optional(),
})

const findConflicts = async (candidate, excludeId = null) => {
  const sameDate = await prisma.tahfidzSchedule.findMany({
    where: {
      scheduleDate: parseDate(candidate.date),
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: [
        { teacherId: candidate.teacherId },
        ...(candidate.studentIds.length ? [{ students: { some: { studentId: { in: candidate.studentIds } } } }] : []),
      ],
    },
    include: { teacher: true, students: { include: { student: true } } },
  })
  const conflicts = []
  sameDate.forEach((schedule) => {
    const overlap = schedule.startTime < candidate.endTime && candidate.startTime < schedule.endTime
    if (!overlap) return
    if (schedule.teacherId === candidate.teacherId) {
      conflicts.push(`${schedule.teacher.name} sudah memiliki jadwal lain pukul ${schedule.startTime}–${schedule.endTime}.`)
    }
    schedule.students.forEach((item) => {
      if (candidate.studentIds.includes(item.studentId)) {
        conflicts.push(`${item.student.fullName} sudah dijadwalkan pukul ${schedule.startTime}–${schedule.endTime}.`)
      }
    })
  })
  return [...new Set(conflicts)]
}

const resolveStudents = async (req, input) => {
  let studentIds = input.studentIds || []
  if (!studentIds.length && input.santriNis?.length) {
    const students = await prisma.student.findMany({ where: { nis: { in: input.santriNis } }, select: { id: true } })
    studentIds = students.map((student) => student.id)
  }
  if (!studentIds.length) return []
  const students = await prisma.student.findMany({ where: { id: { in: studentIds } } })
  if (students.length !== new Set(studentIds).size) throw new HttpError(422, 'Ada santri yang tidak ditemukan.', 'VALIDATION_ERROR')
  students.forEach((student) => {
    if (req.role === 'ADMIN' && student.branchId !== req.user.branchId) {
      throw new HttpError(403, 'Santri berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
    }
  })
  return [...new Set(studentIds)]
}

router.post('/schedules', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(scheduleSchema, req.body)
  if (body.startTime >= body.endTime) throw new HttpError(422, 'Jam selesai harus setelah jam mulai.', 'VALIDATION_ERROR')
  const teacher = await prisma.user.findUnique({ where: { id: body.teacherId }, include: { role: true } })
  if (!teacher || teacher.status !== 'AKTIF') throw new HttpError(422, 'Muhafidz tidak ditemukan atau tidak aktif.', 'VALIDATION_ERROR')
  if (!teacher.canTeach && teacher.role.name !== 'SUPER_ADMIN') throw new HttpError(422, 'Akun yang dipilih tidak memiliki izin mengajar.', 'VALIDATION_ERROR')
  if (req.role === 'ADMIN' && teacher.branchId && teacher.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Muhafidz berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
  }
  let branchId = body.branchId || null
  if (req.role === 'ADMIN') branchId = req.user.branchId
  if (body.dormitoryId) {
    const dorm = await prisma.dormitory.findUnique({ where: { id: body.dormitoryId } })
    if (!dorm) throw new HttpError(422, 'Asrama tidak ditemukan.', 'VALIDATION_ERROR')
    if (branchId && dorm.branchId !== branchId) throw new HttpError(422, 'Asrama tidak berada di cabang jadwal.', 'VALIDATION_ERROR')
  }
  const studentIds = await resolveStudents(req, body)
  const conflicts = await findConflicts({ ...body, studentIds })
  if (conflicts.length) throw new HttpError(409, conflicts[0], 'SCHEDULE_CONFLICT', conflicts)
  const schedule = await prisma.tahfidzSchedule.create({
    data: {
      teacherId: body.teacherId, branchId, dormitoryId: body.dormitoryId || null,
      scheduleDate: parseDate(body.date), startTime: body.startTime, endTime: body.endTime,
      createdBy: req.user.id,
      students: studentIds.length ? { createMany: { data: studentIds.map((studentId) => ({ studentId })) } } : undefined,
    },
    include: scheduleInclude,
  })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'tahfidz_schedules', recordId: schedule.id, newValues: schedule })
  res.status(201).json({ item: scheduleDto(schedule) })
}))

router.delete('/schedules/:id', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.tahfidzSchedule.findUnique({ where: { id: req.params.id }, include: { students: true } })
  if (!existing) throw new HttpError(404, 'Jadwal tidak ditemukan.', 'SCHEDULE_NOT_FOUND')
  if (req.role === 'ADMIN' && existing.branchId && existing.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Jadwal berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
  }
  const recordCount = await prisma.tahfidzRecord.count({ where: { scheduleId: existing.id } })
  if (recordCount > 0) throw new HttpError(409, 'Jadwal sudah memiliki setoran sehingga tidak dapat dihapus.', 'SCHEDULE_HAS_RECORDS')
  await prisma.tahfidzSchedule.delete({ where: { id: existing.id } })
  await auditLog(prisma, req, { action: 'DELETE', tableName: 'tahfidz_schedules', recordId: existing.id, oldValues: existing })
  res.json({ ok: true })
}))

const scopeRecordWhere = (req) => {
  if (req.role === 'SUPER_ADMIN') return {}
  if (req.role === 'ADMIN') {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    return { student: { branchId: req.user.branchId } }
  }
  return { studentId: req.studentId }
}

router.get('/records', asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    date: optionalDateOnly, from: optionalDateOnly, to: optionalDateOnly, studentId: optionalId,
    teacherId: optionalId, scheduleId: optionalId, category: z.string().optional(),
    search: z.string().trim().optional(), all: z.coerce.boolean().optional(),
  }), req.query)
  const where = { ...scopeRecordWhere(req) }
  if (query.date) where.recordDate = parseDate(query.date)
  else if (query.from || query.to) where.recordDate = { ...(query.from ? { gte: parseDate(query.from) } : {}), ...(query.to ? { lte: parseDate(query.to) } : {}) }
  if (query.studentId) {
    await assertStudentQueryAccess(req, query.studentId)
    where.studentId = query.studentId
  }
  if (query.teacherId) where.teacherId = query.teacherId
  if (query.scheduleId) where.scheduleId = query.scheduleId
  if (query.category) where.category = categoryMap[query.category] || 'MURAJAAH'
  if (query.search) where.student = { ...(where.student || {}), OR: [{ fullName: { contains: query.search } }, { nis: { contains: query.search } }] }
  const [total, items] = await Promise.all([
    prisma.tahfidzRecord.count({ where }),
    prisma.tahfidzRecord.findMany({
      where, include: { student: true, teacher: true, schedule: true },
      orderBy: [{ recordDate: 'desc' }, { createdAt: 'desc' }],
      ...(query.all ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    }),
  ])
  res.json({
    items: items.map(tahfidzRecordDto), total,
    page: query.all ? 1 : query.page, pageSize: query.all ? total : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(total / query.pageSize)),
  })
}))

const recordSchema = z.object({
  studentId: z.string().min(1, 'Santri wajib dipilih.'),
  scheduleId: optionalId,
  category: z.string().min(1),
  pages: z.coerce.number().int().min(1, 'Halaman minimal 1.').max(604),
  juz: z.coerce.number().int().min(1).max(30).optional().nullable(),
  surah: z.coerce.number().int().min(1).max(114).optional().nullable(),
  pageNumber: z.coerce.number().int().min(1).max(604).optional().nullable(),
  method: z.string().min(1),
  assessment: z.string().min(1),
  notes: z.string().trim().max(1000).optional().nullable(),
  date: dateOnly,
})

router.post('/records', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(recordSchema, req.body)
  const student = await prisma.student.findUnique({ where: { id: body.studentId } })
  if (!student) throw new HttpError(404, 'Santri tidak ditemukan.', 'STUDENT_NOT_FOUND')
  if (req.role === 'ADMIN' && student.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Santri berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  }
  if (body.scheduleId) {
    const schedule = await prisma.tahfidzSchedule.findUnique({ where: { id: body.scheduleId }, include: { students: true } })
    if (!schedule) throw new HttpError(404, 'Jadwal tidak ditemukan.', 'SCHEDULE_NOT_FOUND')
    if (schedule.students.length && !schedule.students.some((item) => item.studentId === body.studentId)) {
      throw new HttpError(422, 'Santri tidak terdaftar pada jadwal tersebut.', 'VALIDATION_ERROR')
    }
    if (req.role === 'ADMIN' && schedule.branchId && schedule.branchId !== req.user.branchId) {
      throw new HttpError(403, 'Jadwal berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
    }
  }
  const record = await prisma.tahfidzRecord.create({
    data: {
      studentId: body.studentId,
      scheduleId: body.scheduleId || null,
      teacherId: req.user.id,
      category: categoryMap[body.category] || 'MURAJAAH',
      pages: body.pages,
      juz: body.juz || null,
      surah: body.surah || null,
      pageNumber: body.pageNumber || null,
      method: methodMap[body.method] || 'BINNADZAR',
      assessment: assessmentMap[body.assessment] || 'LANCAR',
      notes: body.notes || null,
      recordDate: parseDate(body.date),
    },
    include: { student: true, teacher: true, schedule: true },
  })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'tahfidz_records', recordId: record.id, newValues: record })
  res.status(201).json({ item: tahfidzRecordDto(record) })
}))

router.delete('/records/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.tahfidzRecord.findUnique({ where: { id: req.params.id } })
  if (!existing) throw new HttpError(404, 'Setoran tidak ditemukan.', 'RECORD_NOT_FOUND')
  await prisma.tahfidzRecord.delete({ where: { id: existing.id } })
  await auditLog(prisma, req, { action: 'DELETE', tableName: 'tahfidz_records', recordId: existing.id, oldValues: existing })
  res.json({ ok: true })
}))

export default router
