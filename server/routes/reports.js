import { Router } from 'express'
import { z } from 'zod'
import path from 'node:path'
import fs from 'node:fs'
import PDFDocument from 'pdfkit'
import { prisma } from '../db.js'
import {
  asyncHandler, assertStudentQueryAccess, auditLog, authenticate, HttpError, reportScopeWhere, requireRoles,
} from '../lib/auth.js'
import { optionalDateOnly, optionalId, pagination, parseBody, parseDate, parseQuery } from '../lib/validate.js'
import {
  reportDto, REPORT_STATUS_LABELS,
} from '../lib/serialize.js'
import {
  approveReport, correctReport, penalizeFakeReport, rejectReport, requestRevision, signedReportPoints, reportPointsLabel,
} from '../lib/points.js'
import { evidenceUpload, removeUploadedFile, uploadPathFor } from '../lib/upload.js'

const router = Router()
router.use(authenticate)

const reportInclude = {
  student: true, branch: true, reporter: true, reviewer: true, violation: true, violationLevel: true,
  achievement: true, reporterStudent: true, revisions: { include: { requester: true }, orderBy: { createdAt: 'desc' } },
}

const reportSchema = z.object({
  studentId: z.string().min(1, 'Santri wajib dipilih.'),
  reportType: z.enum(['PELANGGARAN', 'PRESTASI']),
  violationId: optionalId,
  violationLevelId: optionalId,
  achievementId: optionalId,
  reporterStudentId: optionalId,
  description: z.string().trim().min(5, 'Deskripsi minimal 5 karakter.').max(2000),
  incidentDate: optionalDateOnly,
  status: z.enum(['DRAFT', 'SUBMITTED']).optional(),
})

const resolveTarget = async (req, { studentId, reporterStudentId, violationId, violationLevelId, achievementId, reportType }) => {
  const student = await prisma.student.findUnique({ where: { id: studentId }, include: { branch: true } })
  if (!student) throw new HttpError(404, 'Santri tidak ditemukan.', 'STUDENT_NOT_FOUND')
  if (req.role === 'ADMIN' && student.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Santri berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  }
  if (req.role === 'WALI_MURID' && student.id !== req.studentId) {
    throw new HttpError(403, 'Anda hanya boleh membuat laporan untuk santri yang terhubung.', 'STUDENT_FORBIDDEN')
  }
  let violation = null
  let level = null
  let achievement = null
  if (reportType === 'PELANGGARAN') {
    if (!violationId || !violationLevelId) throw new HttpError(422, 'Pelanggaran dan level hukuman wajib dipilih.', 'VALIDATION_ERROR')
    level = await prisma.violationLevel.findUnique({ where: { id: violationLevelId }, include: { violation: true } })
    if (!level || level.violationId !== violationId) throw new HttpError(422, 'Level tidak sesuai dengan pelanggaran.', 'VALIDATION_ERROR')
    violation = level.violation
  } else {
    if (!achievementId) throw new HttpError(422, 'Prestasi wajib dipilih.', 'VALIDATION_ERROR')
    achievement = await prisma.achievement.findUnique({ where: { id: achievementId } })
    if (!achievement) throw new HttpError(422, 'Prestasi tidak ditemukan.', 'VALIDATION_ERROR')
  }
  if (reporterStudentId) {
    const reporterStudent = await prisma.student.findUnique({ where: { id: reporterStudentId } })
    if (!reporterStudent) throw new HttpError(422, 'Santri pelapor tidak ditemukan.', 'VALIDATION_ERROR')
    if (req.role === 'ADMIN' && reporterStudent.branchId !== req.user.branchId) {
      throw new HttpError(403, 'Santri pelapor berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
    }
    if (reporterStudentId === studentId) throw new HttpError(422, 'Santri pelapor tidak boleh sama dengan santri yang dilaporkan.', 'VALIDATION_ERROR')
  }
  return { student, violation, level, achievement }
}

router.get('/', asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    status: z.string().optional(),
    type: z.enum(['PELANGGARAN', 'PRESTASI']).optional(),
    branchId: optionalId,
    studentId: optionalId,
    from: optionalDateOnly,
    to: optionalDateOnly,
    search: z.string().trim().optional(),
    all: z.coerce.boolean().optional(),
  }), req.query)
  const where = { ...reportScopeWhere(req) }
  if (query.status) where.status = query.status
  if (query.type) where.reportType = query.type
  if (query.studentId) {
    await assertStudentQueryAccess(req, query.studentId)
    where.studentId = query.studentId
  }
  if (query.branchId) {
    if (req.role === 'ADMIN' && query.branchId !== req.user.branchId) throw new HttpError(403, 'Anda hanya boleh mengakses data cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
    if (req.role === 'WALI_MURID') throw new HttpError(403, 'Anda hanya boleh mengakses data santri yang terhubung.', 'STUDENT_FORBIDDEN')
    where.branchId = query.branchId
  }
  if (query.from || query.to) {
    where.createdAt = { ...(query.from ? { gte: parseDate(query.from) } : {}), ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}) }
  }
  if (query.search) {
    where.student = { ...(where.student || {}), OR: [{ fullName: { contains: query.search } }, { nis: { contains: query.search } }] }
  }
  const [total, items, counts] = await Promise.all([
    prisma.report.count({ where }),
    prisma.report.findMany({
      where, include: reportInclude,
      orderBy: [{ createdAt: 'desc' }],
      ...(query.all ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    }),
    prisma.report.groupBy({ by: ['status'], where: { ...reportScopeWhere(req) }, _count: { _all: true } }),
  ])
  res.json({
    items: items.map(reportDto), total,
    statusCounts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])),
    page: query.all ? 1 : query.page, pageSize: query.all ? total : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(total / query.pageSize)),
  })
}))

