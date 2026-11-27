import { prisma } from '../db.js'
import { HttpError } from './auth.js'
import { getNumberSetting, getSetting } from './settings.js'

// Kunci unik mencegah poin ganda meski aksi dikirim berulang / request paralel.
export const dedupe = {
  reportMain: (reportId) => `report:${reportId}:main`,
  reportReporter: (reportId) => `report:${reportId}:reporter`,
  reportPenalty: (reportId) => `report:${reportId}:penalty`,
  reportCorrection: (reportId, seq) => `report:${reportId}:correction:${seq}`,
  redemption: (redemptionId) => `redemption:${redemptionId}`,
}

export const lockStudent = async (tx, studentId) => {
  const rows = await tx.$queryRaw`SELECT id, current_points FROM students WHERE id = ${studentId} FOR UPDATE`
  if (!rows.length) throw new HttpError(404, 'Santri tidak ditemukan.', 'STUDENT_NOT_FOUND')
  return rows[0]
}

// Menambahkan transaksi poin dan memperbarui saldo secara atomik.
export const addPointTransaction = async (tx, {
  studentId, reportId = null, type, points, description, createdBy, verifiedBy = null, dedupeKey = null,
}) => {
  if (dedupeKey) {
    const existing = await tx.pointTransaction.findUnique({ where: { dedupeKey } })
    if (existing) return existing
  }
  const student = await lockStudent(tx, studentId)
  const before = Number(student.current_points)
  const after = before + Number(points)
  const transaction = await tx.pointTransaction.create({
    data: {
      studentId,
      reportId,
      transactionType: type,
      points,
      balanceBefore: before,
      balanceAfter: after,
      description,
      createdBy,
      verifiedBy,
      dedupeKey,
    },
  })
  await tx.student.update({ where: { id: studentId }, data: { currentPoints: after } })
  return transaction
}

export const signedReportPoints = (report) => {
  if (report.reportType === 'PELANGGARAN') {
    return -(report.violationLevel?.studentPointDeduction ?? 0)
  }
  return report.achievement?.points ?? 0
}

export const reportPointsLabel = (report) => {
  const points = signedReportPoints(report)
  return points >= 0 ? `+${points}` : `${points}`
}

export const createReportNotification = async (tx, { userId, type, title, message, reportId }) => {
  if (!userId) return null
  return tx.notification.create({ data: { userId, type, title, message, relatedReportId: reportId } })
}

export const assertCanReview = (req, report) => {
  if (report.status !== 'SUBMITTED') {
    throw new HttpError(409, 'Hanya laporan berstatus Diajukan yang dapat direview.', 'REPORT_NOT_SUBMITTED')
  }
  if (report.reporterId === req.user.id) {
    throw new HttpError(403, 'Anda tidak boleh menyetujui laporan yang Anda buat sendiri.', 'SELF_REVIEW_FORBIDDEN')
  }
  if (req.role === 'ADMIN' && report.branchId && report.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Laporan berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  }
}

// Menyetujui laporan: transaksi poin utama + bonus pelapor dibuat sekali saja.
export const approveReport = async (req, report, notes = null) => prisma.$transaction(async (tx) => {
  assertCanReview(req, report)
  const basePoints = signedReportPoints(report)
  const main = await addPointTransaction(tx, {
    studentId: report.studentId,
    reportId: report.id,
    type: report.reportType === 'PELANGGARAN' ? 'PELANGGARAN' : 'PRESTASI',
    points: basePoints,
    description: report.reportType === 'PELANGGARAN'
      ? `Pelanggaran: ${report.violation?.name || 'Pelanggaran'} (level ${report.violationLevel?.level || '-'})`
      : `Prestasi: ${report.achievement?.name || 'Prestasi'}`,
    createdBy: req.user.id,
    verifiedBy: req.user.id,
    dedupeKey: dedupe.reportMain(report.id),
  })

  let reporterTransaction = null
  const reporterRewardEnabled = await getSetting('point.reporter_reward_after_verification_only', true)
  const reward = report.violationLevel?.reporterPointReward ?? 0
  if (reporterRewardEnabled && report.reporterStudentId && report.reportType === 'PELANGGARAN' && reward > 0) {
    reporterTransaction = await addPointTransaction(tx, {
      studentId: report.reporterStudentId,
      reportId: report.id,
      type: 'BONUS_PELAPOR',
      points: reward,
      description: `Bonus pelapor laporan #${report.id.slice(-6)} (diberikan setelah verifikasi)`,
      createdBy: req.user.id,
      verifiedBy: req.user.id,
      dedupeKey: dedupe.reportReporter(report.id),
    })
  }

  const updated = await tx.report.update({
    where: { id: report.id },
    data: {
      status: 'APPROVED',
      reviewedBy: req.user.id,
      reviewedAt: new Date(),
      reviewNotes: notes,
      approvedPoints: basePoints,
    },
  })
  await tx.reportRevision.updateMany({ where: { reportId: report.id, status: 'OPEN' }, data: { status: 'RESOLVED', resolvedAt: new Date() } })
  await createReportNotification(tx, {
    userId: report.reporterId,
    type: 'REPORT_APPROVED',
    title: 'Laporan disetujui',
    message: `Laporan ${report.reportType === 'PELANGGARAN' ? 'pelanggaran' : 'prestasi'} untuk ${report.student?.fullName || 'santri'} disetujui (${basePoints >= 0 ? '+' : ''}${basePoints} poin).`,
    reportId: report.id,
  })
  return { report: updated, main, reporterTransaction }
})

