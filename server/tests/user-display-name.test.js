import './env-setup.js'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'

let app
let prisma
let superAdmin
let branch
const createdUserIds = []
const createdStudentIds = []

const login = async (username, password) => {
  const agent = request.agent(app)
  const response = await agent.post('/api/auth/login').send({ username, password })
  assert.equal(response.status, 200, `Login ${username} gagal: ${JSON.stringify(response.body)}`)
  return agent
}

const trackUser = (user) => {
  createdUserIds.push(user.id)
  return user
}

before(async () => {
  app = (await import('../app.js')).createApp()
  prisma = (await import('../db.js')).prisma
  superAdmin = await login(
    process.env.SEED_SUPERADMIN_USERNAME || 'superadmin',
    process.env.SEED_SUPERADMIN_PASSWORD || 'SuperAdmin#2026',
  )
  branch = await prisma.branch.findFirst({ where: { status: 'AKTIF' } })
  assert.ok(branch, 'Minimal satu cabang aktif diperlukan untuk uji')
})

after(async () => {
  if (createdUserIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } })
  }
  if (createdStudentIds.length) {
    await prisma.student.deleteMany({ where: { id: { in: createdStudentIds } } })
  }
  await prisma?.$disconnect()
})

test('nama tampilan dan username adalah dua identitas yang terpisah', async () => {
  const suffix = Date.now().toString(36)
  const created = await superAdmin.post('/api/users').send({
    displayName: 'Ust Adam Muamar Kadafi',
    username: `ust.adam.muamar.kadafi.${suffix}`,
    password: 'Identitas#2026',
    role: 'ADMIN',
    branchId: branch.id,
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const item = created.body.item
  trackUser(item)
  assert.equal(item.displayName, 'Ust Adam Muamar Kadafi')
  assert.equal(item.name, 'Ust Adam Muamar Kadafi')
  assert.equal(item.username, `ust.adam.muamar.kadafi.${suffix}`)
  assert.equal(item.role, 'ADMIN')
  assert.equal(item.branchId, branch.id)

  const agent = await login(item.username, 'Identitas#2026')
  const me = await agent.get('/api/auth/me')
  assert.equal(me.body.user.displayName, 'Ust Adam Muamar Kadafi')
  assert.equal(me.body.user.username, item.username)

  const spacedUsername = await superAdmin.post('/api/users').send({
    displayName: 'Nama Valid', username: 'ust adam', password: 'Identitas#2026', role: 'ADMIN', branchId: branch.id,
  })
  assert.equal(spacedUsername.status, 422)
  assert.equal(spacedUsername.body.error.code, 'VALIDATION_ERROR')

  const multilineName = await superAdmin.post('/api/users').send({
    displayName: 'Ust Adam\nKadafi', username: `ust.valid.${suffix}`, password: 'Identitas#2026', role: 'ADMIN', branchId: branch.id,
  })
  assert.equal(multilineName.status, 422)
})

test('mengubah nama tampilan tidak mengubah username, password, role, atau cabang', async () => {
  const suffix = Date.now().toString(36)
  const created = await superAdmin.post('/api/users').send({
    displayName: 'Ust Adam Muamar Kadafi',
    username: `ust.identity.${suffix}`,
    password: 'Identitas#2026',
    role: 'ADMIN',
    branchId: branch.id,
  })
  assert.equal(created.status, 201)
  const user = trackUser(created.body.item)
  const before = await prisma.user.findUnique({ where: { id: user.id } })

  const updated = await superAdmin.patch(`/api/users/${user.id}`).send({
    displayName: 'Ust. Adam Muamar Kadafi, Lc.',
  })
  assert.equal(updated.status, 200, JSON.stringify(updated.body))
  assert.equal(updated.body.item.displayName, 'Ust. Adam Muamar Kadafi, Lc.')
  assert.equal(updated.body.item.username, before.username)
  assert.equal(updated.body.item.role, 'ADMIN')
  assert.equal(updated.body.item.branchId, before.branchId)

  const after = await prisma.user.findUnique({ where: { id: user.id } })
  assert.equal(after.displayName, 'Ust. Adam Muamar Kadafi, Lc.')
  assert.equal(after.name, after.displayName)
  assert.equal(after.username, before.username)
  assert.equal(after.passwordHash, before.passwordHash)
  assert.equal(after.roleId, before.roleId)
  assert.equal(after.branchId, before.branchId)
})

test('mengubah username tidak mengubah nama tampilan dan tetap memvalidasi keunikan', async () => {
  const suffix = Date.now().toString(36)
  const created = await superAdmin.post('/api/users').send({
    displayName: 'Ust Adam Muamar Kadafi',
    username: `ust.rename.${suffix}`,
    password: 'Identitas#2026',
    role: 'ADMIN',
    branchId: branch.id,
  })
  assert.equal(created.status, 201)
  const user = trackUser(created.body.item)
  const before = await prisma.user.findUnique({ where: { id: user.id } })

  const renamed = await superAdmin.patch(`/api/users/${user.id}`).send({ username: `ust.baru.${suffix}` })
  assert.equal(renamed.status, 200, JSON.stringify(renamed.body))
  assert.equal(renamed.body.item.username, `ust.baru.${suffix}`)
  assert.equal(renamed.body.item.displayName, 'Ust Adam Muamar Kadafi')

  const after = await prisma.user.findUnique({ where: { id: user.id } })
  assert.equal(after.username, `ust.baru.${suffix}`)
  assert.equal(after.displayName, before.displayName)
  assert.equal(after.name, before.name)
  assert.equal(after.passwordHash, before.passwordHash)
  assert.equal(after.roleId, before.roleId)
  assert.equal(after.branchId, before.branchId)

  const invalid = await superAdmin.patch(`/api/users/${user.id}`).send({ username: 'ust baru' })
  assert.equal(invalid.status, 422)
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR')

  const clash = await superAdmin.post('/api/users').send({
    displayName: 'Pengguna Bentrok', username: `ust.bentrok.${suffix}`,
    password: 'Identitas#2026', role: 'ADMIN', branchId: branch.id,
  })
  assert.equal(clash.status, 201)
  trackUser(clash.body.item)
  const duplicate = await superAdmin.patch(`/api/users/${user.id}`).send({ username: `ust.bentrok.${suffix}` })
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.body.error.code, 'USER_DUPLICATE')
})

test('audit log dan laporan memakai nama tampilan pengguna', async () => {
  const suffix = Date.now().toString(36)
  const displayName = `Ust Audit ${suffix}`
  const created = await superAdmin.post('/api/users').send({
    displayName,
    username: `ust.audit.${suffix}`,
    password: 'Identitas#2026',
    role: 'ADMIN',
    branchId: branch.id,
  })
  assert.equal(created.status, 201)
  const user = trackUser(created.body.item)

  const logs = await superAdmin.get(`/api/audit-logs?userId=${user.id}&all=1`)
  assert.equal(logs.status, 200)
  assert.ok(logs.body.items.length > 0, 'Audit log pengguna harus tercatat')
  assert.ok(logs.body.items.every((item) => item.userName === displayName))
  assert.ok(logs.body.items.every((item) => item.username === user.username))

  const me = await superAdmin.get('/api/auth/me')
  const meta = await superAdmin.get('/api/meta')
  const students = await superAdmin.get('/api/students?all=1')
  const violation = meta.body.violations[0]
  const target = students.body.items.find((student) => student.nis !== 'DN-24001')
  assert.ok(violation?.levels?.length && target, 'Data uji laporan tidak tersedia')

  const report = await superAdmin.post('/api/reports').send({
    studentId: target.id,
    reportType: 'PELANGGARAN',
    violationId: violation.id,
    violationLevelId: violation.levels[0].id,
    description: `Uji nama tampilan pelapor ${suffix}`,
    incidentDate: new Date().toISOString().slice(0, 10),
    status: 'SUBMITTED',
  })
  assert.equal(report.status, 201, JSON.stringify(report.body))
  assert.equal(report.body.item.reporterName, me.body.user.displayName)
})

test('akun Wali otomatis tetap memakai NIS dan relasi santri tidak berubah', async () => {
  const suffix = Date.now().toString(36)
  const fullName = `Santri Identitas ${suffix}`
  const created = await superAdmin.post('/api/students').send({
    fullName, gender: 'Ikhwan', branchId: branch.id, status: 'Aktif',
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const student = created.body.item
  createdStudentIds.push(student.id)
  trackUser(created.body.guardian)

  assert.equal(created.body.guardian.username, student.nis)
  assert.equal(created.body.guardian.displayName, fullName)
  assert.equal(created.body.guardian.temporaryPassword, student.nis)

  const before = await prisma.user.findUnique({
    where: { id: created.body.guardian.id }, include: { guardianStudents: true },
  })
  const updated = await superAdmin.patch(`/api/users/${before.id}`).send({
    displayName: `Wali ${fullName}`,
  })
  assert.equal(updated.status, 200, JSON.stringify(updated.body))
  assert.equal(updated.body.item.username, student.nis)

  const after = await prisma.user.findUnique({
    where: { id: before.id }, include: { guardianStudents: true },
  })
  assert.equal(after.displayName, `Wali ${fullName}`)
  assert.equal(after.username, student.nis)
  assert.equal(after.passwordHash, before.passwordHash)
  assert.equal(after.roleId, before.roleId)
  assert.equal(after.guardianStudents.length, 1)
  assert.equal(after.guardianStudents[0].studentId, before.guardianStudents[0].studentId)
  assert.equal((await prisma.student.findUnique({ where: { id: student.id } })).nis, student.nis)

  const changedUsername = await superAdmin.patch(`/api/users/${before.id}`).send({ username: `wali.${suffix}` })
  assert.equal(changedUsername.status, 422)
  assert.equal(changedUsername.body.error.code, 'GUARDIAN_USERNAME_IMMUTABLE')
})
