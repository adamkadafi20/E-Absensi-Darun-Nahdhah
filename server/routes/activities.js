import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, auditLog, authenticate, HttpError, requireRoles } from '../lib/auth.js'
import { optionalDateOnly, optionalId, optionalTimeOnly, pagination, parseBody, parseDate, parseQuery } from '../lib/validate.js'
import { activityDto } from '../lib/serialize.js'
import { syncActivityStudents } from '../lib/participants.js'

const router = Router()
router.use(authenticate)

const activityInclude = { participantCategory: true, branch: true, dormitory: true, students: { include: { student: true } }, _count: { select: { attendances: true } } }

const activitySchema = z.object({
  name: z.string().trim().min(1, 'Nama kegiatan wajib diisi.').max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  schedule: z.string().trim().max(200).optional().nullable(),
  activityDate: optionalDateOnly,
  startTime: optionalTimeOnly,
  endTime: optionalTimeOnly,
  branchId: optionalId,
  dormitoryId: optionalId,
  participantCategoryId: optionalId,
  location: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(['AKTIF', 'NONAKTIF']).optional(),
})

const scopeWhere = (req, query) => {
  const where = {}
  if (req.role !== 'SUPER_ADMIN') {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    where.OR = [{ branchId: null }, { branchId: req.user.branchId }]
  }
  if (query.branchId) where.branchId = query.branchId
  if (query.categoryId) where.participantCategoryId = query.categoryId
  if (query.date) where.activityDate = parseDate(query.date)
  if (query.search) where.name = { contains: query.search }
  if (query.status) where.status = query.status
  return where
}

router.get('/activities', asyncHandler(async (req, res) => {
  const query = parseQuery(pagination.extend({
    branchId: optionalId, categoryId: optionalId, date: optionalDateOnly, search: z.string().trim().optional(), status: z.enum(['AKTIF', 'NONAKTIF']).optional(), all: z.coerce.boolean().optional(),
  }), req.query)
  const where = scopeWhere(req, query)
  const [total, items] = await Promise.all([
    prisma.activity.count({ where }),
    prisma.activity.findMany({
      where, include: activityInclude,
      orderBy: [{ activityDate: 'desc' }, { name: 'asc' }],
      ...(query.all ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    }),
  ])
  res.json({
    items: items.map(activityDto), total,
    page: query.all ? 1 : query.page, pageSize: query.all ? total : query.pageSize,
    pageCount: query.all ? 1 : Math.max(1, Math.ceil(total / query.pageSize)),
  })
}))

const resolveActivityPlacement = async (req, input) => {
  let branchId = input.branchId || null
  if (req.role === 'ADMIN') {
    if (branchId && branchId !== req.user.branchId) throw new HttpError(403, 'Kegiatan hanya boleh dibuat di cabang Anda.', 'BRANCH_FORBIDDEN')
    branchId = req.user.branchId
  }
  let dormitoryId = input.dormitoryId || null
  if (dormitoryId) {
    const dorm = await prisma.dormitory.findUnique({ where: { id: dormitoryId } })
    if (!dorm) throw new HttpError(422, 'Asrama tidak ditemukan.', 'VALIDATION_ERROR')
    if (branchId && dorm.branchId !== branchId) throw new HttpError(422, 'Asrama tidak berada di cabang kegiatan.', 'VALIDATION_ERROR')
    if (req.role === 'ADMIN' && dorm.branchId !== req.user.branchId) throw new HttpError(403, 'Asrama berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
  }
  if (input.participantCategoryId) {
    const category = await prisma.activityCategory.findUnique({ where: { id: input.participantCategoryId } })
    if (!category) throw new HttpError(422, 'Kategori peserta tidak ditemukan.', 'VALIDATION_ERROR')
  }
  return { branchId, dormitoryId }
}

router.post('/activities', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(activitySchema, req.body)
  const placement = await resolveActivityPlacement(req, body)
  if (body.startTime && body.endTime && body.startTime >= body.endTime) throw new HttpError(422, 'Jam selesai harus setelah jam mulai.', 'VALIDATION_ERROR')
  const activity = await prisma.$transaction(async (tx) => {
    const created = await tx.activity.create({
      data: {
        name: body.name,
        description: body.description || null,
        schedule: body.schedule || null,
        activityDate: parseDate(body.activityDate),
        startTime: body.startTime || null,
        endTime: body.endTime || null,
        branchId: placement.branchId,
        dormitoryId: placement.dormitoryId,
        participantCategoryId: body.participantCategoryId || null,
        location: body.location || null,
        notes: body.notes || null,
        status: body.status || 'AKTIF',
      },
      include: { participantCategory: true },
    })
    await syncActivityStudents(tx, created)
    return created
  })
  const full = await prisma.activity.findUnique({ where: { id: activity.id }, include: activityInclude })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'activities', recordId: activity.id, newValues: full })
  res.status(201).json({ item: activityDto(full) })
}))

