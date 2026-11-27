import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import {
  assertStudentAccess, asyncHandler, auditLog, authenticate, HttpError, requireRoles, studentScopeWhere,
} from '../lib/auth.js'
import { dateOnly, optionalDateOnly, optionalId, pagination, parseBody, parseQuery, parseDate, dateKey } from '../lib/validate.js'
import { attendanceLabel, pointTransactionDto, studentDto } from '../lib/serialize.js'
import { thresholdForPoints } from '../lib/points.js'

const router = Router()
router.use(authenticate)

const genderMap = { Ikhwan: 'IKHWAN', Ikhwat: 'AKHWAT', AKHWAT: 'AKHWAT', IKHWAN: 'IKHWAN', '': null, null: null }
const statusMap = { Aktif: 'AKTIF', 'Perlu perhatian': 'PERLU_PERHATIAN', Nonaktif: 'NONAKTIF', AKTIF: 'AKTIF', PERLU_PERHATIAN: 'PERLU_PERHATIAN', NONAKTIF: 'NONAKTIF' }

const toGender = (value) => {
  if (!value) return null
  return genderMap[value] ?? null
}

const toStudentStatus = (value) => statusMap[value] || 'AKTIF'

const generateNis = async (tx = prisma) => {
  const rows = await tx.student.findMany({ select: { nis: true } })
  let max = 24000
  rows.forEach(({ nis }) => {
    const match = /^DN-(\d+)$/.exec(nis)
    if (match) max = Math.max(max, Number(match[1]))
  })
  let next = max + 1
  const used = new Set(rows.map((row) => row.nis))
  while (used.has(`DN-${String(next).padStart(5, '0')}`)) next += 1
  return `DN-${String(next).padStart(5, '0')}`
}

const attendanceStats = async (studentIds) => {
  if (!studentIds.length) return new Map()
  const grouped = await prisma.attendance.groupBy({
    by: ['studentId', 'status'],
    where: { studentId: { in: studentIds } },
    _count: { _all: true },
  })
  const map = new Map()
  grouped.forEach((row) => {
    const current = map.get(row.studentId) || { present: 0, total: 0 }
    current.total += row._count._all
    if (row.status === 'HADIR' || row.status === 'TERLAMBAT') current.present += row._count._all
    map.set(row.studentId, current)
  })
  return new Map([...map.entries()].map(([id, stat]) => [id, stat.total ? Math.round((stat.present / stat.total) * 100) : null]))
}

const tahfidzStats = async (studentIds) => {
  if (!studentIds.length) return new Map()
  const grouped = await prisma.tahfidzRecord.groupBy({
    by: ['studentId'],
    where: { studentId: { in: studentIds } },
    _max: { juz: true }, _sum: { pages: true },
  })
  return new Map(grouped.map((row) => [row.studentId, { juz: row._max.juz, pages: row._sum.pages || 0 }]))
}

const baseInclude = { branch: true, dormitory: true, _count: { select: { guardians: true } } }

const buildWhere = (req, query) => {
  const where = { ...studentScopeWhere(req) }
  if (query.search) {
    where.OR = [{ fullName: { contains: query.search } }, { nis: { contains: query.search } }]
  }
  if (query.branchId) {
    if (req.role === 'ADMIN' && query.branchId !== req.user.branchId) {
      throw new HttpError(403, 'Anda hanya boleh mengakses data cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
    }
    where.branchId = query.branchId
  }
  if (query.dormitoryId) where.dormitoryId = query.dormitoryId
  if (query.status) where.status = toStudentStatus(query.status)
  if (query.gender === 'IKHWAN' || query.gender === 'AKHWAT') where.gender = query.gender
  return where
}

router.get('/', asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    search: z.string().trim().optional(),
    branchId: optionalId,
    dormitoryId: optionalId,
    gender: z.string().optional(),
    status: z.string().optional(),
    all: z.coerce.boolean().optional(),
  }), req.query)
  const where = buildWhere(req, query)
  const total = await prisma.student.count({ where })
  const students = await prisma.student.findMany({
    where,
    include: baseInclude,
    orderBy: [{ fullName: 'asc' }],
    ...(query.all ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  })
  const ids = students.map((student) => student.id)
  const [attendance, tahfidz] = await Promise.all([attendanceStats(ids), tahfidzStats(ids)])
  res.json({
    items: students.map((student) => studentDto(student, {
      attendance: attendance.get(student.id) ?? null,
      tahfidzJuz: tahfidz.get(student.id)?.juz ?? null,
      tahfidzPages: tahfidz.get(student.id)?.pages ?? 0,
      tahfidz: tahfidz.get(student.id)?.juz ? `${tahfidz.get(student.id).juz} Juz` : (tahfidz.get(student.id)?.pages ? `${tahfidz.get(student.id).pages} hlm` : null),
    })),
    total,
    page: query.all ? 1 : query.page,
    pageSize: query.all ? total : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(total / query.pageSize)),
  })
}))

