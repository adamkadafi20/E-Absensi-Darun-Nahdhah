import './env-setup.js'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import request from 'supertest'

let app
let prisma
let superAdmin
let admin
let wali
let branches
let suffix
const createdUserIds = []
const createdStudentIds = []

const login = async (username, password) => {
  const agent = request.agent(app)
  const response = await agent.post('/api/auth/login').send({ username, password })
  assert.equal(response.status, 200, `Login ${username} gagal: ${JSON.stringify(response.body)}`)
  return agent
}

const trackStudent = (student) => {
  createdStudentIds.push(student.id)
  return student
}

const trackUser = (user) => {
  createdUserIds.push(user.id)
  return user
}

before(async () => {
  const appModule = await import('../app.js')
  app = appModule.createApp()
  prisma = (await import('../db.js')).prisma
  suffix = Date.now().toString(36)
  superAdmin = await login(process.env.SEED_SUPERADMIN_USERNAME || 'superadmin', process.env.SEED_SUPERADMIN_PASSWORD || 'SuperAdmin#2026')
  admin = await login(process.env.SEED_ADMIN_USERNAME || 'admin.cabang', process.env.SEED_ADMIN_PASSWORD || 'AdminCabang#2026')
  wali = await login(process.env.SEED_WALI_USERNAME || 'wali.santri', process.env.SEED_WALI_PASSWORD || 'WaliSantri#2026')
  branches = await prisma.branch.findMany({ where: { status: 'AKTIF' }, take: 2 })
  assert.ok(branches.length >= 2, 'Minimal dua cabang aktif diperlukan untuk uji')
})

after(async () => {
  if (createdStudentIds.length) {
    await prisma.student.deleteMany({ where: { id: { in: createdStudentIds } } })
  }
  if (createdUserIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } })
  }
  await prisma?.$disconnect()
})

test('form Tambah Pengguna hanya menerima username, password, role, dan cabang', async () => {
  const rejectedWali = await superAdmin.post('/api/users').send({
    username: `wali.manual.${suffix}`, password: 'Uji#2026', role: 'WALI_MURID',
  })
  assert.equal(rejectedWali.status, 422)
  assert.equal(rejectedWali.body.error.code, 'VALIDATION_ERROR')

  const forbiddenAdmin = await admin.post('/api/users').send({
    username: `admin.dibuat.${suffix}`, password: 'Uji#2026', role: 'ADMIN', branchId: branches[0].id,
  })
  assert.equal(forbiddenAdmin.status, 403)

  const noBranch = await superAdmin.post('/api/users').send({
    username: `admin.tanpa.cabang.${suffix}`, password: 'Uji#2026', role: 'ADMIN',
  })
  assert.equal(noBranch.status, 422)
  assert.match(noBranch.body.error.message, /cabang/i)

  // Field lama name/email diabaikan backend, bukan diwajibkan.
  const superUser = await superAdmin.post('/api/users').send({
    username: `uji.sa.${suffix}`, password: 'Uji#2026', role: 'SUPER_ADMIN',
    name: 'Nama yang tidak dipakai', email: 'tidak@digunakan.test',
  })
  assert.equal(superUser.status, 201, JSON.stringify(superUser.body))
  assert.equal(superUser.body.item.name, `uji.sa.${suffix}`)
  assert.equal(superUser.body.item.email, null)
  trackUser(superUser.body.item)

  const adminUser = await superAdmin.post('/api/users').send({
    username: `uji.admin.${suffix}`, password: 'Uji#2026', role: 'ADMIN', branchId: branches[0].id,
  })
  assert.equal(adminUser.status, 201, JSON.stringify(adminUser.body))
  assert.equal(adminUser.body.item.role, 'ADMIN')
  assert.equal(adminUser.body.item.branchId, branches[0].id)
  trackUser(adminUser.body.item)

  const moved = await superAdmin.patch(`/api/users/${adminUser.body.item.id}`).send({ branchId: branches[1].id })
  assert.equal(moved.status, 200)
  assert.equal(moved.body.item.branchId, branches[1].id)

  const selfDeactivate = await superAdmin.patch(`/api/users/${(await superAdmin.get('/api/auth/me')).body.user.id}`).send({ status: 'NONAKTIF' })
  assert.equal(selfDeactivate.status, 403)
  assert.equal(selfDeactivate.body.error.code, 'SELF_DEACTIVATE_FORBIDDEN')

  assert.equal((await wali.get('/api/users')).status, 403)
  assert.equal((await admin.get('/api/users')).status, 403)
})

