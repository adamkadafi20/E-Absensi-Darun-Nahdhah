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
let saUser
let adminUser
let waliUser
let students

const login = async (username, password) => {
  const agent = request.agent(app)
  const response = await agent.post('/api/auth/login').send({ username, password })
  assert.equal(response.status, 200, `Login ${username} gagal: ${JSON.stringify(response.body)}`)
  return agent
}

// Jadwal pengabsen dipastikan ada sebelum aksi Admin; dibatalkan lunak setelah uji.
const ensureAssignment = async ({ userId, date, branchId, gender = 'IKHWAN' }) => {
  const query = `/api/prayer-assignments?date=${date}&userId=${userId}&branchId=${branchId}&gender=${gender}&status=AKTIF&all=true`
  const existing = await superAdmin.get(query)
  assert.equal(existing.status, 200, JSON.stringify(existing.body))
  if (existing.body.items.length) return existing.body.items[0]
  const created = await superAdmin.post('/api/prayer-assignments').send({ userId, date, branchId, gender })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  return created.body.item
}

before(async () => {
  const appModule = await import('../app.js')
  app = appModule.createApp()
  const dbModule = await import('../db.js')
  prisma = dbModule.prisma

  superAdmin = await login(process.env.SEED_SUPERADMIN_USERNAME || 'superadmin', process.env.SEED_SUPERADMIN_PASSWORD || 'SuperAdmin#2026')
  admin = await login(process.env.SEED_ADMIN_USERNAME || 'admin.cabang', process.env.SEED_ADMIN_PASSWORD || 'AdminCabang#2026')
  wali = await login(process.env.SEED_WALI_USERNAME || 'wali.santri', process.env.SEED_WALI_PASSWORD || 'WaliSantri#2026')

  saUser = (await superAdmin.get('/api/auth/me')).body.user
  adminUser = (await admin.get('/api/auth/me')).body.user
  waliUser = (await wali.get('/api/auth/me')).body.user

  const list = await superAdmin.get('/api/students?all=true')
  students = list.body.items
})

after(async () => {
  await prisma?.$disconnect()
})

test('seed menghasilkan 53 santri, 22/26/5 per kobong, 12 kegiatan, 37 pelanggaran, 111 level, 5 prestasi, 10 reward', async () => {
  const [studentCount, dormA, dormB, dormC, activityCount, violationCount, levelCount, achievementCount, rewardCount, roleCount] = await Promise.all([
    prisma.student.count(),
    prisma.student.count({ where: { dormitory: { name: 'Kobong A' } } }),
    prisma.student.count({ where: { dormitory: { name: 'Kobong B' } } }),
    prisma.student.count({ where: { dormitory: { name: 'Kobong C' } } }),
    prisma.activity.count(),
    prisma.violation.count(),
    prisma.violationLevel.count(),
    prisma.achievement.count(),
    prisma.reward.count(),
    prisma.role.count(),
  ])
  assert.equal(studentCount, 53)
  assert.equal(dormA, 22)
  assert.equal(dormB, 26)
  assert.equal(dormC, 5)
  assert.equal(activityCount, 12)
  assert.equal(violationCount, 37)
  assert.equal(levelCount, 111)
  assert.equal(achievementCount, 5)
  assert.equal(rewardCount, 10)
  assert.equal(roleCount, 3)
  assert.equal(students.length, 53)
})

test('hanya tiga role kanonik dan tidak ada akun SANTRI aktif', async () => {
  const roles = await prisma.role.findMany()
  assert.deepEqual(roles.map((role) => role.name).sort(), ['ADMIN', 'SUPER_ADMIN', 'WALI_MURID'])

  const activeRoles = await prisma.user.groupBy({
    by: ['roleId'],
    where: { status: 'AKTIF' },
  })
  const activeRoleNames = await Promise.all(activeRoles.map(async (row) => {
    const role = await prisma.role.findUnique({ where: { id: row.roleId } })
    return role.name
  }))
  assert.deepEqual(activeRoleNames.sort(), ['ADMIN', 'SUPER_ADMIN', 'WALI_MURID'])

  const inactiveSantri = await prisma.user.findFirst({
    where: { username: process.env.SEED_SANTRI_USERNAME || 'dn-24001' },
    include: { role: true },
  })
  assert.ok(inactiveSantri, 'Akun login sanitri lama tidak boleh dihapus')
  assert.equal(inactiveSantri.status, 'NONAKTIF')
  assert.equal(inactiveSantri.role.name, 'WALI_MURID')
  assert.equal(inactiveSantri.portalStudentId, null)
})

test('health check dapat diakses tanpa sesi', async () => {
  const health = await request(app).get('/api/health')
  assert.equal(health.status, 200)
  assert.equal(health.body.ok, true)
})

test('import Excel transaksional: NIS duplikat membatalkan seluruh baris', async () => {
  const before = await prisma.student.count()
  const uniqueName = `Santri Uji Impor Gagal ${Date.now()}`
  const imported = await superAdmin.post('/api/students/import').send({
    rows: [
      { fullName: uniqueName, nis: `DN-IMP-${Date.now()}`, gender: 'Ikhwan' },
      { fullName: 'Santri Duplikat Uji', nis: students[0].nis, gender: 'Akhwat' },
    ],
  })
  assert.equal(imported.status, 422, JSON.stringify(imported.body))
  assert.equal(imported.body.error?.code, 'IMPORT_DUPLICATE_NIS')

  const after = await prisma.student.count()
  assert.equal(after, before, 'Impor yang gagal tidak boleh menyisakan santri baru')
  const leftovers = await prisma.student.count({ where: { fullName: { in: [uniqueName, 'Santri Duplikat Uji'] } } })
  assert.equal(leftovers, 0)
})

test('NIS bersifat tetap saat data santri diedit', async () => {
  const target = students[3]
  const changed = await superAdmin.patch(`/api/students/${target.id}`).send({
    nis: 'DN-EDIT-TIDAK-VALID', fullName: target.name,
  })
  assert.equal(changed.status, 422, JSON.stringify(changed.body))
  assert.equal(changed.body.error?.code, 'NIS_IMMUTABLE')
  const after = await prisma.student.findUnique({ where: { id: target.id } })
  assert.equal(after.nis, target.nis)
})

test('login tiga role, me, password salah, akun nonaktif, logout, dan cookie persisten', async () => {
  assert.equal(saUser.role, 'SUPER_ADMIN')
  assert.equal(adminUser.role, 'ADMIN')
  assert.equal(waliUser.role, 'WALI_MURID')
  assert.ok(waliUser.student?.id, 'Akun wali murid harus terhubung ke satu santri')
  assert.equal(waliUser.permissions.includes('reports:create'), false)
  assert.equal(adminUser.permissions.includes('reports:review'), false)
  assert.equal(adminUser.permissions.includes('audit:read'), false)

  const anonymous = await request(app).get('/api/students')
  assert.equal(anonymous.status, 401)

  const wrongPassword = await request(app).post('/api/auth/login').send({ username: 'superadmin', password: 'salah' })
  assert.equal(wrongPassword.status, 401)
  assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS')

  const inactive = await prisma.user.findFirst({ where: { username: process.env.SEED_SANTRI_USERNAME || 'dn-24001' } })
  const inactiveLogin = await request(app).post('/api/auth/login').send({ username: inactive.username, password: 'Santri#2026' })
  assert.equal(inactiveLogin.status, 403)
  assert.equal(inactiveLogin.body.error.code, 'ACCOUNT_INACTIVE')

  const persistent = request.agent(app)
  const firstLogin = await persistent.post('/api/auth/login').send({
    username: process.env.SEED_SUPERADMIN_USERNAME || 'superadmin',
    password: process.env.SEED_SUPERADMIN_PASSWORD || 'SuperAdmin#2026',
  })
  assert.equal(firstLogin.status, 200)
  assert.equal((await persistent.get('/api/auth/me')).status, 200)
  assert.equal((await persistent.post('/api/auth/logout')).status, 200)
  assert.equal((await persistent.get('/api/auth/me')).status, 401)
})