const studentBody = z.object({
  nis: z.string().trim().max(30).optional().nullable(),
  fullName: z.string().trim().min(1, 'Nama lengkap wajib diisi.').max(120),
  gender: z.string().optional().nullable(),
  branchId: optionalId,
  dormitoryId: optionalId,
  birthDate: optionalDateOnly,
  address: z.string().trim().max(500).optional().nullable(),
  status: z.string().optional(),
  initialPoints: z.coerce.number().int().min(0).max(100000).optional(),
})

const resolvePlacement = async (req, input, { allowBranchChange }) => {
  let branchId = input.branchId || null
  let dormitoryId = input.dormitoryId || null
  if (req.role === 'ADMIN') {
    if (branchId && branchId !== req.user.branchId) throw new HttpError(403, 'Anda hanya boleh menempatkan santri di cabang Anda.', 'BRANCH_FORBIDDEN')
    branchId = req.user.branchId
  }
  if (!allowBranchChange) branchId = undefined
  if (branchId) {
    const branch = await prisma.branch.findUnique({ where: { id: branchId } })
    if (!branch) throw new HttpError(422, 'Cabang tidak ditemukan.', 'VALIDATION_ERROR')
  }
  if (dormitoryId) {
    const dorm = await prisma.dormitory.findUnique({ where: { id: dormitoryId } })
    if (!dorm) throw new HttpError(422, 'Asrama tidak ditemukan.', 'VALIDATION_ERROR')
    if (branchId && dorm.branchId !== branchId) throw new HttpError(422, 'Asrama tidak berada di cabang yang dipilih.', 'VALIDATION_ERROR')
    if (req.role === 'ADMIN' && dorm.branchId !== req.user.branchId) throw new HttpError(403, 'Asrama berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
  }
  return { branchId, dormitoryId }
}

router.post('/', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(studentBody, req.body)
  const placement = await resolvePlacement(req, body, { allowBranchChange: true })
  const nis = body.nis?.trim() || await generateNis()
  const duplicate = await prisma.student.findUnique({ where: { nis } })
  if (duplicate) throw new HttpError(409, `NIS ${nis} sudah dipakai.`, 'NIS_DUPLICATE')
  const student = await prisma.student.create({
    data: {
      nis,
      fullName: body.fullName,
      gender: toGender(body.gender),
      branchId: placement.branchId,
      dormitoryId: placement.dormitoryId,
      birthDate: parseDate(body.birthDate),
      address: body.address || null,
      status: toStudentStatus(body.status),
      initialPoints: body.initialPoints ?? 500,
      currentPoints: body.initialPoints ?? 500,
    },
    include: baseInclude,
  })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'students', recordId: student.id, newValues: student })
  res.status(201).json({ item: studentDto(student) })
}))