router.patch('/activities/:id', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.activity.findUnique({ where: { id: req.params.id }, include: { participantCategory: true } })
  if (!existing) throw new HttpError(404, 'Kegiatan tidak ditemukan.', 'ACTIVITY_NOT_FOUND')
  if (req.role === 'ADMIN' && existing.branchId && existing.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Kegiatan berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
  }
  const body = parseBody(activitySchema.partial(), req.body)
  const placement = await resolveActivityPlacement(req, { ...existing, ...body })
  const startTime = body.startTime !== undefined ? body.startTime : existing.startTime
  const endTime = body.endTime !== undefined ? body.endTime : existing.endTime
  if (startTime && endTime && startTime >= endTime) throw new HttpError(422, 'Jam selesai harus setelah jam mulai.', 'VALIDATION_ERROR')
  const activity = await prisma.$transaction(async (tx) => {
    const updated = await tx.activity.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description || null } : {}),
        ...(body.schedule !== undefined ? { schedule: body.schedule || null } : {}),
        ...(body.activityDate !== undefined ? { activityDate: parseDate(body.activityDate) } : {}),
        ...(body.startTime !== undefined ? { startTime: body.startTime || null } : {}),
        ...(body.endTime !== undefined ? { endTime: body.endTime || null } : {}),
        ...(body.branchId !== undefined ? { branchId: placement.branchId } : {}),
        ...(body.dormitoryId !== undefined ? { dormitoryId: placement.dormitoryId } : {}),
        ...(body.participantCategoryId !== undefined ? { participantCategoryId: body.participantCategoryId || null } : {}),
        ...(body.location !== undefined ? { location: body.location || null } : {}),
        ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
        ...(body.status ? { status: body.status } : {}),
      },
      include: { participantCategory: true },
    })
    await syncActivityStudents(tx, updated)
    return updated
  })
  const full = await prisma.activity.findUnique({ where: { id: activity.id }, include: activityInclude })
  await auditLog(prisma, req, { action: 'UPDATE', tableName: 'activities', recordId: activity.id, oldValues: existing, newValues: full })
  res.json({ item: activityDto(full) })
}))

router.delete('/activities/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.activity.findUnique({ where: { id: req.params.id } })
  if (!existing) throw new HttpError(404, 'Kegiatan tidak ditemukan.', 'ACTIVITY_NOT_FOUND')
  const activity = await prisma.activity.update({ where: { id: existing.id }, data: { status: 'NONAKTIF' } })
  await auditLog(prisma, req, { action: 'SOFT_DELETE', tableName: 'activities', recordId: activity.id, reason: 'Nonaktifkan kegiatan' })
  res.json({ item: activityDto(activity) })
}))

const categorySchema = z.object({ name: z.string().trim().min(1, 'Nama kategori wajib diisi.').max(100), gender: z.enum(['IKHWAN', 'AKHWAT']).optional().nullable(), status: z.enum(['AKTIF', 'NONAKTIF']).optional() })

router.get('/activity-categories', asyncHandler(async (_req, res) => {
  const items = await prisma.activityCategory.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { activities: true } } } })
  res.json({ items: items.map((item) => ({ id: item.id, name: item.name, genderRaw: item.genderCategory, gender: item.genderCategory ? (item.genderCategory === 'IKHWAN' ? 'Ikhwan' : 'Akhwat') : null, status: item.status, activityCount: item._count.activities })) })
}))

router.post('/activity-categories', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(categorySchema, req.body)
  const duplicate = await prisma.activityCategory.findUnique({ where: { name: body.name } })
  if (duplicate) throw new HttpError(409, 'Nama kategori sudah digunakan.', 'CATEGORY_DUPLICATE')
  const item = await prisma.activityCategory.create({ data: { name: body.name, genderCategory: body.gender || null, status: body.status || 'AKTIF' } })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'activity_categories', recordId: item.id, newValues: item })
  res.status(201).json({ item })
}))

router.patch('/activity-categories/:id', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.activityCategory.findUnique({ where: { id: req.params.id } })
  if (!existing) throw new HttpError(404, 'Kategori tidak ditemukan.', 'CATEGORY_NOT_FOUND')
  const body = parseBody(categorySchema.partial(), req.body)
  const item = await prisma.activityCategory.update({
    where: { id: existing.id },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.gender !== undefined ? { genderCategory: body.gender || null } : {}),
      ...(body.status ? { status: body.status } : {}),
    },
  })
  await auditLog(prisma, req, { action: 'UPDATE', tableName: 'activity_categories', recordId: item.id, oldValues: existing, newValues: item })
  res.json({ item })
}))

export default router
