import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, assertStudentQueryAccess, authenticate } from '../lib/auth.js'
import { pointTransactionDto, reportDto, scheduleDto, studentDto, tahfidzRecordDto } from '../lib/serialize.js'
import { thresholdForPoints } from '../lib/points.js'
import { dateKey, optionalDateOnly, parseDate, parseQuery } from '../lib/validate.js'
import { getNumberSetting } from '../lib/settings.js'

const router = Router()
router.use(authenticate)

const reportInclude = { student: true, branch: true, reporter: true, reviewer: true, violation: true, violationLevel: true, achievement: true, reporterStudent: true }

router.get('/dashboard', asyncHandler(async (req, res) => {
  const today = dateKey(new Date())
  const todayDate = parseDate(today)

  if (req.role === 'WALI_MURID') {
    const student = await prisma.student.findUnique({
      where: { id: req.studentId },
      include: { branch: true, dormitory: true, _count: { select: { guardians: true } } },
    })
    const [attendanceGrouped, tahfidzAggregate, reports, transactions, schedules, redemptions, unread] = await Promise.all([
      prisma.attendance.groupBy({ by: ['status'], where: { studentId: student.id }, _count: { _all: true } }),
      prisma.tahfidzRecord.aggregate({ where: { studentId: student.id }, _max: { juz: true }, _sum: { pages: true } }),
      prisma.report.findMany({ where: { studentId: student.id, status: 'APPROVED' }, include: reportInclude, orderBy: { reviewedAt: 'desc' }, take: 5 }),
      prisma.pointTransaction.findMany({ where: { studentId: student.id }, include: { creator: true, verifier: true, student: true }, orderBy: { createdAt: 'desc' }, take: 8 }),
      prisma.tahfidzSchedule.findMany({
        where: { students: { some: { studentId: student.id } }, scheduleDate: { gte: todayDate } },
        include: { teacher: true, branch: true, dormitory: true, students: { include: { student: true } } },
        orderBy: [{ scheduleDate: 'asc' }, { startTime: 'asc' }], take: 5,
      }),
      prisma.rewardRedemption.findMany({ where: { studentId: student.id }, include: { student: true, reward: true, reviewer: true }, orderBy: { requestedAt: 'desc' }, take: 5 }),
      prisma.notification.count({ where: { userId: req.user.id, readAt: null } }),
    ])
    const total = attendanceGrouped.reduce((sum, row) => sum + row._count._all, 0)
    const present = attendanceGrouped.filter((row) => ['HADIR', 'TERLAMBAT'].includes(row.status)).reduce((sum, row) => sum + row._count._all, 0)
    const latestTahfidz = await prisma.tahfidzRecord.findMany({
      where: { studentId: student.id }, include: { student: true, teacher: true, schedule: true }, orderBy: { recordDate: 'desc' }, take: 5,
    })
    return res.json({
      role: req.role,
      student: studentDto(student, {
        attendance: total ? Math.round((present / total) * 100) : null,
        tahfidzJuz: tahfidzAggregate._max.juz,
        tahfidzPages: tahfidzAggregate._sum.pages || 0,
      }),
      threshold: await thresholdForPoints(student.currentPoints),
      attendance: { total, present, byStatus: Object.fromEntries(attendanceGrouped.map((row) => [row.status, row._count._all])) },
      unreadNotifications: unread,
      reports: reports.map(reportDto),
      transactions: transactions.map(pointTransactionDto),
      schedules: schedules.map(scheduleDto),
      tahfidzRecords: latestTahfidz.map(tahfidzRecordDto),
      redemptions: redemptions.map((item) => ({
        id: item.id, rewardName: item.reward.name, pointsUsed: item.pointsUsed, status: item.status, requestedAt: item.requestedAt,
      })),
    })
  }

  const branchFilter = req.role === 'ADMIN' ? { branchId: req.user.branchId } : {}
  const attendanceBranchFilter = req.role === 'ADMIN' ? { student: { branchId: req.user.branchId } } : {}
  const reportBranchFilter = req.role === 'ADMIN' ? { branchId: req.user.branchId } : {}
  const sp1 = await getNumberSetting('point.threshold.sp1', 300)

  const [
    studentCount, dormitoryCount, branchCount, pendingReports, revisionReports, pendingRedemptions,
    todayAttendance, lowPoints, todayActivities, recentReports, recentTransactions, reportCounts,
  ] = await Promise.all([
    prisma.student.count({ where: { status: 'AKTIF', ...branchFilter } }),
    prisma.dormitory.count({ where: { status: 'AKTIF', ...(req.role === 'ADMIN' ? { branchId: req.user.branchId } : {}) } }),
    prisma.branch.count({ where: req.role === 'ADMIN' ? { id: req.user.branchId } : {} }),
    prisma.report.count({ where: { status: 'SUBMITTED', ...reportBranchFilter } }),
    prisma.report.count({ where: { status: 'REVISION_REQUESTED', ...reportBranchFilter } }),
    prisma.rewardRedemption.count({ where: { status: 'PENDING', ...(req.role === 'ADMIN' ? { student: { branchId: req.user.branchId } } : {}) } }),
    prisma.attendance.groupBy({ by: ['status'], where: { attendanceDate: todayDate, ...attendanceBranchFilter }, _count: { _all: true } }),
    prisma.student.findMany({
      where: { status: 'AKTIF', currentPoints: { lte: sp1 }, ...branchFilter },
      include: { branch: true, dormitory: true }, orderBy: { currentPoints: 'asc' }, take: 8,
    }),
    prisma.activity.findMany({
      where: { status: 'AKTIF', activityDate: todayDate, ...(req.role === 'ADMIN' ? { OR: [{ branchId: null }, { branchId: req.user.branchId }] } : {}) },
      include: { participantCategory: true, branch: true, dormitory: true, students: { include: { student: true } }, _count: { select: { attendances: true } } },
      orderBy: { startTime: 'asc' },
    }),
    prisma.report.findMany({
      where: reportBranchFilter, include: reportInclude, orderBy: { createdAt: 'desc' }, take: 6,
    }),
    prisma.pointTransaction.findMany({
      where: req.role === 'ADMIN' ? { student: { branchId: req.user.branchId } } : {},
      include: { creator: true, verifier: true, student: true }, orderBy: { createdAt: 'desc' }, take: 8,
    }),
    prisma.report.groupBy({ by: ['status'], where: reportBranchFilter, _count: { _all: true } }),
  ])

  const attendanceTotal = todayAttendance.reduce((sum, row) => sum + row._count._all, 0)
  const attendancePresent = todayAttendance.filter((row) => ['HADIR', 'TERLAMBAT'].includes(row.status)).reduce((sum, row) => sum + row._count._all, 0)

  res.json({
    role: req.role,
    today,
    stats: {
      students: studentCount,
      branches: branchCount,
      dormitories: dormitoryCount,
      pendingReports,
      revisionReports,
      pendingRedemptions,
      attendancePresent,
      attendanceTotal,
      attendancePercent: attendanceTotal ? Math.round((attendancePresent / attendanceTotal) * 100) : null,
      lowPointCount: lowPoints.length,
    },
    reportCounts: Object.fromEntries(reportCounts.map((row) => [row.status, row._count._all])),
    todayAttendance: Object.fromEntries(todayAttendance.map((row) => [row.status, row._count._all])),
    lowPoints: lowPoints.map((student) => studentDto(student)),
    todayActivities: todayActivities.map((activity) => ({
      id: activity.id, name: activity.name, startTime: activity.startTime, endTime: activity.endTime,
      category: activity.participantCategory?.name || '-', branch: activity.branch?.name || 'Semua Cabang',
      participantCount: activity.students.length, recordedCount: activity._count.attendances,
    })),
    recentReports: recentReports.map(reportDto),
    recentTransactions: recentTransactions.map(pointTransactionDto),
  })
}))

router.get('/points/transactions', asyncHandler(async (req, res) => {
  const query = parseQuery(z.object({
    studentId: z.string().optional(), type: z.string().optional(), from: optionalDateOnly, to: optionalDateOnly,
    page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(20),
  }), req.query)
  const where = {}
  if (req.role === 'ADMIN') where.student = { branchId: req.user.branchId }
  if (req.role === 'WALI_MURID') where.studentId = req.studentId
  if (query.studentId) {
    await assertStudentQueryAccess(req, query.studentId)
    where.studentId = query.studentId
  }
  if (query.type) where.transactionType = query.type
  if (query.from || query.to) where.createdAt = { ...(query.from ? { gte: parseDate(query.from) } : {}), ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}) }
  const [total, items] = await Promise.all([
    prisma.pointTransaction.count({ where }),
    prisma.pointTransaction.findMany({
      where, include: { creator: true, verifier: true, student: true },
      orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize,
    }),
  ])
  res.json({ items: items.map(pointTransactionDto), total, page: query.page, pageSize: query.pageSize, pageCount: Math.max(1, Math.ceil(total / query.pageSize)) })
}))

export default router