router.get('/export.pdf', asyncHandler(async (req, res) => {
  const query = parseQuery(z.object({
    status: z.string().optional(), type: z.enum(['PELANGGARAN', 'PRESTASI']).optional(),
    studentId: optionalId, from: optionalDateOnly, to: optionalDateOnly,
  }), req.query)
  const where = { ...reportScopeWhere(req) }
  if (query.status) where.status = query.status
  if (query.type) where.reportType = query.type
  if (query.studentId) {
    await assertStudentQueryAccess(req, query.studentId)
    where.studentId = query.studentId
  }
  if (query.from || query.to) where.createdAt = { ...(query.from ? { gte: parseDate(query.from) } : {}), ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}) }
  const reports = await prisma.report.findMany({
    where, include: reportInclude, orderBy: { createdAt: 'desc' }, take: 1000,
  })
  const doc = new PDFDocument({ size: 'A4', margin: 40 })
  const filename = `laporan-poin-${new Date().toISOString().slice(0, 10)}.pdf`
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  doc.pipe(res)
  const logoPath = path.resolve('public/images/logo-darun-nahdhah.png')
  if (fs.existsSync(logoPath)) {
    doc.image(logoPath, 280, 40, { width: 36 })
    doc.y = 82
  }
  doc.fontSize(16).font('Helvetica-Bold').text('E-Absensi Darun Nahdhah', { align: 'center' })
  doc.fontSize(11).font('Helvetica').text('Rekap Laporan Pelanggaran & Prestasi', { align: 'center' })
  doc.moveDown(0.5)
  doc.fontSize(8).fillColor('#555555').text(`Dicetak: ${new Date().toLocaleString('id-ID')} · Total: ${reports.length} laporan`, { align: 'center' })
  doc.moveDown(0.8)
  const columns = [40, 170, 315, 450, 500, 545]
  doc.fillColor('#20372A').fontSize(8).font('Helvetica-Bold')
  doc.text('Tanggal', columns[0], doc.y).text('Santri', columns[1], doc.y).text('Jenis / Nama', columns[2], doc.y)
  doc.text('Poin', columns[3], doc.y).text('Status', columns[4], doc.y).text('Oleh', columns[5], doc.y)
  doc.moveDown(0.4)
  doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor('#cccccc').stroke()
  doc.moveDown(0.3)
  reports.forEach((report) => {
    if (doc.y > 760) { doc.addPage(); doc.y = 40 }
    const y = doc.y
    doc.fillColor('#20372A').font('Helvetica').fontSize(7.5)
    doc.text(new Date(report.createdAt).toLocaleDateString('id-ID'), columns[0], y, { width: 125 })
    doc.text(`${report.student.fullName} (${report.student.nis})`, columns[1], y, { width: 140 })
    doc.text(`${report.reportType === 'PELANGGARAN' ? 'Pelanggaran' : 'Prestasi'} · ${report.violation?.name || report.achievement?.name || '-'}`, columns[2], y, { width: 130 })
    doc.text(String(report.correctedPoints ?? report.approvedPoints ?? '-'), columns[3], y, { width: 45 })
    doc.text(REPORT_STATUS_LABELS[report.status] || report.status, columns[4], y, { width: 80 })
    doc.text(report.reporter.name, columns[5], y, { width: 60 })
    doc.moveDown(0.5)
  })
  doc.end()
}))