test('isolasi data wali dan cabang', async () => {
  const waliList = await wali.get('/api/students?all=true')
  assert.equal(waliList.status, 200)
  assert.equal(waliList.body.items.length, 1)
  assert.equal(waliList.body.items[0].id, waliUser.student.id)

  const otherStudent = students.find((student) => student.id !== waliUser.student.id)
  assert.equal((await wali.get(`/api/students/${otherStudent.id}`)).status, 403)
  assert.equal((await wali.get('/api/users')).status, 403)

  const newBranch = await superAdmin.post('/api/branches').send({ name: `Cabang Uji Isolasi ${Date.now()}` })
  assert.equal(newBranch.status, 201)
  const denied = await admin.post('/api/students').send({ fullName: 'Santri Uji Cabang', branchId: newBranch.body.item.id })
  assert.equal(denied.status, 403)

  const waliReports = await wali.get('/api/reports')
  assert.equal(waliReports.status, 200)
  assert.ok(waliReports.body.items.every((report) => report.status === 'APPROVED'))

  const waliDash = await wali.get('/api/dashboard')
  assert.equal(waliDash.status, 200)
  assert.equal(waliDash.body.student.id, waliUser.student.id)
})

test('filter query tidak dapat membuka data santri/cabang lain', async () => {
  const otherStudent = students.find((student) => student.id !== waliUser.student.id)
  const otherBranch = await prisma.branch.findFirst({ where: { id: { not: adminUser.branchId } } })
  assert.ok(otherBranch, 'Dibutuhkan cabang kedua untuk uji isolasi')

  const waliReports = await wali.get(`/api/reports?studentId=${otherStudent.id}`)
  assert.equal(waliReports.status, 403)
  const waliPoints = await wali.get(`/api/points/transactions?studentId=${otherStudent.id}`)
  assert.equal(waliPoints.status, 403)
  const waliAttendance = await wali.get(`/api/attendance?branchId=${otherBranch.id}`)
  assert.equal(waliAttendance.status, 403)
  const waliTahfidz = await wali.get(`/api/tahfidz/records?studentId=${otherStudent.id}`)
  assert.equal(waliTahfidz.status, 403)

  const adminAttendance = await admin.get(`/api/attendance?branchId=${otherBranch.id}`)
  assert.equal(adminAttendance.status, 403)
})

test('proteksi endpoint Super Admin dan Admin', async () => {
  assert.equal((await admin.get('/api/users')).status, 403)
  assert.equal((await admin.get('/api/audit-logs')).status, 403)
  assert.equal((await admin.put('/api/settings').send({ items: [{ key: 'app.name', value: 'x' }] })).status, 403)
  assert.equal((await wali.get('/api/settings')).status, 403)
  assert.equal((await wali.post('/api/reports').send({ studentId: waliUser.student.id })).status, 403)
  assert.equal((await wali.post('/api/redemptions').send({ studentId: waliUser.student.id, rewardId: 'x' })).status, 403)
})

