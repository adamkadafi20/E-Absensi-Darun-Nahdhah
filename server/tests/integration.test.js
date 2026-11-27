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
  const first = await admin.post('/api/attendance/bulk').send({
    records: [{ studentId: target.id, type: 'SHOLAT', date, prayerName: 'Subuh', status: 'HADIR' }],
  })
  assert.equal(first.status, 200, JSON.stringify(first.body))

  const second = await admin.post('/api/attendance/bulk').send({
    records: [{ studentId: target.id, type: 'SHOLAT', date, prayerName: 'Subuh', status: 'TERLAMBAT' }],
  })
  assert.equal(second.status, 200)

  const count = await prisma.attendance.count({ where: { studentId: target.id, attendanceDate: new Date(`${date}T00:00:00.000Z`), prayerName: 'Subuh' } })
  assert.equal(count, 1)
  const row = await prisma.attendance.findFirst({ where: { studentId: target.id, prayerName: 'Subuh' } })
  assert.equal(row.status, 'TERLAMBAT')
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