router.get('/:id', asyncHandler(async (req, res) => {
  const report = await prisma.report.findUnique({ where: { id: req.params.id }, include: reportInclude })
  if (!report) throw new HttpError(404, 'Laporan tidak ditemukan.', 'REPORT_NOT_FOUND')
  if (req.role === 'ADMIN' && report.branchId !== req.user.branchId) throw new HttpError(403, 'Laporan berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  if (req.role === 'WALI_MURID' && (report.studentId !== req.studentId || report.status !== 'APPROVED')) {
    throw new HttpError(403, 'Anda hanya boleh membaca laporan disetujui milik santri Anda.', 'REPORT_FORBIDDEN')
  }
  res.json({ item: reportDto(report) })
}))

const createWithEvidence = (req, res, next) => {
  if (req.is('multipart/form-data')) {
    evidenceUpload.single('evidence')(req, res, (error) => {
      if (error) return next(error)
      return next()
    })
    return
  }
  return next()
}

router.post('/', requireRoles('SUPER_ADMIN', 'ADMIN'), createWithEvidence, asyncHandler(async (req, res) => {
  const body = parseBody(reportSchema, req.body)
  try {
    const target = await resolveTarget(req, {
      studentId: body.studentId, reporterStudentId: body.reporterStudentId,
      violationId: body.violationId, violationLevelId: body.violationLevelId,
      achievementId: body.achievementId, reportType: body.reportType,
    })
    const status = body.status || 'DRAFT'
    const report = await prisma.report.create({
      data: {
        studentId: target.student.id,
        branchId: target.student.branchId,
        reporterId: req.user.id,
        reportType: body.reportType,
        violationId: target.violation?.id || null,
        violationLevelId: target.level?.id || null,
        achievementId: target.achievement?.id || null,
        reporterStudentId: body.reporterStudentId || null,
        description: body.description,
        incidentDate: parseDate(body.incidentDate),
        evidencePath: uploadPathFor(req.file),
        status,
        submittedAt: status === 'SUBMITTED' ? new Date() : null,
      },
      include: reportInclude,
    })
    await auditLog(prisma, req, { action: 'CREATE', tableName: 'reports', recordId: report.id, newValues: report })
    res.status(201).json({ item: reportDto(report) })
  } catch (error) {
    removeUploadedFile(req.file)
    throw error
  }
}))