router.patch('/:id', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const existing = await assertStudentAccess(req, req.params.id)
  const body = parseBody(studentBody.partial(), req.body)
  const placement = await resolvePlacement(req, { ...existing, ...body }, { allowBranchChange: true })
  if (body.nis && body.nis !== existing.nis) {
    throw new HttpError(422, 'NIS tidak dapat diubah setelah santri dibuat.', 'NIS_IMMUTABLE')
  }
  const student = await prisma.student.update({
    where: { id: existing.id },
    data: {
      ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
      ...(body.gender !== undefined ? { gender: toGender(body.gender) } : {}),
      ...(body.branchId !== undefined ? { branchId: placement.branchId } : {}),
      ...(body.dormitoryId !== undefined ? { dormitoryId: placement.dormitoryId } : {}),
      ...(body.birthDate !== undefined ? { birthDate: parseDate(body.birthDate) } : {}),
      ...(body.address !== undefined ? { address: body.address || null } : {}),
      ...(body.status !== undefined ? { status: toStudentStatus(body.status) } : {}),
    },
    include: baseInclude,
  })
  await auditLog(prisma, req, { action: 'UPDATE', tableName: 'students', recordId: student.id, oldValues: existing, newValues: student })
  res.json({ item: studentDto(student) })
}))

router.delete('/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.student.findUnique({ where: { id: req.params.id } })
  if (!existing) throw new HttpError(404, 'Santri tidak ditemukan.', 'STUDENT_NOT_FOUND')
  const student = await prisma.student.update({ where: { id: existing.id }, data: { status: 'NONAKTIF' } })
  await auditLog(prisma, req, { action: 'SOFT_DELETE', tableName: 'students', recordId: student.id, reason: 'Nonaktifkan santri' })
  res.json({ item: studentDto(student) })
}))

router.get('/import/template', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (_req, res) => {
  res.json({ columns: ['fullName', 'nis', 'gender', 'branch', 'dorm', 'birthDate', 'address'], note: 'NIS boleh dikosongkan agar dibuat otomatis. Gender boleh dikosongkan bila belum diketahui.' })
}))

const importSchema = z.object({
  rows: z.array(z.object({
    fullName: z.string().trim().min(1).max(120),
    nis: z.string().trim().max(30).optional().nullable(),
    gender: z.string().optional().nullable(),
    branch: z.string().trim().optional().nullable(),
    branchId: optionalId,
    dorm: z.string().trim().optional().nullable(),
    dormitoryId: optionalId,
    birthDate: optionalDateOnly,
    address: z.string().trim().max(500).optional().nullable(),
  })).min(1, 'Tidak ada baris data.').max(1000),
})

router.post('/import', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const { rows } = parseBody(importSchema, req.body)
  const branches = await prisma.branch.findMany()
  const dorms = await prisma.dormitory.findMany()
  let branchId = req.role === 'ADMIN' ? req.user.branchId : null
  if (req.role === 'ADMIN' && !branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')

  // Seluruh baris diproses dalam satu transaksi: bila ada satu baris gagal,
  // tidak ada santri baru yang tersimpan.
  const created = await prisma.$transaction(async (tx) => {
    const result = []
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index]
      let targetBranchId = branchId
      if (req.role === 'SUPER_ADMIN') {
        targetBranchId = row.branchId || branches.find((branch) => branch.name === row.branch)?.id || null
      }
      const targetDorm = dorms.find((dorm) => (row.dormitoryId && dorm.id === row.dormitoryId) || (row.dorm && dorm.name === row.dorm && (!targetBranchId || dorm.branchId === targetBranchId)))
      const nis = row.nis?.trim() || await generateNis(tx)
      try {
        const student = await tx.student.create({
          data: {
            nis,
            fullName: row.fullName,
            gender: toGender(row.gender),
            branchId: targetBranchId,
            dormitoryId: targetDorm?.id || null,
            birthDate: parseDate(row.birthDate),
            address: row.address || null,
            initialPoints: 500,
            currentPoints: 500,
          },
        })
        result.push(studentDto(student))
      } catch (error) {
        if (error.code === 'P2002') {
          throw new HttpError(422, `Baris ${index + 1}: NIS ${nis} sudah digunakan. Impor dibatalkan seluruhnya.`, 'IMPORT_DUPLICATE_NIS')
        }
        throw new HttpError(422, `Baris ${index + 1} gagal disimpan. Impor dibatalkan seluruhnya.`, 'IMPORT_FAILED')
      }
    }
    return result
  })

  await auditLog(prisma, req, {
    action: 'IMPORT', tableName: 'students', newValues: { created: created.length, errors: 0, rowCount: rows.length, transactional: true },
  })
  res.status(201).json({ created, errors: [], total: rows.length, createdCount: created.length, errorCount: 0 })
}))