test('tambah santri membuat tepat satu akun Wali Murid dalam satu transaksi', async () => {
  const created = await superAdmin.post('/api/students').send({
    fullName: `Biyu Uji ${suffix}`, gender: 'Ikhwan', branchId: branches[0].id, status: 'Aktif',
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const student = created.body.item
  const guardian = created.body.guardian
  trackStudent(student)
  trackUser(guardian)

  assert.match(student.nis, /^DN-\d{5}$/)
  assert.equal(guardian.username, student.nis)
  assert.equal(guardian.temporaryPassword, student.nis)
  assert.equal(guardian.mustChangePassword, true)
  assert.equal(created.body.message, 'Data santri berhasil ditambahkan dan akun Wali Murid berhasil dibuat.')

  const user = await prisma.user.findUnique({
    where: { id: guardian.id },
    include: { role: true, guardianStudents: true },
  })
  assert.equal(user.role.name, 'WALI_MURID')
  assert.equal(user.status, 'AKTIF')
  assert.equal(user.mustChangePassword, true)
  assert.equal(user.guardianStudents.length, 1)
  assert.equal(user.guardianStudents[0].studentId, student.id)
  assert.equal(await bcrypt.compare(student.nis, user.passwordHash), true)
  assert.equal(user.email, null)

  const links = await prisma.guardianStudent.count({ where: { studentId: student.id } })
  assert.equal(links, 1)

  // Konflik username membatalkan pembuatan santri (atomik).
  const conflictNis = `DN-${Date.now()}`
  const clash = await superAdmin.post('/api/users').send({
    username: conflictNis, password: 'Uji#2026', role: 'ADMIN', branchId: branches[0].id,
  })
  assert.equal(clash.status, 201)
  trackUser(clash.body.item)
  const failed = await superAdmin.post('/api/students').send({
    nis: conflictNis, fullName: 'Santri Konflik Uji', gender: 'Akhwat', branchId: branches[0].id,
  })
  assert.equal(failed.status, 409)
  assert.equal(failed.body.error.code, 'USERNAME_CONFLICT')
  assert.equal(await prisma.student.count({ where: { nis: conflictNis } }), 0)
})

test('login pertama Wali memaksa ganti password sebelum mengakses dashboard', async () => {
  const student = await prisma.student.findFirst({ where: { fullName: { startsWith: `Biyu Uji ${suffix}` } } })
  assert.ok(student, 'Santri uji tidak ditemukan')
  const waliAgent = request.agent(app)
  const firstLogin = await waliAgent.post('/api/auth/login').send({ username: student.nis, password: student.nis })
  assert.equal(firstLogin.status, 200, JSON.stringify(firstLogin.body))
  assert.equal(firstLogin.body.user.mustChangePassword, true)

  const blocked = await waliAgent.get('/api/students')
  assert.equal(blocked.status, 403)
  assert.equal(blocked.body.error.code, 'PASSWORD_CHANGE_REQUIRED')
  assert.equal((await waliAgent.get('/api/auth/me')).status, 200)

  const wrongOld = await waliAgent.post('/api/auth/change-password').send({
    currentPassword: 'salah', newPassword: 'PasswordBaru#2026',
  })
  assert.equal(wrongOld.status, 401)

  const changed = await waliAgent.post('/api/auth/change-password').send({
    currentPassword: student.nis, newPassword: 'PasswordBaru#2026',
  })
  assert.equal(changed.status, 200, JSON.stringify(changed.body))

  const user = await prisma.user.findUnique({ where: { username: student.nis } })
  assert.equal(user.mustChangePassword, false)
  assert.equal(await bcrypt.compare('PasswordBaru#2026', user.passwordHash), true)
  assert.equal(await bcrypt.compare(student.nis, user.passwordHash), false)

  const waliSession = await login(student.nis, 'PasswordBaru#2026')
  const me = await waliSession.get('/api/auth/me')
  assert.equal(me.body.user.mustChangePassword, false)
  const own = await waliSession.get('/api/students?all=true')
  assert.equal(own.status, 200)
  assert.equal(own.body.items.length, 1)
  assert.equal(own.body.items[0].id, student.id)
  const other = await prisma.student.findFirst({ where: { id: { not: student.id } } })
  assert.equal((await waliSession.get(`/api/students/${other.id}`)).status, 403)
})

test('reset password Wali kembali ke NIS dan username tidak dapat diubah', async () => {
  const student = await prisma.student.findFirst({ where: { fullName: { startsWith: `Biyu Uji ${suffix}` } } })
  const user = await prisma.user.findUnique({ where: { username: student.nis } })
  const reset = await superAdmin.post(`/api/users/${user.id}/reset-password`).send({})
  assert.equal(reset.status, 200)
  assert.equal(reset.body.temporaryPassword, student.nis)
  const afterReset = await prisma.user.findUnique({ where: { id: user.id } })
  assert.equal(await bcrypt.compare(student.nis, afterReset.passwordHash), true)
  assert.equal(afterReset.mustChangePassword, true)

  const badUsername = await superAdmin.patch(`/api/users/${user.id}`).send({ username: `ubah.${suffix}` })
  assert.equal(badUsername.status, 422)
  assert.equal(badUsername.body.error.code, 'GUARDIAN_USERNAME_IMMUTABLE')

  const deactivated = await superAdmin.patch(`/api/users/${user.id}`).send({ status: 'NONAKTIF' })
  assert.equal(deactivated.status, 200)
  const inactiveLogin = await request(app).post('/api/auth/login').send({ username: student.nis, password: student.nis })
  assert.equal(inactiveLogin.status, 403)
  assert.equal((await superAdmin.patch(`/api/users/${user.id}`).send({ status: 'AKTIF' })).status, 200)
})

test('provisioning massal santri lama aman, idempoten, dan melaporkan konflik', async () => {
  const preview = await superAdmin.get('/api/users/provisioning/preview')
  assert.equal(preview.status, 200)
  const p = preview.body.preview
  assert.ok(p.total >= 53)
  assert.equal(p.total, p.alreadyCount + p.toCreateCount + p.toLinkCount + p.conflictCount + p.migrationCount)

  const beforeStudents = await prisma.student.count()
  const bulk = await superAdmin.post('/api/users/provisioning/bulk').send({ migrateLegacyUsernames: false })
  assert.equal(bulk.status, 200, JSON.stringify(bulk.body))
  const result = bulk.body.result
  assert.equal(result.total, p.total)
  assert.equal(result.conflicts.length, p.conflictCount)
  assert.equal(result.created + result.linked + result.already + result.migrationPending + result.conflicts.length, result.total)
  assert.equal(await prisma.student.count(), beforeStudents, 'Jumlah santri tidak boleh berubah')

  const again = await superAdmin.post('/api/users/provisioning/bulk').send({ migrateLegacyUsernames: false })
  assert.equal(again.status, 200)
  assert.equal(again.body.result.created, 0)
  assert.equal(again.body.result.linked, 0)

  const links = await prisma.guardianStudent.findMany({ include: { user: { include: { role: true } } } })
  const studentIds = links.map((link) => link.studentId)
  assert.equal(new Set(studentIds).size, studentIds.length, 'Relasi guardian tidak boleh ganda')
  assert.ok(links.every((link) => link.user.role.name === 'WALI_MURID'))

  // Konflik NIS/username dilaporkan, akun lain tidak diubah atau dihapus.
  const conflictNis = `DN-UJI-${Date.now()}`
  const legacyStudent = trackStudent(await prisma.student.create({
    data: { nis: conflictNis, fullName: `Santri Konflik Provision ${suffix}`, gender: 'AKHWAT' },
  }))
  const clash = trackUser(await prisma.user.create({
    data: {
      name: clashName(), displayName: clashName(), username: conflictNis, email: null,
      passwordHash: await bcrypt.hash('Uji#2026', 12), roleId: (await prisma.role.findUnique({ where: { name: 'ADMIN' } })).id,
      status: 'AKTIF', mustChangePassword: false,
    },
  }))
  const hashBefore = clash.passwordHash
  const previewConflict = await superAdmin.get('/api/users/provisioning/preview')
  assert.ok(previewConflict.body.preview.conflicts.some((item) => item.nis === conflictNis))

  const withConflict = await superAdmin.post('/api/users/provisioning/bulk').send({})
  assert.equal(withConflict.status, 200)
  assert.ok(withConflict.body.result.conflicts.some((item) => item.nis === conflictNis && item.code === 'USERNAME_CONFLICT'))
  const unchanged = await prisma.user.findUnique({ where: { id: clash.id } })
  assert.equal(unchanged.passwordHash, hashBefore)
  assert.equal(unchanged.roleId, clash.roleId)
  assert.equal(await prisma.guardianStudent.count({ where: { studentId: legacyStudent.id } }), 0)

  const audit = await prisma.auditLog.count({ where: { action: { in: ['CREATE_GUARDIAN', 'UPDATE'] }, tableName: 'users' } })
  assert.ok(audit > 0, 'Perubahan akun wajib tercatat pada AuditLog')
})

function clashName() {
  return `Bentrok ${Date.now()}`
}
