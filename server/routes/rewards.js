import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, auditLog, authenticate, HttpError, requireRoles } from '../lib/auth.js'
import { parseBody } from '../lib/validate.js'
import { redemptionDto } from '../lib/serialize.js'
import { addPointTransaction, dedupe, lockStudent } from '../lib/points.js'
import { getNumberSetting, getSetting } from '../lib/settings.js'

const router = Router()
router.use(authenticate)

router.get('/rewards', asyncHandler(async (_req, res) => {
  const items = await prisma.reward.findMany({ where: { status: 'AKTIF' }, orderBy: { pointCost: 'asc' } })
  res.json({ items: items.map((item) => ({ id: item.id, name: item.name, description: item.description, pointCost: item.pointCost })) })
}))

const jakartaParts = () => {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
  const parts = Object.fromEntries(formatter.formatToParts(new Date()).map((part) => [part.type, part.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday, monthKey: `${parts.year}-${parts.month}` }
}

const redemptionScope = (req) => {
  if (req.role === 'SUPER_ADMIN') return {}
  if (req.role === 'ADMIN') return { student: { branchId: req.user.branchId } }
  return { studentId: req.studentId }
}

router.get('/redemptions', asyncHandler(async (req, res) => {
  const status = req.query.status
  const items = await prisma.rewardRedemption.findMany({
    where: { ...redemptionScope(req), ...(status ? { status } : {}) },
    include: { student: true, reward: true, reviewer: { select: { displayName: true, name: true } } },
    orderBy: { requestedAt: 'desc' },
    take: 200,
  })
  res.json({ items: items.map(redemptionDto) })
}))

const redeemSchema = z.object({ studentId: z.string().min(1, 'Santri wajib dipilih.'), rewardId: z.string().min(1, 'Reward wajib dipilih.') })

router.post('/redemptions', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(redeemSchema, req.body)
  const student = await prisma.student.findUnique({ where: { id: body.studentId } })
  if (!student) throw new HttpError(404, 'Santri tidak ditemukan.', 'STUDENT_NOT_FOUND')
  if (req.role === 'ADMIN' && student.branchId !== req.user.branchId) throw new HttpError(403, 'Santri berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  if (req.role === 'WALI_MURID' && student.id !== req.studentId) throw new HttpError(403, 'Anda hanya boleh mengajukan reward untuk santri Anda.', 'STUDENT_FORBIDDEN')
  const reward = await prisma.reward.findUnique({ where: { id: body.rewardId } })
  if (!reward || reward.status !== 'AKTIF') throw new HttpError(404, 'Reward tidak tersedia.', 'REWARD_NOT_FOUND')
  if (student.status !== 'AKTIF') throw new HttpError(422, 'Santri tidak aktif.', 'VALIDATION_ERROR')
  if (student.currentPoints < reward.pointCost) {
    throw new HttpError(422, `Poin santri (${student.currentPoints}) belum cukup untuk reward ${reward.pointCost} poin.`, 'INSUFFICIENT_POINTS')
  }

  const { monthKey, weekday } = jakartaParts()
  const allowedDay = await getSetting('reward.allowed_day', 'AHAD')
  const dayNames = { Sun: 'AHAD', Mon: 'SENIN', Tue: 'SELASA', Wed: 'RABU', Thu: 'KAMIS', Fri: 'JUMAT', Sat: 'SABTU' }
  if (req.role !== 'SUPER_ADMIN' && allowedDay === 'AHAD' && dayNames[weekday] !== 'AHAD') {
    throw new HttpError(422, 'Penukaran reward hanya dapat diajukan pada hari Ahad sesuai ketentuan pondok.', 'REDEMPTION_DAY')
  }

  const monthStart = new Date(`${monthKey}-01T00:00:00.000Z`)
  const monthEnd = new Date(monthStart); monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1)
  const monthRedemptions = await prisma.rewardRedemption.findMany({
    where: {
      studentId: student.id,
      status: { in: ['PENDING', 'APPROVED'] },
      requestedAt: { gte: monthStart, lt: monthEnd },
    },
  })
  const maxCount = await getNumberSetting('reward.max_redemptions_per_month', 2)
  if (monthRedemptions.length >= maxCount) throw new HttpError(422, `Batas ${maxCount} penukaran reward per bulan sudah tercapai.`, 'REDEMPTION_LIMIT')
  const maxPoints = await getNumberSetting('reward.max_points_per_month', 300)
  const usedPoints = monthRedemptions.filter((item) => item.status === 'APPROVED').reduce((sum, item) => sum + item.pointsUsed, 0)
  if (usedPoints + reward.pointCost > maxPoints) {
    throw new HttpError(422, `Total penukaran bulan ini (${usedPoints} poin) akan melebihi batas ${maxPoints} poin.`, 'REDEMPTION_POINT_LIMIT')
  }

  const approvedCount = await prisma.rewardRedemption.count({ where: { studentId: student.id, status: 'APPROVED' } })
  const firstMinimum = await getNumberSetting('reward.min_points_first', 600)
  if (approvedCount === 0 && student.currentPoints <= firstMinimum) {
    throw new HttpError(422, `Penukaran pertama memerlukan poin lebih dari ${firstMinimum}.`, 'REDEMPTION_MIN_POINTS')
  }

  const duplicate = await prisma.rewardRedemption.findFirst({ where: { studentId: student.id, rewardId: reward.id, status: 'PENDING' } })
  if (duplicate) throw new HttpError(409, 'Sudah ada pengajuan reward yang sama dan masih menunggu.', 'REDEMPTION_DUPLICATE')

  const redemption = await prisma.rewardRedemption.create({
    data: { studentId: student.id, rewardId: reward.id, pointsUsed: reward.pointCost, status: 'PENDING' },
    include: { student: true, reward: true },
  })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'reward_redemptions', recordId: redemption.id, newValues: redemption })
  res.status(201).json({ item: redemptionDto(redemption) })
}))