test('alur laporan: submit, self-review ditolak, approve sekali, poin hanya sekali', async () => {
  const meta = await admin.get('/api/meta')
  assert.equal(meta.status, 200)
  const violation = meta.body.violations[0]
  const level = violation.levels[0]

  const target = students.find((student) => student.id !== waliUser.student.id)
  const before = await prisma.student.findUnique({ where: { id: target.id } })

  const created = await admin.post('/api/reports').send({
    studentId: target.id,
    reportType: 'PELANGGARAN',
    violationId: violation.id,
    violationLevelId: level.id,
    description: 'Uji integrasi alur pelanggaran oleh admin.',
    incidentDate: new Date().toISOString().slice(0, 10),
    status: 'SUBMITTED',
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  assert.equal(created.body.item.status, 'SUBMITTED')

  const selfReview = await admin.post(`/api/reports/${created.body.item.id}/review`).send({ decision: 'APPROVE' })
  assert.equal(selfReview.status, 403)

  const approved = await superAdmin.post(`/api/reports/${created.body.item.id}/review`).send({ decision: 'APPROVE', notes: 'Disetujui pengujian' })
  assert.equal(approved.status, 200, JSON.stringify(approved.body))
  assert.equal(approved.body.item.status, 'APPROVED')

  const afterApprove = await prisma.student.findUnique({ where: { id: target.id } })
  assert.equal(afterApprove.currentPoints, before.currentPoints - level.studentPointDeduction)

  const transactions = await prisma.pointTransaction.findMany({ where: { reportId: created.body.item.id, transactionType: 'PELANGGARAN' } })
  assert.equal(transactions.length, 1)

  const secondApprove = await superAdmin.post(`/api/reports/${created.body.item.id}/review`).send({ decision: 'APPROVE' })
  assert.equal(secondApprove.status, 409)

  const pointsAfterSecond = await prisma.student.findUnique({ where: { id: target.id } })
  assert.equal(pointsAfterSecond.currentPoints, afterApprove.currentPoints)

  const waliCannotRead = await wali.get(`/api/reports/${created.body.item.id}`)
  assert.equal(waliCannotRead.status, 403)
})

test('bonus pelapor hanya dibuat setelah persetujuan dan tidak ganda', async () => {
  const meta = await admin.get('/api/meta')
  const violation = meta.body.violations.find((item) => item.levels[0].reporterPointReward > 0)
  const level = violation.levels[0]
  const target = students[0]
  const reporter = students.find((student) => student.id !== target.id)

  const created = await admin.post('/api/reports').send({
    studentId: target.id,
    reporterStudentId: reporter.id,
    reportType: 'PELANGGARAN',
    violationId: violation.id,
    violationLevelId: level.id,
    description: 'Uji bonus pelapor setelah verifikasi.',
    status: 'SUBMITTED',
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))

  const beforeBonus = await prisma.pointTransaction.count({ where: { reportId: created.body.item.id, transactionType: 'BONUS_PELAPOR' } })
  assert.equal(beforeBonus, 0)

  const approved = await superAdmin.post(`/api/reports/${created.body.item.id}/review`).send({ decision: 'APPROVE' })
  assert.equal(approved.status, 200)

  const afterBonus = await prisma.pointTransaction.findMany({ where: { reportId: created.body.item.id, transactionType: 'BONUS_PELAPOR' } })
  assert.equal(afterBonus.length, 1)
  assert.equal(afterBonus[0].studentId, reporter.id)
  assert.equal(afterBonus[0].points, level.reporterPointReward)
})

test('absensi upsert tidak menggandakan baris', async () => {
  const date = new Date().toISOString().slice(0, 10)
  const target = students[1]
  const originalGender = target.genderRaw
  const assignment = await ensureAssignment({ userId: adminUser.id, date, branchId: target.branchId || adminUser.branchId })
  // Pencatatan sholat baru hanya menerima santri yang kategorinya sudah diisi di Data Santri.
  await superAdmin.patch(`/api/students/${target.id}`).send({ gender: 'Ikhwan' })
  try {
    const first = await admin.post('/api/attendance/bulk').send({
      context: { type: 'SHOLAT', date, prayerName: 'Subuh', branchId: assignment.branchId, gender: 'IKHWAN', assignmentId: assignment.id },
      records: [{ studentId: target.id, type: 'SHOLAT', date, prayerName: 'Subuh', status: 'HADIR' }],
    })
    assert.equal(first.status, 200, JSON.stringify(first.body))

    const second = await admin.post('/api/attendance/bulk').send({
      context: { type: 'SHOLAT', date, prayerName: 'Subuh', branchId: assignment.branchId, gender: 'IKHWAN', assignmentId: assignment.id },
      records: [{ studentId: target.id, type: 'SHOLAT', date, prayerName: 'Subuh', status: 'TERLAMBAT' }],
    })
    assert.equal(second.status, 200)

    const count = await prisma.attendance.count({ where: { studentId: target.id, attendanceDate: new Date(`${date}T00:00:00.000Z`), prayerName: 'Subuh' } })
    assert.equal(count, 1)
    const row = await prisma.attendance.findFirst({ where: { studentId: target.id, prayerName: 'Subuh' } })
    assert.equal(row.status, 'TERLAMBAT')
  } finally {
    await superAdmin.patch(`/api/students/${target.id}`).send({ gender: originalGender })
    await prisma.attendance.deleteMany({
      where: { studentId: target.id, attendanceType: 'SHOLAT', attendanceDate: new Date(`${date}T00:00:00.000Z`), prayerName: 'Subuh' },
    })
    // Hapus artefak uji secara fisik dari database uji; jadwal produksi tetap memakai pembatalan lunak.
    await prisma.prayerAttendanceAssignment.deleteMany({ where: { id: assignment.id } })
  }
})

test('tahfidz: jadwal, setoran, dan konflik jadwal', async () => {
  // Tanggal unik per run agar pengujian tetap idempotent tanpa menghapus data lama.
  const dayOffset = 100 + await prisma.tahfidzSchedule.count()
  const date = new Date(Date.now() + dayOffset * 86400000).toISOString().slice(0, 10)
  const target = students[2]
  const schedule = await admin.post('/api/tahfidz/schedules').send({
    teacherId: adminUser.id,
    date,
    startTime: '08:00',
    endTime: '09:00',
    studentIds: [target.id],
  })
  assert.equal(schedule.status, 201, JSON.stringify(schedule.body))
  assert.deepEqual(schedule.body.item.studentIds, [target.id])

  const conflict = await admin.post('/api/tahfidz/schedules').send({
    teacherId: adminUser.id, date, startTime: '08:30', endTime: '09:30', studentIds: [target.id],
  })
  assert.equal(conflict.status, 409)

  const record = await admin.post('/api/tahfidz/records').send({
    studentId: target.id,
    scheduleId: schedule.body.item.id,
    category: 'Ziyadah',
    pages: 2,
    juz: 5,
    surah: 5,
    pageNumber: 102,
    method: 'Binnadzar',
    assessment: 'Lancar',
    notes: 'Uji setoran',
    date,
  })
  assert.equal(record.status, 201, JSON.stringify(record.body))
  assert.equal(record.body.item.pages, 2)

  const records = await admin.get(`/api/tahfidz/records?studentId=${target.id}`)
  assert.equal(records.status, 200)
  assert.ok(records.body.items.some((item) => item.id === record.body.item.id))
})

test('reward: aturan poin minimum dan persetujuan memotong poin sekali', async () => {
  const rewards = await superAdmin.get('/api/rewards')
  const reward = rewards.body.items[0]
  const target = students.find((student) => student.id === waliUser.student.id)
  const before = await prisma.student.findUnique({ where: { id: target.id } })

  const waliDenied = await wali.post('/api/redemptions').send({ studentId: target.id, rewardId: reward.id })
  assert.equal(waliDenied.status, 403)

  if (before.currentPoints <= 600) return

  const created = await superAdmin.post('/api/redemptions').send({ studentId: target.id, rewardId: reward.id })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const approved = await superAdmin.post(`/api/redemptions/${created.body.item.id}/review`).send({ decision: 'APPROVE' })
  assert.equal(approved.status, 200, JSON.stringify(approved.body))
  const again = await superAdmin.post(`/api/redemptions/${created.body.item.id}/review`).send({ decision: 'APPROVE' })
  assert.equal(again.status, 409)
  const after = await prisma.student.findUnique({ where: { id: target.id } })
  assert.equal(after.currentPoints, before.currentPoints - reward.pointCost)
})

test('audit log, notifikasi, pengaturan, dan PDF', async () => {
  const audit = await superAdmin.get('/api/audit-logs?pageSize=50')
  assert.equal(audit.status, 200)
  assert.ok(audit.body.total > 0)
  assert.ok(audit.body.items.some((item) => item.tableName === 'reports' && item.action === 'REVIEW_APPROVE'))

  const notifications = await admin.get('/api/notifications')
  assert.equal(notifications.status, 200)
  assert.ok(notifications.body.items.length > 0)

  const settings = await superAdmin.get('/api/settings')
  assert.equal(settings.status, 200)
  assert.ok(settings.body.items.some((item) => item.key === 'point.threshold.sp1'))

  const updated = await superAdmin.put('/api/settings').send({ items: [{ key: 'point.threshold.sp1', value: '310' }] })
  assert.equal(updated.status, 200)
  assert.equal(updated.body.settings['point.threshold.sp1'], 310)

  const pdf = await superAdmin.get('/api/reports/export.pdf')
  assert.equal(pdf.status, 200)
  assert.match(pdf.headers['content-type'], /application\/pdf/)
  assert.ok(pdf.body.length > 500)

  const adminAudit = await admin.get('/api/audit-logs')
  assert.equal(adminAudit.status, 403)
})

test('dashboard menghitung data nyata per role', async () => {
  const saDash = await superAdmin.get('/api/dashboard')
  assert.equal(saDash.status, 200)
  assert.equal(saDash.body.stats.students, 53)

  const adminDash = await admin.get('/api/dashboard')
  assert.equal(adminDash.status, 200)
  assert.equal(adminDash.body.stats.students, 53)

  const waliDash = await wali.get('/api/dashboard')
  assert.equal(waliDash.status, 200)
  assert.equal(waliDash.body.student.id, waliUser.student.id)
  assert.ok(waliDash.body.student.currentPoints >= 0)
})

test('E-Learning: kelas, pendaftaran, materi, tugas, penilaian, kuis, pengumuman, dan progres tanpa login Santri', async () => {
  const studentId = waliUser.student.id
  const created = await superAdmin.post('/api/learning/courses').send({
    title: 'Kelas Uji Integrasi E-Learning',
    category: 'AL_QURAN',
    description: 'Kelas untuk pengujian alur pembelajaran.',
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const courseId = created.body.item.id

  const beforeEnroll = await wali.get('/api/learning/courses')
  assert.equal(beforeEnroll.status, 200)
  assert.ok(!beforeEnroll.body.items.some((course) => course.id === courseId))

  const enroll = await superAdmin.post(`/api/learning/courses/${courseId}/enrollments`)
    .send({ studentIds: [studentId] })
  assert.equal(enroll.status, 201, JSON.stringify(enroll.body))

  const afterEnroll = await wali.get('/api/learning/courses')
  assert.ok(afterEnroll.body.items.some((course) => course.id === courseId))
  const adminCannotSeeGlobalClass = await admin.get(`/api/learning/courses/${courseId}`)
  assert.equal(adminCannotSeeGlobalClass.status, 404)

  const material = await superAdmin.post(`/api/learning/courses/${courseId}/materials`)
    .field('title', 'Materi Uji Integrasi')
    .field('type', 'PDF')
    .attach('file', Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF'), { filename: 'materi-uji.pdf', contentType: 'application/pdf' })
  assert.equal(material.status, 201, JSON.stringify(material.body))
  const fileResponse = await wali.get(`/api/learning/materials/${material.body.item.id}/file`)
  assert.equal(fileResponse.status, 200)
  assert.match(fileResponse.headers['content-type'], /pdf/)

  const assignment = await superAdmin.post(`/api/learning/courses/${courseId}/assignments`).send({
    title: 'Tugas Uji Integrasi', instructions: 'Tulis jawaban singkat sesuai materi.', maxScore: 100,
  })
  assert.equal(assignment.status, 201, JSON.stringify(assignment.body))
  const assignmentId = assignment.body.item.id

  const waliCannotSubmit = await wali.post(`/api/learning/assignments/${assignmentId}/submissions`)
    .field('studentId', studentId)
    .field('note', 'Jawaban wali')
  assert.equal(waliCannotSubmit.status, 403)

  const submission = await superAdmin.post(`/api/learning/assignments/${assignmentId}/submissions`)
    .field('studentId', studentId)
    .field('note', 'Jawaban santri uji integrasi')
    .attach('file', Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF'), { filename: 'jawaban-uji.pdf', contentType: 'application/pdf' })
  assert.equal(submission.status, 201, JSON.stringify(submission.body))
  assert.equal(submission.body.item.studentId, studentId)
  const duplicate = await superAdmin.post(`/api/learning/assignments/${assignmentId}/submissions`)
    .field('studentId', studentId)
    .field('note', 'Jawaban kedua')
  assert.equal(duplicate.status, 409)

  const submissions = await superAdmin.get(`/api/learning/assignments/${assignmentId}/submissions`)
  assert.equal(submissions.body.items.length, 1)
  const graded = await superAdmin.post(`/api/learning/submissions/${submissions.body.items[0].id}/grade`)
    .send({ score: 90, feedback: 'Jawaban baik.' })
  assert.equal(graded.status, 200, JSON.stringify(graded.body))
  assert.equal(graded.body.item.status, 'GRADED')

  const quiz = await superAdmin.post(`/api/learning/courses/${courseId}/quizzes`).send({
    title: 'Kuis Uji Integrasi', passingScore: 10,
    questions: [{
      prompt: 'Apakah jawaban ini benar?', type: 'PILIHAN_GANDA', points: 10,
      options: [{ label: 'Benar', isCorrect: true }, { label: 'Salah', isCorrect: false }],
    }],
  })
  assert.equal(quiz.status, 201, JSON.stringify(quiz.body))
  const quizId = quiz.body.item.id
  const correctOption = quiz.body.item.questions[0].options.find((option) => option.isCorrect)
  assert.ok(correctOption, 'Kunci jawaban harus tersedia untuk pengelola')

  const waliQuiz = await wali.get(`/api/learning/quizzes/${quizId}`)
  assert.equal(waliQuiz.status, 200)
  assert.ok(!JSON.stringify(waliQuiz.body).includes('isCorrect'), 'Kunci jawaban tidak boleh dikirim ke wali murid')

  const waliCannotAttempt = await wali.post(`/api/learning/quizzes/${quizId}/attempts`).send({
    studentId, answers: [],
  })
  assert.equal(waliCannotAttempt.status, 403)

  const attempt = await superAdmin.post(`/api/learning/quizzes/${quizId}/attempts`).send({
    studentId,
    answers: [{ questionId: quiz.body.item.questions[0].id, optionId: correctOption.id }],
  })
  assert.equal(attempt.status, 201, JSON.stringify(attempt.body))
  assert.equal(attempt.body.item.score, 10)
  assert.equal(attempt.body.item.passed, true)

  const attempts = await wali.get(`/api/learning/quizzes/${quizId}/attempts`)
  assert.equal(attempts.status, 200)
  assert.ok(attempts.body.items.length >= 1)
  assert.equal(attempts.body.items[0].student.id, studentId)
  assert.equal(attempts.body.items[0].score, 10)

  const announcement = await superAdmin.post('/api/learning/announcements').send({
    title: 'Pengumuman Uji Integrasi', content: 'Pengumuman untuk seluruh santri.',
  })
  assert.equal(announcement.status, 201, JSON.stringify(announcement.body))
  const announcements = await wali.get('/api/learning/announcements')
  assert.ok(announcements.body.items.some((item) => item.id === announcement.body.item.id))

  const progress = await wali.get('/api/learning/progress')
  const courseProgress = progress.body.items.find((item) => item.course.id === courseId)
  assert.ok(courseProgress, 'Progres kelas wajib tersedia untuk wali murid')
  assert.ok(courseProgress.progress.percent > 0)
})

test('lupa kata sandi menghasilkan token sekali pakai pada mode development', async () => {
  const username = process.env.SEED_WALI_USERNAME || 'wali.santri'
  const originalPassword = process.env.SEED_WALI_PASSWORD || 'WaliSantri#2026'
  const requestReset = await request(app).post('/api/auth/forgot-password').send({ identifier: username })
  assert.equal(requestReset.status, 200)
  assert.ok(requestReset.body.devToken, 'Mode test wajib mengembalikan token development')
  const unknown = await request(app).post('/api/auth/forgot-password').send({ identifier: 'akun-tidak-ada' })
  assert.equal(unknown.status, 200)
  assert.equal(unknown.body.devToken, undefined)

  const changedPassword = 'WaliSementara#2026'
  const reset = await request(app).post('/api/auth/reset-password').send({
    token: requestReset.body.devToken, password: changedPassword,
  })
  assert.equal(reset.status, 200, JSON.stringify(reset.body))
  const reused = await request(app).post('/api/auth/reset-password').send({
    token: requestReset.body.devToken, password: changedPassword,
  })
  assert.equal(reused.status, 400)
  const loggedIn = await login(username, changedPassword)
  assert.equal((await loggedIn.get('/api/auth/me')).body.user.role, 'WALI_MURID')

  // Kembalikan kata sandi seed agar smoke frontend berikutnya memakai kredensial standar.
  const account = await prisma.user.findUnique({ where: { username } })
  await prisma.user.update({
    where: { id: account.id },
    data: { passwordHash: await bcrypt.hash(originalPassword, 12) },
  })
  const restored = await login(username, originalPassword)
  assert.equal((await restored.get('/api/auth/me')).status, 200)
})

test('kalender memakai kegiatan terjadwal nyata dan membatasi data per role', async () => {
  const meta = (await superAdmin.get('/api/meta')).body
  const ikhwanCategory = meta.activityCategories.find((item) => item.gender === 'IKHWAN')
  const otherBranch = await prisma.branch.findFirst({ where: { id: { not: adminUser.branchId } } })
  assert.ok(otherBranch, 'Dibutuhkan cabang kedua untuk uji kalender')
  const date = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10)
  const month = date.slice(0, 7)
  const [year, monthNumber] = month.split('-').map(Number)
  const lastDay = String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, '0')
  const monthQuery = `startDate=${month}-01&endDate=${month}-${lastDay}`
  const suffix = Date.now()

  const own = await superAdmin.post('/api/activities').send({
    name: `Kalender Uji Cabang ${suffix}`,
    activityDate: date, startTime: '07:30', endTime: '08:15',
    branchId: adminUser.branchId, participantCategoryId: ikhwanCategory?.id,
    location: 'Masjid cabang', status: 'AKTIF',
  })
  assert.equal(own.status, 201, JSON.stringify(own.body))
  const other = await superAdmin.post('/api/activities').send({
    name: `Kalender Uji Cabang Lain ${suffix}`,
    activityDate: date, startTime: '09:00', endTime: '09:45',
    branchId: otherBranch.id, status: 'AKTIF',
  })
  assert.equal(other.status, 201, JSON.stringify(other.body))
  const unscheduled = await superAdmin.post('/api/activities').send({
    name: `Kalender Uji Tanpa Tanggal ${suffix}`, status: 'AKTIF',
  })
  assert.equal(unscheduled.status, 201, JSON.stringify(unscheduled.body))

  // Tanpa parameter tetap 200 (bulan berjalan), bukan 404/422.
  const defaultCalendar = await superAdmin.get('/api/calendar/activities')
  assert.equal(defaultCalendar.status, 200, JSON.stringify(defaultCalendar.body))
  assert.match(defaultCalendar.body.startDate, /^\d{4}-\d{2}-\d{2}$/)
  assert.match(defaultCalendar.body.endDate, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(Array.isArray(defaultCalendar.body.items))

  const saCalendar = await superAdmin.get(`/api/calendar/activities?${monthQuery}`)
  assert.equal(saCalendar.status, 200, JSON.stringify(saCalendar.body))
  assert.equal(saCalendar.body.startDate, `${month}-01`)
  assert.equal(saCalendar.body.endDate, `${month}-${lastDay}`)
  assert.ok(saCalendar.body.items.some((item) => item.id === own.body.item.id))
  assert.ok(saCalendar.body.items.some((item) => item.id === other.body.item.id))
  assert.ok(!saCalendar.body.items.some((item) => item.id === unscheduled.body.item.id), 'Kegiatan tanpa tanggal tidak boleh menjadi titik kalender')
  const detail = saCalendar.body.items.find((item) => item.id === own.body.item.id)
  assert.equal(detail.date, date)
  assert.equal(detail.startTime, '07:30')
  assert.equal(detail.endTime, '08:15')
  assert.ok(detail.branchName, 'Detail agenda wajib memuat nama cabang')
  assert.ok(detail.dormitoryName, 'Detail agenda wajib memuat nama asrama/kobong')
  assert.ok(detail.participantCount > 0, 'Peserta kegiatan harus ikut terkirim')
  assert.ok(detail.participants.every((item) => item.id && item.nis && item.name))
  assert.ok(detail.participantNames.every((name) => typeof name === 'string'))

  const adminCalendar = await admin.get(`/api/calendar/activities?${monthQuery}`)
  assert.equal(adminCalendar.status, 200)
  assert.ok(adminCalendar.body.items.every((item) => item.branchId === adminUser.branchId))
  assert.ok(!adminCalendar.body.items.some((item) => item.id === other.body.item.id))
  const branchFiltered = await superAdmin.get(`/api/calendar/activities?${monthQuery}&branchId=${adminUser.branchId}`)
  assert.equal(branchFiltered.status, 200)
  assert.ok(branchFiltered.body.items.every((item) => item.branchId === adminUser.branchId))
  const crossBranch = await admin.get(`/api/calendar/activities?${monthQuery}&branchId=${otherBranch.id}`)
  assert.equal(crossBranch.status, 403)
  assert.equal((await wali.get(`/api/calendar/activities?${monthQuery}`)).status, 403)
  assert.equal((await superAdmin.get(`/api/calendar/activities?startDate=${date}`)).status, 422)

  const range = await superAdmin.get(`/api/calendar/activities?startDate=${date}&endDate=${date}`)
  assert.equal(range.status, 200)
  assert.ok(range.body.items.some((item) => item.id === own.body.item.id))

  await superAdmin.patch(`/api/activities/${own.body.item.id}`).send({ status: 'NONAKTIF' })
  await superAdmin.patch(`/api/activities/${other.body.item.id}`).send({ status: 'NONAKTIF' })
  await superAdmin.patch(`/api/activities/${unscheduled.body.item.id}`).send({ status: 'NONAKTIF' })
  // Bersihkan hanya data uji agar seed 53 santri/12 kegiatan tetap idempoten.
  await prisma.activity.deleteMany({
    where: {
      OR: [
        { id: { in: [own.body.item.id, other.body.item.id, unscheduled.body.item.id] } },
        { name: { startsWith: 'Kalender Uji' } },
      ],
    },
  })
})

test('CRUD Data Santri, transisi kategori, impor/ekspor, audit, dan larangan peran', async () => {
  const branch = await prisma.branch.findUnique({ where: { id: adminUser.branchId } })
  const countBefore = await prisma.student.count()
  const nis = `DN-KATEGORI-${Date.now()}`
  const created = await superAdmin.post('/api/students').send({
    nis, fullName: 'Santri Uji Kategori', gender: 'Ikhwan', branchId: branch.id, status: 'Aktif',
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const studentId = created.body.item.id
  assert.equal(created.body.item.genderRaw, 'IKHWAN')
  assert.equal(created.body.item.currentPoints, 500)

  const toUnknown = await superAdmin.patch(`/api/students/${studentId}`).send({ gender: null })
  assert.equal(toUnknown.status, 200, JSON.stringify(toUnknown.body))
  assert.equal(toUnknown.body.item.genderRaw, null)
  const unknownList = await superAdmin.get(`/api/students?gender=Belum%20Ditentukan&search=${nis}`)
  assert.equal(unknownList.status, 200)
  assert.equal(unknownList.body.items.length, 1)
  assert.equal((await superAdmin.get(`/api/students?gender=IKHWAN&search=${nis}`)).body.items.length, 0)

  const toAkhwat = await superAdmin.patch(`/api/students/${studentId}`).send({ gender: 'Akhwat' })
  assert.equal(toAkhwat.body.item.genderRaw, 'AKHWAT')
  assert.equal((await superAdmin.get(`/api/students?gender=AKHWAT&search=${nis}`)).body.items.length, 1)
  assert.equal((await superAdmin.get(`/api/students?gender=Belum%20Ditentukan&search=${nis}`)).body.items.length, 0)
  assert.equal((await superAdmin.get('/api/students?gender=Semua')).status, 422)

  const summary = await superAdmin.get('/api/students/summary')
  assert.equal(summary.status, 200)
  assert.equal(summary.body.total, countBefore + 1)

  const importNis = `DN-IMPORT-${Date.now()}`
  const imported = await superAdmin.post('/api/students/import').send({
    rows: [{ fullName: 'Santri Uji Import Kategori', nis: importNis, gender: '', branch: branch.name }],
  })
  assert.equal(imported.status, 201, JSON.stringify(imported.body))
  assert.equal(imported.body.createdCount, 1)
  const importedRow = await prisma.student.findUnique({ where: { nis: importNis } })
  assert.equal(importedRow.gender, null, 'Kategori kosong tidak boleh ditebak dari nama')
  assert.equal(importedRow.branchId, branch.id)

  const exportResponse = await superAdmin.get(`/api/students/export.xlsx?gender=AKHWAT&search=${nis}`)
  assert.equal(exportResponse.status, 200)
  assert.match(exportResponse.headers['content-type'], /spreadsheetml/)
  const templateResponse = await superAdmin.get('/api/students/export/template.xlsx')
  assert.equal(templateResponse.status, 200)
  assert.match(templateResponse.headers['content-type'], /spreadsheetml/)

  assert.equal((await admin.post('/api/students').send({ fullName: 'Uji Admin' })).status, 403)
  assert.equal((await admin.patch(`/api/students/${studentId}`).send({ gender: 'IKHWAN' })).status, 403)
  assert.equal((await admin.del(`/api/students/${studentId}`)).status, 403)
  assert.equal((await admin.post('/api/students/import').send({ rows: [{ fullName: 'Uji Admin' }] })).status, 403)
  assert.equal((await admin.get('/api/students/export.xlsx')).status, 403)
  assert.equal((await admin.get('/api/students/export/template.xlsx')).status, 403)
  assert.equal((await admin.get('/api/students/summary')).status, 200)
  assert.equal((await wali.post('/api/students').send({ fullName: 'Uji Wali' })).status, 403)
  assert.equal((await wali.post('/api/students/import').send({ rows: [{ fullName: 'Uji Wali' }] })).status, 403)
  assert.equal((await wali.get('/api/students/export.xlsx')).status, 403)
  assert.equal((await wali.get('/api/students/summary')).status, 403)

  const deactivated = await superAdmin.del(`/api/students/${studentId}`)
  assert.equal(deactivated.status, 200)
  assert.equal(deactivated.body.item.statusRaw, 'NONAKTIF')
  await superAdmin.del(`/api/students/${importedRow.id}`)
  const countAfter = await prisma.student.count()
  assert.equal(countAfter, countBefore + 2, 'Nonaktifkan tidak boleh menghapus baris santri')
  const stillThere = await prisma.student.findUnique({ where: { id: studentId } })
  assert.ok(stillThere)
  assert.equal(stillThere.status, 'NONAKTIF')
  assert.equal(stillThere.nis, nis, 'NIS tidak boleh berubah selama CRUD')

  const audit = await superAdmin.get('/api/audit-logs?pageSize=200&tableName=students')
  const actions = audit.body.items.filter((item) => [studentId, importedRow.id].includes(item.recordId)).map((item) => item.action)
  for (const action of ['CREATE', 'UPDATE', 'SOFT_DELETE']) {
    assert.ok(actions.includes(action), `Audit log aksi ${action} wajib tercatat`)
  }
  assert.ok(audit.body.items.some((item) => item.action === 'IMPORT' && item.tableName === 'students'), 'Audit log IMPORT wajib tercatat')

  // Bersihkan hanya santri hasil uji; data seed tidak pernah dihapus/direset.
  await prisma.student.deleteMany({
    where: {
      OR: [
        { id: { in: [studentId, importedRow.id] } },
        { nis: { startsWith: 'DN-KATEGORI-' } },
        { nis: { startsWith: 'DN-IMPORT-' } },
        { fullName: 'Santri Uji Kategori' },
        { fullName: 'Santri Uji Import Kategori' },
      ],
    },
  })
})

test('Absensi Sholat: filter dari Data Santri, status PULANG, dan absensi massal per role', async () => {
  const suffix = Date.now()
  const date = new Date(Date.now() + 500 * 86400000).toISOString().slice(0, 10)
  const otherDate = new Date(Date.now() + 501 * 86400000).toISOString().slice(0, 10)
  const branch = await prisma.branch.findUnique({ where: { id: adminUser.branchId } })
  const otherBranch = await prisma.branch.findFirst({ where: { id: { not: adminUser.branchId } } })
  assert.ok(branch && otherBranch)
  const day = new Date(`${date}T00:00:00.000Z`)

  const makeStudent = async (label, gender, branchId) => {
    const created = await superAdmin.post('/api/students').send({
      nis: `DN-SHOLAT-${suffix}-${label}`,
      fullName: `Santri Uji Sholat ${label}`,
      gender,
      branchId,
      status: 'Aktif',
    })
    assert.equal(created.status, 201, JSON.stringify(created.body))
    return created.body.item
  }
  const ikhwanA = await makeStudent('A', 'Ikhwan', branch.id)
  const ikhwanB = await makeStudent('B', 'Ikhwan', branch.id)
  const akhwat = await makeStudent('C', 'Akhwat', branch.id)
  const otherIkhwan = await makeStudent('D', 'Ikhwan', otherBranch.id)
  const unknown = await makeStudent('E', null, branch.id)
  const testIds = [ikhwanA.id, ikhwanB.id, akhwat.id, otherIkhwan.id, unknown.id]
  const waliStudentId = waliUser.student.id
  const waliGenderBefore = (await prisma.student.findUnique({ where: { id: waliStudentId } })).gender
  const rosterPath = `/api/attendance/sholat/roster?date=${date}&prayerName=Dhuhur&gender=IKHWAN`

  let assignment = null
  try {
    // Admin tanpa jadwal aktif tidak boleh membuka roster sama sekali.
    const noSchedule = await admin.get(`/api/attendance/sholat/roster?date=${otherDate}&prayerName=Dhuhur&gender=IKHWAN`)
    assert.equal(noSchedule.status, 403)
    assert.equal(noSchedule.body.error.code, 'NO_ASSIGNMENT')
    assignment = await ensureAssignment({ userId: adminUser.id, date, branchId: branch.id, gender: 'IKHWAN' })
    // Kategori diambil dari Student, bukan dari nama atau tabel kedua.
    const saRoster = await superAdmin.get(rosterPath)
    assert.equal(saRoster.status, 200, JSON.stringify(saRoster.body))
    assert.equal(saRoster.body.prayerName, 'Dzuhur')
    assert.equal(saRoster.body.prayerLabel, 'Dhuhur')
    assert.equal(saRoster.body.summary.total, saRoster.body.items.length)
    assert.equal(saRoster.body.summary.unrecorded, saRoster.body.items.length)
    assert.ok(saRoster.body.items.some((item) => item.studentId === ikhwanA.id))
    assert.ok(!saRoster.body.items.some((item) => [akhwat.id, unknown.id].includes(item.studentId)), 'Santri tanpa kategori/Akhwat tidak masuk Ikhwan')
    assert.ok(saRoster.body.items.every((item) => !('notes' in item) && !('genderRaw' in item) && !('branch' in item)), 'Kolom catatan/kategori/cabang tidak dikirim')

    const akhwatRoster = await superAdmin.get(`/api/attendance/sholat/roster?date=${date}&prayerName=Dhuhur&gender=AKHWAT`)
    assert.ok(akhwatRoster.body.items.some((item) => item.studentId === akhwat.id))
    assert.ok(!akhwatRoster.body.items.some((item) => item.studentId === ikhwanA.id))
    const invalidGender = await superAdmin.get(`/api/attendance/sholat/roster?date=${date}&prayerName=Dhuhur&gender=SEMUA`)
    assert.equal(invalidGender.status, 422)

    // Filter tanggal dan sholat benar-benar mengubah data, bukan hanya tampilan.
    const seeded = await superAdmin.post('/api/attendance/bulk').send({
      context: { type: 'SHOLAT', date, prayerName: 'Subuh', gender: 'IKHWAN' },
      records: [{ studentId: ikhwanA.id, type: 'SHOLAT', date, prayerName: 'Subuh', status: 'HADIR' }],
    })
    assert.equal(seeded.status, 200)
    const subuhRoster = await superAdmin.get(`/api/attendance/sholat/roster?date=${date}&prayerName=Subuh&gender=IKHWAN`)
    assert.equal(subuhRoster.body.items.find((item) => item.studentId === ikhwanA.id).statusRaw, 'HADIR')
    assert.equal((await superAdmin.get(rosterPath)).body.items.find((item) => item.studentId === ikhwanA.id).statusRaw, null)
    const nextDay = await superAdmin.get(`/api/attendance/sholat/roster?date=${otherDate}&prayerName=Dhuhur&gender=IKHWAN`)
    assert.ok(nextDay.body.items.every((item) => item.statusRaw === null))

    // Filter cabang: Super Admin bebas, Admin terkunci.
    const saBranch = await superAdmin.get(`${rosterPath}&branchId=${branch.id}`)
    assert.ok(!saBranch.body.items.some((item) => item.studentId === otherIkhwan.id))
    const adminRoster = await admin.get(`${rosterPath}&assignmentId=${assignment.id}`)
    assert.equal(adminRoster.status, 200, JSON.stringify(adminRoster.body))
    assert.equal(adminRoster.body.branchId, branch.id)
    assert.equal(adminRoster.body.gender, 'IKHWAN')
    assert.ok(!adminRoster.body.items.some((item) => item.studentId === otherIkhwan.id))
    assert.equal((await admin.get(`${rosterPath}&branchId=${otherBranch.id}`)).status, 403)
    assert.equal((await wali.get(`${rosterPath}&branchId=${branch.id}`)).status, 403)

    // Absensi massal: transaksi, deduplikasi, status baru, dan ringkasan.
    const bulk = await admin.post('/api/attendance/bulk').send({
      context: { type: 'SHOLAT', date, prayerName: 'Dhuhur', branchId: branch.id, gender: 'IKHWAN', assignmentId: assignment.id },
      records: [
        { studentId: ikhwanA.id, type: 'SHOLAT', date, prayerName: 'Dhuhur', status: 'HADIR' },
        { studentId: ikhwanB.id, type: 'SHOLAT', date, prayerName: 'Dzuhur', status: 'PULANG' },
      ],
    })
    assert.equal(bulk.status, 200, JSON.stringify(bulk.body))
    assert.equal(bulk.body.summary.created, 2)
    assert.equal(bulk.body.summary.updated, 0)
    assert.equal(bulk.body.summary.failed, 0)
    const afterBulk = await superAdmin.get(`${rosterPath}&branchId=${branch.id}`)
    assert.equal(afterBulk.body.items.find((item) => item.studentId === ikhwanA.id).statusRaw, 'HADIR')
    assert.equal(afterBulk.body.items.find((item) => item.studentId === ikhwanB.id).status, 'Pulang')
    assert.equal(await prisma.attendance.count({ where: { studentId: ikhwanA.id, attendanceDate: day, prayerName: 'Dzuhur' } }), 1)

    const updated = await superAdmin.post('/api/attendance/bulk').send({
      context: { type: 'SHOLAT', date, prayerName: 'Dhuhur', gender: 'IKHWAN' },
      records: [{ studentId: ikhwanA.id, type: 'SHOLAT', date, prayerName: 'Dhuhur', status: 'Telat' }],
    })
    assert.equal(updated.status, 200, JSON.stringify(updated.body))
    assert.equal(updated.body.summary.created, 0)
    assert.equal(updated.body.summary.updated, 1)
    assert.equal(await prisma.attendance.count({ where: { studentId: ikhwanA.id, attendanceDate: day, prayerName: 'Dzuhur' } }), 1)
    assert.equal((await superAdmin.get(`${rosterPath}&branchId=${branch.id}`)).body.items.find((item) => item.studentId === ikhwanA.id).status, 'Telat')

    // Satu baris invalid membatalkan seluruh permintaan, tanpa tulisan sebagian.
    const invalid = await superAdmin.post('/api/attendance/bulk').send({
      context: { type: 'SHOLAT', date, prayerName: 'Dhuhur', gender: 'IKHWAN' },
      records: [
        { studentId: ikhwanA.id, type: 'SHOLAT', date, prayerName: 'Dhuhur', status: 'HADIR' },
        { studentId: akhwat.id, type: 'SHOLAT', date, prayerName: 'Dhuhur', status: 'IZIN' },
      ],
    })
    assert.equal(invalid.status, 422, JSON.stringify(invalid.body))
    assert.equal(invalid.body.error.details.length, 1)
    assert.equal((await prisma.attendance.count({ where: { studentId: akhwat.id, attendanceDate: day, prayerName: 'Dzuhur' } })), 0)
    assert.equal((await prisma.attendance.findFirst({ where: { studentId: ikhwanA.id, attendanceDate: day, prayerName: 'Dzuhur' } })).status, 'TERLAMBAT')

    // Perubahan kategori di Data Santri langsung mengikuti daftar Absensi Sholat.
    await superAdmin.patch(`/api/students/${ikhwanB.id}`).send({ gender: 'Akhwat' })
    assert.ok(!(await superAdmin.get(`${rosterPath}&branchId=${branch.id}`)).body.items.some((item) => item.studentId === ikhwanB.id))
    assert.ok((await superAdmin.get(`/api/attendance/sholat/roster?date=${date}&prayerName=Dhuhur&gender=AKHWAT&branchId=${branch.id}`)).body.items.some((item) => item.studentId === ikhwanB.id))
    await superAdmin.patch(`/api/students/${ikhwanB.id}`).send({ gender: 'Ikhwan' })

    // Data historis TIDAK_HADIR tetap terbaca walaupun tidak ditawarkan sebagai input baru.
    await prisma.attendance.create({
      data: {
        attendanceKey: `${akhwat.id}:SHOLAT:${date}:Dzuhur`,
        studentId: akhwat.id,
        attendanceType: 'SHOLAT',
        prayerName: 'Dzuhur',
        attendanceDate: day,
        status: 'TIDAK_HADIR',
        recordedBy: saUser.id,
      },
    })
    const legacyRoster = await superAdmin.get(`/api/attendance/sholat/roster?date=${date}&prayerName=Dhuhur&gender=AKHWAT&branchId=${branch.id}`)
    assert.equal(legacyRoster.body.items.find((item) => item.studentId === akhwat.id).status, 'Tidak Hadir')
    assert.equal(legacyRoster.body.summary.legacy, 1)

    // Wali Murid hanya membaca absensi anaknya dan tidak bisa bulk/edit.
    await superAdmin.patch(`/api/students/${waliStudentId}`).send({ gender: 'Ikhwan' })
    const waliRoster = await wali.get(rosterPath)
    assert.equal(waliRoster.status, 200)
    assert.equal(waliRoster.body.readOnly, true)
    assert.deepEqual(waliRoster.body.items.map((item) => item.studentId), [waliStudentId])
    const waliBulk = await wali.post('/api/attendance/bulk').send({
      records: [{ studentId: waliStudentId, type: 'SHOLAT', date, prayerName: 'Dhuhur', status: 'HADIR' }],
    })
    assert.equal(waliBulk.status, 403)

    const logs = await superAdmin.get('/api/audit-logs?pageSize=200&tableName=attendance')
    assert.ok(logs.body.items.some((item) => item.action === 'BULK_UPSERT'), 'Audit BULK_UPSERT wajib tercatat')
  } finally {
    await superAdmin.patch(`/api/students/${waliStudentId}`).send({ gender: waliGenderBefore })
    if (assignment) await prisma.prayerAttendanceAssignment.deleteMany({ where: { id: assignment.id } })
    await prisma.attendance.deleteMany({ where: { studentId: { in: testIds } } })
    await prisma.student.deleteMany({ where: { id: { in: testIds } } })
  }
})

test('Jadwal pengabsen: opsi dari User/Role, larangan Wali, bentrok, dan pembatalan lunak', async () => {
  const date = new Date(Date.now() + 700 * 86400000).toISOString().slice(0, 10)
  const day = new Date(`${date}T00:00:00.000Z`)
  const branch = await prisma.branch.findUnique({ where: { id: adminUser.branchId } })
  assert.ok(branch)
  let assignmentId = null

  try {
    const options = await superAdmin.get('/api/prayer-assignments/options')
    assert.equal(options.status, 200, JSON.stringify(options.body))
    assert.ok(options.body.roles.some((role) => role.name === 'ADMIN'))
    assert.ok(!options.body.users.some((user) => user.role === 'WALI_MURID'))
    assert.ok(options.body.users.some((user) => user.id === adminUser.id && user.name === adminUser.name))
    assert.equal((await admin.get('/api/prayer-assignments/options')).status, 403)
    assert.equal((await wali.get('/api/prayer-assignments/recorders')).status, 403)

    const created = await superAdmin.post('/api/prayer-assignments').send({
      userId: adminUser.id, branchId: branch.id, gender: 'IKHWAN', date,
    })
    assert.equal(created.status, 201, JSON.stringify(created.body))
    assignmentId = created.body.item.id
    assert.equal(created.body.item.userName, adminUser.name)
    assert.equal(created.body.item.branchName, branch.name)
    assert.equal(created.body.item.date, date)
    assert.equal(created.body.item.status, 'AKTIF')

    const conflict = await superAdmin.post('/api/prayer-assignments').send({
      userId: adminUser.id, branchId: branch.id, gender: 'IKHWAN', date,
    })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'ASSIGNMENT_CONFLICT')

    const guardianAsRecorder = await superAdmin.post('/api/prayer-assignments').send({
      userId: waliUser.id, branchId: branch.id, gender: 'IKHWAN', date,
    })
    assert.equal(guardianAsRecorder.status, 422)
    assert.equal(guardianAsRecorder.body.error.code, 'GUARDIAN_NOT_ALLOWED')

    const mine = await admin.get(`/api/prayer-assignments/my?date=${date}`)
    assert.equal(mine.status, 200)
    assert.ok(mine.body.assignments.some((item) => item.id === assignmentId))

    const assignmentPanel = await admin.get(`/api/prayer-attendance/assignment?date=${date}`)
    assert.equal(assignmentPanel.status, 200)
    assert.equal(assignmentPanel.body.locked, true)
    assert.equal(assignmentPanel.body.branchId, branch.id)
    assert.equal(assignmentPanel.body.gender, 'IKHWAN')

    const cancelled = await superAdmin.del(`/api/prayer-assignments/${assignmentId}`)
    assert.equal(cancelled.status, 200)
    assert.equal(cancelled.body.item.status, 'NONAKTIF')
    assert.equal(await prisma.prayerAttendanceAssignment.count({ where: { id: assignmentId } }), 1, 'Jadwal lama harus tetap tersimpan')
    assert.equal((await admin.get(`/api/attendance/sholat/roster?date=${date}&prayerName=Subuh&gender=IKHWAN`)).body.error.code, 'NO_ASSIGNMENT')

    const logs = await superAdmin.get('/api/audit-logs?pageSize=200&tableName=PrayerAttendanceAssignment')
    const assignmentLogs = logs.body.items.filter((item) => item.recordId === assignmentId)
    assert.ok(assignmentLogs.some((item) => item.action === 'CREATE_PRAYER_ASSIGNMENT'))
    assert.ok(assignmentLogs.some((item) => item.action === 'CANCEL_PRAYER_ASSIGNMENT'))
    assert.ok(assignmentLogs.every((item) => item.userName === saUser.name))
  } finally {
    if (assignmentId) await prisma.prayerAttendanceAssignment.deleteMany({ where: { id: assignmentId } })
    await prisma.attendance.deleteMany({ where: { attendanceDate: day, studentId: waliUser.student.id, prayerName: 'Subuh' } })
  }
})

test('Filter Pengabsen hanya Super Admin dan recorderId menyaring data dari database', async () => {
  const date = new Date(Date.now() + 701 * 86400000).toISOString().slice(0, 10)
  const day = new Date(`${date}T00:00:00.000Z`)
  const student = students[3]
  const otherStudent = students[4]
  const keys = [`${student.id}:SHOLAT:${date}:Dzuhur`, `${otherStudent.id}:SHOLAT:${date}:Dzuhur`]

  try {
    await prisma.attendance.deleteMany({ where: { attendanceKey: { in: keys } } })
    await prisma.attendance.create({
      data: {
        attendanceKey: keys[0], studentId: student.id, attendanceType: 'SHOLAT',
        prayerName: 'Dzuhur', attendanceDate: day, status: 'HADIR', recordedBy: adminUser.id,
      },
    })
    await prisma.attendance.create({
      data: {
        attendanceKey: keys[1], studentId: otherStudent.id, attendanceType: 'SHOLAT',
        prayerName: 'Dzuhur', attendanceDate: day, status: 'IZIN', recordedBy: saUser.id,
      },
    })

    const byAdmin = await superAdmin.get(`/api/prayer-attendance?date=${date}&prayerName=Dzuhur&type=SHOLAT&recorderId=${adminUser.id}&all=true`)
    assert.equal(byAdmin.status, 200, JSON.stringify(byAdmin.body))
    assert.equal(byAdmin.body.total, 1)
    assert.equal(byAdmin.body.items[0].studentId, student.id)
    assert.equal(byAdmin.body.items[0].recordedBy, adminUser.id)
    assert.equal(byAdmin.body.items[0].recorderName, adminUser.name)

    const bySuper = await superAdmin.get(`/api/attendance?date=${date}&prayerName=Dzuhur&type=SHOLAT&recorderId=${saUser.id}&all=true`)
    assert.equal(bySuper.body.total, 1)
    assert.equal(bySuper.body.items[0].studentId, otherStudent.id)

    const forbiddenAdmin = await admin.get(`/api/prayer-attendance?date=${date}&recorderId=${adminUser.id}`)
    assert.equal(forbiddenAdmin.status, 403)
    assert.equal(forbiddenAdmin.body.error.code, 'RECORDER_FILTER_FORBIDDEN')
    assert.equal((await wali.get(`/api/prayer-attendance?date=${date}&recorderId=${adminUser.id}`)).status, 403)

    const recorders = await superAdmin.get('/api/prayer-assignments/recorders')
    const adminRecorder = recorders.body.items.find((item) => item.id === adminUser.id)
    assert.ok(adminRecorder)
    assert.equal(adminRecorder.hasHistory, true)
    assert.equal(adminRecorder.eligible, true)
  } finally {
    await prisma.attendance.deleteMany({ where: { attendanceKey: { in: keys } } })
  }
})

test('Wali: lima waktu, zona Asia/Jakarta, dan status sebelum/sesudah waktu sholat', async () => {
  const date = new Date().toISOString().slice(0, 10)
  const futureDate = new Date(Date.now() + 702 * 86400000).toISOString().slice(0, 10)
  const child = await prisma.student.findUnique({ where: { id: waliUser.student.id } })
  const otherStudent = students[5]
  const branchId = child.branchId || adminUser.branchId
  assert.ok(branchId)
  const oldTime = await prisma.prayerTime.findUnique({ where: { branchId } })
  const prayerKey = `${child.id}:SHOLAT:${date}:Subuh`
  const otherKey = `${otherStudent.id}:SHOLAT:${date}:Subuh`

  try {
    await prisma.prayerTime.deleteMany({ where: { branchId } })
    const unconfigured = await wali.get(`/api/guardian/prayer-attendance?date=${date}`)
    assert.equal(unconfigured.status, 200, JSON.stringify(unconfigured.body))
    assert.equal(unconfigured.body.readOnly, true)
    assert.equal(unconfigured.body.timeConfigured, false)
    assert.equal(unconfigured.body.items.length, 5)
    assert.deepEqual(unconfigured.body.items.map((row) => row.prayerLabel), ['Subuh', 'Dhuhur', 'Ashar', 'Maghrib', 'Isya'])
    assert.ok(unconfigured.body.items.every((row) => row.status === '-' && row.note.includes('belum dikonfigurasi')))

    const configured = await superAdmin.put(`/api/prayer-times/${branchId}`).send({
      subuh: '00:01', dzuhur: '00:01', ashar: '00:01', maghrib: '00:01', isya: '00:01',
    })
    assert.equal(configured.status, 200, JSON.stringify(configured.body))
    const invalidTime = await superAdmin.put(`/api/prayer-times/${branchId}`).send({
      subuh: '25:00', dzuhur: '00:01', ashar: '00:01', maghrib: '00:01', isya: '00:01',
    })
    assert.equal(invalidTime.status, 422)
    assert.equal((await wali.put(`/api/prayer-times/${branchId}`).send({ subuh: '00:01' })).status, 403)

    await prisma.attendance.deleteMany({ where: { attendanceKey: { in: [prayerKey, otherKey] } } })
    await prisma.attendance.create({
      data: {
        attendanceKey: prayerKey, studentId: child.id, attendanceType: 'SHOLAT',
        prayerName: 'Subuh', attendanceDate: new Date(`${date}T00:00:00.000Z`),
        status: 'HADIR', recordedBy: saUser.id,
      },
    })
    await prisma.attendance.create({
      data: {
        attendanceKey: otherKey, studentId: otherStudent.id, attendanceType: 'SHOLAT',
        prayerName: 'Subuh', attendanceDate: new Date(`${date}T00:00:00.000Z`),
        status: 'IZIN', recordedBy: saUser.id,
      },
    })

    const arrived = await wali.get(`/api/guardian/prayer-attendance?date=${date}`)
    assert.equal(arrived.body.timeConfigured, true)
    assert.equal(arrived.body.student.id, child.id)
    assert.equal(arrived.body.items.find((row) => row.prayerName === 'Subuh').status, 'Hadir')
    assert.ok(arrived.body.items.filter((row) => row.prayerName !== 'Subuh').every((row) => row.status === 'Belum Diabsen'))
    assert.ok(!arrived.body.items.some((row) => row.studentId === otherStudent.id), 'Data santri lain tidak boleh muncul')

    const future = await wali.get(`/api/guardian/prayer-attendance?date=${futureDate}`)
    assert.ok(future.body.items.every((row) => row.status === '-' && row.timeReached === false))
    const filtered = await wali.get(`/api/guardian/prayer-attendance?date=${date}&prayerName=Dhuhur`)
    assert.equal(filtered.body.items.length, 1)
    assert.equal(filtered.body.items[0].prayerName, 'Dzuhur')

    const logs = await superAdmin.get('/api/audit-logs?pageSize=200&action=UPSERT_PRAYER_TIME')
    assert.ok(logs.body.items.length > 0, 'Perubahan waktu sholat wajib diaudit')
  } finally {
    await prisma.attendance.deleteMany({ where: { attendanceKey: { in: [prayerKey, otherKey] } } })
    await prisma.prayerTime.deleteMany({ where: { branchId } })
    if (oldTime) {
      await prisma.prayerTime.create({
        data: {
          branchId, subuh: oldTime.subuh, dzuhur: oldTime.dzuhur, ashar: oldTime.ashar,
          maghrib: oldTime.maghrib, isya: oldTime.isya, updatedBy: oldTime.updatedBy,
        },
      })
    }
  }
})
