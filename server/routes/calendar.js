// Kalender operasional: agenda kegiatan yang benar-benar terjadwal di database.
// Memakai model Activity/ActivityStudent yang sudah ada — tidak ada model atau
// endpoint duplikat. Hanya SUPER_ADMIN dan ADMIN; WALI_MURID ditolak.
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, authenticate, HttpError, requireRoles } from '../lib/auth.js'
import { dateKey, optionalId, parseDate, parseQuery } from '../lib/validate.js'

const router = Router()
router.use(authenticate, requireRoles('SUPER_ADMIN', 'ADMIN'))

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Bulan harus berformat YYYY-MM.')
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus berformat YYYY-MM-DD.')
const pad = (value) => String(value).padStart(2, '0')

const calendarQuery = z.object({
  startDate: daySchema.optional(),
  endDate: daySchema.optional(),
  // Alias lama tetap diterima agar klien yang sudah terpasang tidak putus.
  from: daySchema.optional(),
  to: daySchema.optional(),
  month: monthSchema.optional(),
  branchId: optionalId,
}).superRefine((value, ctx) => {
  const start = value.startDate || value.from
  const end = value.endDate || value.to
  if ((start && !end) || (!start && end)) {
    ctx.addIssue({ code: 'custom', message: 'startDate dan endDate harus diisi bersamaan.', path: ['startDate'] })
  }
  if (start && end && start > end) {
    ctx.addIssue({ code: 'custom', message: 'startDate tidak boleh setelah endDate.', path: ['startDate'] })
  }
})

const monthRange = (month) => {
  const [year, monthNumber] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  return {
    from: `${year}-${pad(monthNumber)}-01`,
    to: `${year}-${pad(monthNumber)}-${pad(lastDay)}`,
    month,
  }
}

const resolveRange = (query) => {
  const start = query.startDate || query.from
  const end = query.endDate || query.to
  if (start && end) return { from: start, to: end, month: null }
  if (query.month) return monthRange(query.month)
  // Tanpa parameter: bulan berjalan. Endpoint tidak pernah mengembalikan 404
  // hanya karena klien belum mengirim rentang tanggal.
  const now = new Date()
  return monthRange(`${now.getFullYear()}-${pad(now.getMonth() + 1)}`)
}

const calendarActivityDto = (activity) => {
  const participants = activity.students.map((link) => ({
    id: link.student.id,
    nis: link.student.nis,
    name: link.student.fullName,
  }))
  return {
    id: activity.id,
    activityId: activity.id,
    title: activity.name,
    name: activity.name,
    date: dateKey(activity.activityDate),
    activityDate: dateKey(activity.activityDate),
    startTime: activity.startTime || '',
    endTime: activity.endTime || '',
    category: activity.participantCategory?.name || '-',
    branchId: activity.branchId || null,
    branch: activity.branch?.name || 'Semua Cabang',
    branchName: activity.branch?.name || 'Semua Cabang',
    dormitoryId: activity.dormitoryId || null,
    dorm: activity.dormitory?.name || 'Semua Asrama',
    dormitoryName: activity.dormitory?.name || 'Semua Asrama',
    location: activity.location || '',
    description: activity.description || '',
    notes: activity.notes || '',
    participantCount: participants.length,
    participants,
    participantNames: participants.map((item) => item.name),
  }
}

router.get('/activities', asyncHandler(async (req, res) => {
  const query = parseQuery(calendarQuery, req.query)
  const range = resolveRange(query)

  // Batasi rentang agar endpoint tidak pernah mengambil seluruh data kegiatan.
  const days = (parseDate(range.to) - parseDate(range.from)) / 86400000
  if (days > 366) throw new HttpError(422, 'Rentang kalender maksimal satu tahun.', 'RANGE_TOO_LARGE')

  const endExclusive = parseDate(range.to)
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)
  const where = {
    status: 'AKTIF',
    activityDate: { gte: parseDate(range.from), lt: endExclusive },
  }

  if (req.role === 'ADMIN') {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    if (query.branchId && query.branchId !== req.user.branchId) {
      throw new HttpError(403, 'Anda hanya boleh melihat agenda cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
    }
    // Admin tidak menerima agenda "Semua Cabang" maupun cabang lain.
    where.branchId = req.user.branchId
  } else if (query.branchId) {
    // Filter branchId hanya dipakai Super Admin.
    where.branchId = query.branchId
  }

  const activities = await prisma.activity.findMany({
    where,
    include: {
      branch: true,
      dormitory: true,
      participantCategory: true,
      students: { include: { student: { select: { id: true, nis: true, fullName: true } } } },
    },
    orderBy: [{ activityDate: 'asc' }, { startTime: 'asc' }, { name: 'asc' }],
  })

  res.json({
    role: req.role,
    startDate: range.from,
    endDate: range.to,
    from: range.from,
    to: range.to,
    month: range.month,
    total: activities.length,
    items: activities.map(calendarActivityDto),
  })
}))

export default router