router.post('/redemptions/:id/review', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(z.object({ decision: z.enum(['APPROVE', 'REJECT']), notes: z.string().trim().max(1000).optional().nullable() }), req.body)
  const existing = await prisma.rewardRedemption.findUnique({ where: { id: req.params.id }, include: { student: true, reward: true } })
  if (!existing) throw new HttpError(404, 'Pengajuan reward tidak ditemukan.', 'REDEMPTION_NOT_FOUND')
  if (existing.status !== 'PENDING') throw new HttpError(409, 'Pengajuan ini sudah diproses.', 'REDEMPTION_PROCESSED')
  if (req.role === 'ADMIN' && existing.student.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Pengajuan berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
  }

  if (body.decision === 'REJECT') {
    const rejected = await prisma.rewardRedemption.update({
      where: { id: existing.id },
      data: { status: 'REJECTED', reviewedBy: req.user.id, reviewedAt: new Date(), reviewNotes: body.notes || null },
      include: { student: true, reward: true, reviewer: true },
    })
    await prisma.notification.create({
      data: {
        userId: req.user.id, type: 'REDEMPTION_REJECTED', title: 'Penukaran reward ditolak',
        message: `Penukaran ${existing.reward.name} untuk ${existing.student.fullName} ditolak.${body.notes ? ` Catatan: ${body.notes}` : ''}`,
      },
    })
    await auditLog(prisma, req, { action: 'REJECT', tableName: 'reward_redemptions', recordId: existing.id, reason: body.notes || null })
    return res.json({ item: redemptionDto(rejected) })
  }

  const result = await prisma.$transaction(async (tx) => {
    const locked = await lockStudent(tx, existing.studentId)
    if (Number(locked.current_points) < existing.pointsUsed) {
      throw new HttpError(422, `Poin santri tidak cukup saat persetujuan (tersedia ${locked.current_points}, dibutuhkan ${existing.pointsUsed}).`, 'INSUFFICIENT_POINTS')
    }
    const transaction = await addPointTransaction(tx, {
      studentId: existing.studentId,
      type: 'PENUKARAN_REWARD',
      points: -Math.abs(existing.pointsUsed),
      description: `Penukaran reward: ${existing.reward.name}`,
      createdBy: req.user.id,
      verifiedBy: req.user.id,
      dedupeKey: dedupe.redemption(existing.id),
    })
    const approved = await tx.rewardRedemption.update({
      where: { id: existing.id },
      data: { status: 'APPROVED', reviewedBy: req.user.id, reviewedAt: new Date(), reviewNotes: body.notes || null, transactionId: transaction.id },
      include: { student: true, reward: true, reviewer: true },
    })
    return { approved, transaction }
  })
  await prisma.notification.create({
    data: {
      userId: req.user.id, type: 'REDEMPTION_APPROVED', title: 'Penukaran reward disetujui',
      message: `Penukaran ${existing.reward.name} untuk ${existing.student.fullName} disetujui (-${existing.pointsUsed} poin).`,
    },
  })
  await auditLog(prisma, req, { action: 'APPROVE', tableName: 'reward_redemptions', recordId: existing.id, newValues: { transactionId: result.transaction.id } })
  res.json({ item: redemptionDto(result.approved), transaction: result.transaction })
}))

export default router