export const rejectReport = async (req, report, notes) => prisma.$transaction(async (tx) => {
  assertCanReview(req, report)
  if (!notes) throw new HttpError(400, 'Alasan penolakan wajib diisi.', 'VALIDATION_ERROR')
  const updated = await tx.report.update({
    where: { id: report.id },
    data: { status: 'REJECTED', reviewedBy: req.user.id, reviewedAt: new Date(), reviewNotes: notes },
  })
  await createReportNotification(tx, {
    userId: report.reporterId,
    type: 'REPORT_REJECTED',
    title: 'Laporan ditolak',
    message: `Laporan untuk ${report.student?.fullName || 'santri'} ditolak. Alasan: ${notes}`,
    reportId: report.id,
  })
  return { report: updated }
})

export const requestRevision = async (req, report, reason) => prisma.$transaction(async (tx) => {
  if (report.status !== 'SUBMITTED') throw new HttpError(409, 'Hanya laporan berstatus Diajukan yang dapat diminta revisi.', 'REPORT_NOT_SUBMITTED')
  if (report.reporterId === req.user.id) throw new HttpError(403, 'Anda tidak boleh meminta revisi laporan sendiri.', 'SELF_REVIEW_FORBIDDEN')
  if (req.role === 'ADMIN' && report.branchId && report.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Laporan berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  }
  if (!reason) throw new HttpError(400, 'Catatan revisi wajib diisi.', 'VALIDATION_ERROR')
  const updated = await tx.report.update({
    where: { id: report.id },
    data: { status: 'REVISION_REQUESTED', reviewedBy: req.user.id, reviewedAt: new Date(), reviewNotes: reason },
  })
  await tx.reportRevision.create({ data: { reportId: report.id, requestedBy: req.user.id, reason } })
  await createReportNotification(tx, {
    userId: report.reporterId,
    type: 'REPORT_REVISION',
    title: 'Revisi laporan diminta',
    message: `Laporan untuk ${report.student?.fullName || 'santri'} perlu direvisi. Catatan: ${reason}`,
    reportId: report.id,
  })
  return { report: updated }
})

// Koreksi laporan yang sudah disetujui: transaksi penyesuaian (append-only).
export const correctReport = async (req, report, { correctedPoints, reason }) => prisma.$transaction(async (tx) => {
  if (report.status !== 'APPROVED') throw new HttpError(409, 'Hanya laporan disetujui yang dapat dikoreksi.', 'REPORT_NOT_APPROVED')
  if (req.role === 'ADMIN' && report.branchId && report.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Laporan berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  }
  const current = report.correctedPoints ?? report.approvedPoints ?? 0
  const delta = Number(correctedPoints) - Number(current)
  if (delta === 0) throw new HttpError(400, 'Nilai koreksi sama dengan poin saat ini.', 'NO_CHANGE')
  const seq = report.correctionCount + 1
  const transaction = await addPointTransaction(tx, {
    studentId: report.studentId,
    reportId: report.id,
    type: 'KOREKSI',
    points: delta,
    description: `Koreksi laporan #${report.id.slice(-6)}: ${reason}`,
    createdBy: req.user.id,
    verifiedBy: req.user.id,
    dedupeKey: dedupe.reportCorrection(report.id, seq),
  })
  await tx.report.update({
    where: { id: report.id },
    data: {
      correctedPoints: Number(correctedPoints),
      correctionReason: reason,
      correctionCount: seq,
    },
  })
  return transaction
})

// Sanksi laporan palsu (-50 poin pelapor) setelah persetujuan Super Admin.
export const penalizeFakeReport = async (req, report) => prisma.$transaction(async (tx) => {
  if (report.status !== 'APPROVED') throw new HttpError(409, 'Laporan palsu hanya dapat diproses setelah laporan disetujui.', 'REPORT_NOT_APPROVED')
  const penalty = await getNumberSetting('point.fake_report_penalty', 50)
  const targetStudentId = report.reporterStudentId
  if (!targetStudentId) {
    throw new HttpError(409, 'Laporan tidak memiliki santri pelapor sehingga sanksi poin tidak dapat diterapkan.', 'REPORTER_STUDENT_MISSING')
  }
  const transaction = await addPointTransaction(tx, {
    studentId: targetStudentId,
    reportId: report.id,
    type: 'DENDA_LAPORAN_PALSU',
    points: -Math.abs(penalty),
    description: `Denda laporan palsu #${report.id.slice(-6)}`,
    createdBy: req.user.id,
    verifiedBy: req.user.id,
    dedupeKey: dedupe.reportPenalty(report.id),
  })
  await tx.report.update({ where: { id: report.id }, data: { reviewNotes: `${report.reviewNotes || ''}\n[Laporan palsu] Denda ${Math.abs(penalty)} poin.`.trim() } })
  return transaction
})

export const thresholdForPoints = async (points) => {
  const sp1 = await getNumberSetting('point.threshold.sp1', 300)
  const sp2 = await getNumberSetting('point.threshold.sp2', 150)
  const relocation = await getNumberSetting('point.threshold.relocation', 100)
  const pleno = await getNumberSetting('point.threshold.pleno', 0)
  if (points <= pleno) return { level: 'PLENO', label: 'Sidang pleno / pemulangan', tone: 'red' }
  if (points <= relocation) return { level: 'RELOCATION', label: 'Pemindahan ke Pondok Cabang Pabuaran', tone: 'red' }
  if (points <= sp2) return { level: 'SP2', label: 'SP 2 + pemanggilan orang tua', tone: 'amber' }
  if (points <= sp1) return { level: 'SP1', label: 'Peringatan SP 1', tone: 'amber' }
  return { level: 'AMAN', label: 'Poin aman', tone: 'green' }
}