router.patch('/:id', requireRoles('SUPER_ADMIN', 'ADMIN'), createWithEvidence, asyncHandler(async (req, res) => {
  const existing = await prisma.report.findUnique({ where: { id: req.params.id }, include: reportInclude })
  if (!existing) throw new HttpError(404, 'Laporan tidak ditemukan.', 'REPORT_NOT_FOUND')
  if (req.role !== 'SUPER_ADMIN' && existing.reporterId !== req.user.id) {
    throw new HttpError(403, 'Hanya pembuat laporan yang boleh mengubah laporan ini.', 'REPORT_FORBIDDEN')
  }
  if (!['DRAFT', 'REVISION_REQUESTED'].includes(existing.status) && req.role !== 'SUPER_ADMIN') {
    throw new HttpError(409, 'Laporan yang sudah diajukan/disetujui tidak boleh diubah. Gunakan alur koreksi.', 'REPORT_LOCKED')
  }
  try {
    const body = parseBody(reportSchema.partial(), req.body)
    const merged = {
      studentId: body.studentId || existing.studentId,
      reportType: body.reportType || existing.reportType,
      violationId: body.violationId !== undefined ? body.violationId : existing.violationId,
      violationLevelId: body.violationLevelId !== undefined ? body.violationLevelId : existing.violationLevelId,
      achievementId: body.achievementId !== undefined ? body.achievementId : existing.achievementId,
      reporterStudentId: body.reporterStudentId !== undefined ? body.reporterStudentId : existing.reporterStudentId,
      description: body.description || existing.description,
      incidentDate: body.incidentDate !== undefined ? body.incidentDate : existing.incidentDate,
    }
    if (existing.status === 'APPROVED' || existing.status === 'SUBMITTED') {
      throw new HttpError(409, 'Laporan terkunci. Hanya draft atau laporan yang diminta revisi yang dapat diubah.', 'REPORT_LOCKED')
    }
    const target = await resolveTarget(req, merged)
    const report = await prisma.report.update({
      where: { id: existing.id },
      data: {
        studentId: target.student.id,
        branchId: target.student.branchId,
        reportType: merged.reportType,
        violationId: target.violation?.id || null,
        violationLevelId: target.level?.id || null,
        achievementId: target.achievement?.id || null,
        reporterStudentId: merged.reporterStudentId || null,
        description: merged.description,
        incidentDate: body.incidentDate !== undefined ? parseDate(body.incidentDate) : existing.incidentDate,
        ...(req.file ? { evidencePath: uploadPathFor(req.file) } : {}),
        ...(body.status === 'SUBMITTED'
          ? { status: 'SUBMITTED', submittedAt: new Date() }
          : { status: 'DRAFT', submittedAt: null, reviewedBy: null, reviewedAt: null, reviewNotes: null }),
      },
      include: reportInclude,
    })
    await prisma.reportRevision.updateMany({ where: { reportId: report.id, status: 'OPEN' }, data: { status: 'RESOLVED', resolvedAt: new Date() } })
    await auditLog(prisma, req, { action: 'UPDATE', tableName: 'reports', recordId: report.id, oldValues: existing, newValues: report })
    res.json({ item: reportDto(report) })
  } catch (error) {
    removeUploadedFile(req.file)
    throw error
  }
}))

router.post('/:id/submit', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.report.findUnique({ where: { id: req.params.id }, include: reportInclude })
  if (!existing) throw new HttpError(404, 'Laporan tidak ditemukan.', 'REPORT_NOT_FOUND')
  if (req.role !== 'SUPER_ADMIN' && existing.reporterId !== req.user.id) {
    throw new HttpError(403, 'Hanya pembuat laporan yang boleh mengajukan laporan ini.', 'REPORT_FORBIDDEN')
  }
  if (!['DRAFT', 'REVISION_REQUESTED'].includes(existing.status)) {
    throw new HttpError(409, 'Laporan sudah diajukan atau diproses.', 'REPORT_ALREADY_SUBMITTED')
  }
  const report = await prisma.report.update({
    where: { id: existing.id },
    data: { status: 'SUBMITTED', submittedAt: new Date(), reviewedBy: null, reviewedAt: null, reviewNotes: null },
    include: reportInclude,
  })
  await prisma.reportRevision.updateMany({ where: { reportId: report.id, status: 'OPEN' }, data: { status: 'RESOLVED', resolvedAt: new Date() } })
  await auditLog(prisma, req, { action: 'SUBMIT', tableName: 'reports', recordId: report.id })
  res.json({ item: reportDto(report) })
}))

