import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, auditLog, authenticate, HttpError, requireRoles, attendanceScopeWhere } from '../lib/auth.js'
import { dateOnly, optionalDateOnly, optionalId, pagination, parseBody, parseDate, parseQuery } from '../lib/validate.js'
import { attendanceDto } from '../lib/serialize.js'

const router = Router()
router.use(authenticate)

const statusMap = {
  HADIR: 'HADIR', IZIN: 'IZIN', SAKIT: 'SAKIT', TERLAMBAT: 'TERLAMBAT', TIDAK_HADIR: 'TIDAK_HADIR',
  Hadir: 'HADIR', Izin: 'IZIN', Sakit: 'SAKIT', Terlambat: 'TERLAMBAT', 'Tidak Hadir': 'TIDAK_HADIR',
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
  if (query.status) where.status = statusMap[query.status]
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

router.get('/', asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    type: z.enum(['SHOLAT', 'KEGIATAN']).optional(),
    date: optionalDateOnly,
    from: optionalDateOnly,
    to: optionalDateOnly,
    activityId: optionalId,
    branchId: optionalId,
    dormitoryId: optionalId,
    gender: z.string().optional(),
    status: z.string().optional(),
    search: z.string().trim().optional(),
    all: z.coerce.boolean().optional(),
  }), req.query)
  const where = buildWhere(req, query)
  const [total, items] = await Promise.all([
    prisma.attendance.count({ where }),
    prisma.attendance.findMany({
      where,
      include: { student: true, activity: true },
      orderBy: [{ attendanceDate: 'desc' }, { student: { fullName: 'asc' } }],
      ...(query.all ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    }),
  ])
  res.json({
    items: items.map(attendanceDto), total,
    page: query.all ? 1 : query.page, pageSize: query.all ? total : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(total / query.pageSize)),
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

const bulkSchema = z.object({ records: z.array(recordSchema).min(1, 'Tidak ada data absensi.').max(1000) })

router.post('/bulk', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const { records } = parseBody(bulkSchema, req.body)
  const studentIds = [...new Set(records.map((record) => record.studentId))]
  const students = await prisma.student.findMany({ where: { id: { in: studentIds } }, include: { branch: true } })
  const studentMap = new Map(students.map((student) => [student.id, student]))
  for (const record of records) {
    const student = studentMap.get(record.studentId)
    if (!student) throw new HttpError(404, 'Santri pada data absensi tidak ditemukan.', 'STUDENT_NOT_FOUND')
    if (req.role === 'ADMIN' && student.branchId !== req.user.branchId) {
      throw new HttpError(403, 'Ada santri di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
    }
    const status = statusMap[record.status]
    if (!status) throw new HttpError(422, `Status absensi "${record.status}" tidak dikenal.`, 'VALIDATION_ERROR')
    if (record.type === 'SHOLAT' && !record.prayerName) throw new HttpError(422, 'Waktu sholat wajib dipilih.', 'VALIDATION_ERROR')
    if (record.type === 'KEGIATAN' && !record.activityId) throw new HttpError(422, 'Kegiatan wajib dipilih.', 'VALIDATION_ERROR')
  }
  const results = []
  for (const record of records) {
    const key = `${record.studentId}:${record.type}:${record.date}:${record.type === 'SHOLAT' ? record.prayerName : record.activityId}`
    const saved = await prisma.attendance.upsert({
      where: { attendanceKey: key },
      update: { status: statusMap[record.status], notes: record.notes || null, recordedBy: req.user.id },
      create: {
        attendanceKey: key,
        studentId: record.studentId,
        activityId: record.type === 'KEGIATAN' ? record.activityId : null,
        attendanceType: record.type,
        prayerName: record.type === 'SHOLAT' ? record.prayerName : null,
        attendanceDate: parseDate(record.date),
        status: statusMap[record.status],
        notes: record.notes || null,
        recordedBy: req.user.id,
      },
      include: { student: true, activity: true },
    })
    results.push(attendanceDto(saved))
  }
  await auditLog(prisma, req, {
    action: 'BULK_UPSERT', tableName: 'attendance', newValues: { count: results.length, type: records[0]?.type, date: records[0]?.date },
  })
  res.json({ items: results, count: results.length })
}))

router.get('/summary', asyncHandler(async (req, res) => {
  const query = parseQuery(z.object({ date: optionalDateOnly, branchId: optionalId, dormitoryId: optionalId }), req.query)
  const date = query.date || new Date().toISOString().slice(0, 10)
  const where = buildWhere(req, { ...query, date })
  const grouped = await prisma.attendance.groupBy({ by: ['status'], where, _count: { _all: true } })
  const total = grouped.reduce((sum, row) => sum + row._count._all, 0)
  const byStatus = Object.fromEntries(grouped.map((row) => [row.status, row._count._all]))
  res.json({ date, total, byStatus, present: (byStatus.HADIR || 0) + (byStatus.TERLAMBAT || 0) })
}))

export default router
