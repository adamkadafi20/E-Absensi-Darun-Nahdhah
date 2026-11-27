import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { asyncHandler, auditLog, authenticate, HttpError, requireRoles } from '../lib/auth.js'
import { optionalId, parseBody } from '../lib/validate.js'
import { genderLabel } from '../lib/serialize.js'

const router = Router()
router.use(authenticate)

const branchSchema = z.object({
  name: z.string().trim().min(1, 'Nama cabang wajib diisi.').max(120),
  address: z.string().trim().max(300).optional().nullable(),
  responsiblePerson: z.string().trim().max(120).optional().nullable(),
  status: z.enum(['AKTIF', 'BELUM_DITENTUKAN', 'NONAKTIF']).optional(),
})

router.get('/branches', asyncHandler(async (req, res) => {
  const where = req.role === 'SUPER_ADMIN' ? {} : { id: req.user.branchId || '__none__' }
  const branches = await prisma.branch.findMany({
    where,
    include: { _count: { select: { students: true, dormitories: true, users: true } } },
    orderBy: { name: 'asc' },
  })
  res.json({
    items: branches.map((branch) => ({
      id: branch.id, name: branch.name, address: branch.address || '', responsiblePerson: branch.responsiblePerson || '',
      status: branch.status, statusLabel: branch.status === 'AKTIF' ? 'Aktif' : branch.status === 'BELUM_DITENTUKAN' ? 'Belum Ditentukan' : 'Nonaktif',
      studentCount: branch._count.students, dormitoryCount: branch._count.dormitories, userCount: branch._count.users,
    })),
  })
}))

router.post('/branches', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(branchSchema, req.body)
  const exists = await prisma.branch.findUnique({ where: { name: body.name } })
  if (exists) throw new HttpError(409, 'Nama cabang sudah digunakan.', 'BRANCH_DUPLICATE')
  const branch = await prisma.branch.create({ data: { name: body.name, address: body.address || null, responsiblePerson: body.responsiblePerson || null, status: body.status || 'AKTIF' } })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'branches', recordId: branch.id, newValues: branch })
  res.status(201).json({ item: branch })
}))

router.patch('/branches/:id', requireRoles('SUPER_ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(branchSchema.partial(), req.body)
  const existing = await prisma.branch.findUnique({ where: { id: req.params.id } })
  if (!existing) throw new HttpError(404, 'Cabang tidak ditemukan.', 'BRANCH_NOT_FOUND')
  if (body.name && body.name !== existing.name) {
    const duplicate = await prisma.branch.findUnique({ where: { name: body.name } })
    if (duplicate) throw new HttpError(409, 'Nama cabang sudah digunakan.', 'BRANCH_DUPLICATE')
  }
  const branch = await prisma.branch.update({
    where: { id: existing.id },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.address !== undefined ? { address: body.address || null } : {}),
      ...(body.responsiblePerson !== undefined ? { responsiblePerson: body.responsiblePerson || null } : {}),
      ...(body.status ? { status: body.status } : {}),
    },
  })
  await auditLog(prisma, req, { action: 'UPDATE', tableName: 'branches', recordId: branch.id, oldValues: existing, newValues: branch })
  res.json({ item: branch })
}))

const dormSchema = z.object({
  branchId: optionalId,
  name: z.string().trim().min(1, 'Nama asrama wajib diisi.').max(120),
  gender: z.enum(['IKHWAN', 'AKHWAT']).optional().nullable(),
  capacity: z.coerce.number().int().min(0).max(10000).optional(),
  supervisorId: optionalId,
  status: z.enum(['AKTIF', 'NONAKTIF']).optional(),
})

router.get('/dormitories', asyncHandler(async (req, res) => {
  const where = req.role === 'SUPER_ADMIN' ? {} : { branchId: req.user.branchId || '__none__' }
  const dorms = await prisma.dormitory.findMany({
    where,
    include: { branch: true, supervisor: { select: { id: true, name: true } }, _count: { select: { students: true } } },
    orderBy: [{ branch: { name: 'asc' } }, { name: 'asc' }],
  })
  res.json({
    items: dorms.map((dorm) => ({
      id: dorm.id, name: dorm.name, branchId: dorm.branchId, branch: dorm.branch?.name || 'Belum Ditentukan',
      gender: genderLabel(dorm.genderCategory), genderRaw: dorm.genderCategory, capacity: dorm.capacity,
      occupantCount: dorm._count.students, supervisorId: dorm.supervisorId, supervisor: dorm.supervisor?.name || '',
      status: dorm.status, statusLabel: dorm.status === 'AKTIF' ? 'Aktif' : 'Nonaktif',
    })),
  })
}))

const resolveDormBranch = (req, branchId) => {
  if (req.role === 'ADMIN') {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    if (branchId && branchId !== req.user.branchId) throw new HttpError(403, 'Asrama hanya boleh dibuat di cabang Anda.', 'BRANCH_FORBIDDEN')
    return req.user.branchId
  }
  return branchId || null
}

router.post('/dormitories', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const body = parseBody(dormSchema, req.body)
  const branchId = resolveDormBranch(req, body.branchId)
  if (!branchId) throw new HttpError(422, 'Cabang wajib dipilih.', 'VALIDATION_ERROR')
  const duplicate = await prisma.dormitory.findFirst({ where: { branchId, name: body.name } })
  if (duplicate) throw new HttpError(409, 'Nama asrama sudah ada di cabang ini.', 'DORM_DUPLICATE')
  const dorm = await prisma.dormitory.create({
    data: { branchId, name: body.name, genderCategory: body.gender || null, capacity: body.capacity ?? 0, supervisorId: body.supervisorId || null, status: body.status || 'AKTIF' },
  })
  await auditLog(prisma, req, { action: 'CREATE', tableName: 'dormitories', recordId: dorm.id, newValues: dorm })
  res.status(201).json({ item: dorm })
}))

router.patch('/dormitories/:id', requireRoles('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const existing = await prisma.dormitory.findUnique({ where: { id: req.params.id } })
  if (!existing) throw new HttpError(404, 'Asrama tidak ditemukan.', 'DORM_NOT_FOUND')
  if (req.role === 'ADMIN' && existing.branchId !== req.user.branchId) throw new HttpError(403, 'Asrama berada di luar cabang Anda.', 'BRANCH_FORBIDDEN')
  const body = parseBody(dormSchema.partial(), req.body)
  const dorm = await prisma.dormitory.update({
    where: { id: existing.id },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.gender !== undefined ? { genderCategory: body.gender || null } : {}),
      ...(body.capacity !== undefined ? { capacity: body.capacity } : {}),
      ...(body.supervisorId !== undefined ? { supervisorId: body.supervisorId || null } : {}),
      ...(body.status ? { status: body.status } : {}),
    },
  })
  await auditLog(prisma, req, { action: 'UPDATE', tableName: 'dormitories', recordId: dorm.id, oldValues: existing, newValues: dorm })
  res.json({ item: dorm })
}))

export default router