router.get('/:id', asyncHandler(async (req, res) => {
  const student = await assertStudentAccess(req, req.params.id)
  const [attendanceStatsMap, tahfidzStatsMap, transactions, reports, guardians] = await Promise.all([
    attendanceStats([student.id]),
    tahfidzStats([student.id]),
    prisma.pointTransaction.findMany({
      where: { studentId: student.id },
      include: { creator: true, verifier: true, student: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    prisma.report.findMany({
      where: {
        studentId: student.id,
        ...(req.role === 'WALI_MURID' ? { status: 'APPROVED' } : {}),
      },
      include: { reporter: true, reviewer: true, violation: true, violationLevel: true, achievement: true, student: true, reporterStudent: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.guardianStudent.findMany({ where: { studentId: student.id }, include: { user: { select: { id: true, name: true, username: true } } } }),
  ])
  const detail = await prisma.student.findUnique({ where: { id: student.id }, include: baseInclude })
  const threshold = await thresholdForPoints(detail.currentPoints)
  res.json({
    item: studentDto(detail, {
      attendance: attendanceStatsMap.get(student.id) ?? null,
      tahfidzJuz: tahfidzStatsMap.get(student.id)?.juz ?? null,
      tahfidzPages: tahfidzStatsMap.get(student.id)?.pages ?? 0,
    }),
    pointThreshold: threshold,
    transactions: transactions.map(pointTransactionDto),
    reports: reports.map((report) => ({
      id: report.id, type: report.reportType, status: report.status, studentName: report.student.fullName,
      title: report.violation?.name || report.achievement?.name || '-', points: report.correctedPoints ?? report.approvedPoints,
      date: dateKey(report.incidentDate || report.createdAt), reporter: report.reporter.name,
    })),
    guardians: guardians.map((guardian) => ({ id: guardian.user.id, name: guardian.user.name, username: guardian.user.username, relationship: guardian.relationship })),
  })
}))

router.get('/:id/points', asyncHandler(async (req, res) => {
  const student = await assertStudentAccess(req, req.params.id)
  const items = await prisma.pointTransaction.findMany({
    where: { studentId: student.id },
    include: { creator: true, verifier: true, student: true },
    orderBy: { createdAt: 'desc' },
  })
  res.json({ items: items.map(pointTransactionDto), currentPoints: student.currentPoints, threshold: await thresholdForPoints(student.currentPoints) })
}))

router.get('/:id/attendance', asyncHandler(async (req, res) => {
  const student = await assertStudentAccess(req, req.params.id)
  const query = parseQuery(z.object({ from: optionalDateOnly, to: optionalDateOnly }), req.query)
  const records = await prisma.attendance.findMany({
    where: {
      studentId: student.id,
      ...(query.from || query.to ? { attendanceDate: { ...(query.from ? { gte: parseDate(query.from) } : {}), ...(query.to ? { lte: parseDate(query.to) } : {}) } } : {}),
    },
    include: { activity: true, student: true },
    orderBy: [{ attendanceDate: 'desc' }, { attendanceType: 'asc' }],
  })
  res.json({ items: records.map((record) => ({
    id: record.id, date: dateKey(record.attendanceDate), type: record.attendanceType, prayerName: record.prayerName,
    activity: record.activity?.name || null, status: attendanceLabel(record.status), notes: record.notes,
  })) })
}))

export default router
