import { Router } from 'express'
import { prisma } from '../db.js'
import { asyncHandler, authenticate } from '../lib/auth.js'
import { settingsObject } from '../lib/settings.js'
import { activityDto } from '../lib/serialize.js'
import { SHOLAT_PRAYERS, SHOLAT_INPUT_STATUSES } from '../lib/attendance.js'

const router = Router()
router.use(authenticate)

router.get('/', asyncHandler(async (req, res) => {
  const branchWhere = req.role === 'SUPER_ADMIN' ? {} : req.user.branchId ? { id: req.user.branchId } : { id: '__none__' }
  const [branches, dormitories, categories, activities, violations, achievements, rewards, settings, teachers] = await Promise.all([
    prisma.branch.findMany({ where: branchWhere, orderBy: { name: 'asc' } }),
    prisma.dormitory.findMany({
      where: req.role === 'SUPER_ADMIN' ? {} : { branchId: req.user.branchId || '__none__' },
      include: { branch: true },
      orderBy: { name: 'asc' },
    }),
    prisma.activityCategory.findMany({ orderBy: { name: 'asc' } }),
    prisma.activity.findMany({
      where: req.role === 'SUPER_ADMIN' ? {} : req.user.branchId ? { OR: [{ branchId: null }, { branchId: req.user.branchId }] } : { branchId: null },
      include: { participantCategory: true, branch: true, dormitory: true, _count: { select: { attendances: true } } },
      orderBy: [{ activityDate: 'desc' }, { name: 'asc' }],
    }),
    prisma.violation.findMany({
      where: { status: 'AKTIF' },
      include: { levels: { orderBy: { level: 'asc' } } },
      orderBy: { name: 'asc' },
    }),
    prisma.achievement.findMany({ where: { status: 'AKTIF' }, orderBy: { points: 'asc' } }),
    prisma.reward.findMany({ where: { status: 'AKTIF' }, orderBy: { pointCost: 'asc' } }),
    settingsObject(),
    prisma.user.findMany({
      where: { OR: [{ canTeach: true }, { role: { name: 'SUPER_ADMIN' } }], status: 'AKTIF', ...(req.role === 'SUPER_ADMIN' ? {} : { branchId: req.user.branchId || '__none__' }) },
      select: { id: true, displayName: true, name: true, branch: { select: { name: true } } },
      orderBy: { displayName: 'asc' },
    }),
  ])

  const publicSettings = Object.fromEntries(Object.entries(settings).filter(([key]) => !key.startsWith('secret.')))

  res.json({
    branches: branches.map((branch) => ({ id: branch.id, name: branch.name, address: branch.address, responsiblePerson: branch.responsiblePerson, status: branch.status })),
    dormitories: dormitories.map((dorm) => ({
      id: dorm.id, name: dorm.name, branchId: dorm.branchId, branch: dorm.branch?.name, capacity: dorm.capacity,
      gender: dorm.genderCategory ? (dorm.genderCategory === 'IKHWAN' ? 'Ikhwan' : 'Akhwat') : 'Belum Ditentukan',
      genderRaw: dorm.genderCategory, status: dorm.status,
    })),
    activityCategories: categories.map((category) => ({
      id: category.id, name: category.name,
      gender: category.genderCategory ? (category.genderCategory === 'IKHWAN' ? 'Ikhwan' : 'Akhwat') : null,
    })),
    activities: activities.map(activityDto),
    violations: violations.map((violation) => ({
      id: violation.id, name: violation.name, severity: violation.severity, description: violation.description,
      levels: violation.levels.map((level) => ({
        id: level.id, level: level.level, punishmentDescription: level.punishmentDescription,
        studentPointDeduction: level.studentPointDeduction, reporterPointReward: level.reporterPointReward,
      })),
    })),
    achievements: achievements.map((item) => ({ id: item.id, name: item.name, points: item.points, description: item.description })),
    rewards: rewards.map((item) => ({ id: item.id, name: item.name, pointCost: item.pointCost, description: item.description })),
    teachers: teachers.map((teacher) => ({ id: teacher.id, name: teacher.displayName || teacher.name, displayName: teacher.displayName || teacher.name, branch: teacher.branch?.name || 'Semua Cabang' })),
    settings: publicSettings,
    options: {
      genders: ['IKHWAN', 'AKHWAT'],
      studentStatuses: ['AKTIF', 'PERLU_PERHATIAN', 'NONAKTIF'],
      prayers: SHOLAT_PRAYERS,
      attendanceStatuses: [...SHOLAT_INPUT_STATUSES, 'TIDAK_HADIR'],
      attendanceInputStatuses: SHOLAT_INPUT_STATUSES,
      reportStatuses: ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED'],
      reportTypes: ['PELANGGARAN', 'PRESTASI'],
      severities: ['RINGAN', 'SEDANG', 'BERAT', 'SANGAT_BERAT'],
    },
  })
}))

export default router