router.post('/:id/review', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(z.object({
    decision: z.enum(['APPROVE', 'REJECT', 'REVISION']),
    notes: z.string().trim().max(1000).optional().nullable(),
  }), req.body)
  const report = await prisma.report.findUnique({ where: { id: req.params.id }, include: reportInclude })
  if (!report) throw new HttpError(404, 'Laporan tidak ditemukan.', 'REPORT_NOT_FOUND')
  let result
  if (body.decision === 'APPROVE') result = await approveReport(req, report, body.notes || null)
  else if (body.decision === 'REJECT') result = await rejectReport(req, report, body.notes)
  else result = await requestRevision(req, report, body.notes)
  const full = await prisma.report.findUnique({ where: { id: report.id }, include: reportInclude })
  await auditLog(prisma, req, {
    action: `REVIEW_${body.decision}`, tableName: 'reports', recordId: report.id,
    oldValues: { status: report.status }, newValues: { status: full.status, notes: body.notes || null },
  })
  res.json({ item: reportDto(full), points: signedReportPoints(report) })
}))

router.post('/:id/correct', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(z.object({
    correctedPoints: z.coerce.number().int().min(-10000).max(10000),
    reason: z.string().trim().min(5, 'Alasan koreksi minimal 5 karakter.').max(1000),
  }), req.body)
  const report = await prisma.report.findUnique({ where: { id: req.params.id }, include: reportInclude })
  if (!report) throw new HttpError(404, 'Laporan tidak ditemukan.', 'REPORT_NOT_FOUND')
  const transaction = await correctReport(req, report, body)
  const full = await prisma.report.findUnique({ where: { id: report.id }, include: reportInclude })
  await auditLog(prisma, req, {
    action: 'CORRECT', tableName: 'reports', recordId: report.id,
    oldValues: { approvedPoints: report.approvedPoints, correctedPoints: report.correctedPoints },
    newValues: { correctedPoints: body.correctedPoints, delta: transaction.points }, reason: body.reason,
  })
  res.json({ item: reportDto(full), transaction })
}))

router.post('/:id/fake', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(z.object({ reason: z.string().trim().min(5, 'Alasan wajib diisi.').max(1000) }), req.body)
  const report = await prisma.report.findUnique({ where: { id: req.params.id }, include: reportInclude })
  if (!report) throw new HttpError(404, 'Laporan tidak ditemukan.', 'REPORT_NOT_FOUND')
  const transaction = await penalizeFakeReport(req, report)
  await auditLog(prisma, req, {
    action: 'MARK_FAKE', tableName: 'reports', recordId: report.id,
    newValues: { penalty: transaction.points, studentId: transaction.studentId }, reason: body.reason,
  })
  res.json({ ok: true, transaction })
}))

router.get('/:id/points-preview', asyncHandler(async (req, res) => {
  const report = await prisma.report.findUnique({ where: { id: req.params.id }, include: reportInclude })
  if (!report) throw new HttpError(404, 'Laporan tidak ditemukan.', 'REPORT_NOT_FOUND')
  if (req.role === 'ADMIN' && report.branchId !== req.user.branchId) throw new HttpError(403, 'Laporan berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  if (req.role === 'WALI_MURID' && (report.studentId !== req.studentId || report.status !== 'APPROVED')) {
    throw new HttpError(403, 'Anda hanya boleh membaca laporan disetujui milik santri Anda.', 'REPORT_FORBIDDEN')
  }
  res.json({
    points: signedReportPoints(report),
    label: reportPointsLabel(report),
    reporterReward: report.violationLevel?.reporterPointReward || 0,
    punishment: report.violationLevel?.punishmentDescription || null,
  })
}))

export default router
