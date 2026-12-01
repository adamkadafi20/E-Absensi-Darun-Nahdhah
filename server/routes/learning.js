import fs from 'node:fs'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import {
  asyncHandler, assertStudentAccess, authenticate, HttpError, studentScopeWhere,
} from '../lib/auth.js'
import { parseBody } from '../lib/validate.js'
import { learningPathFor, learningUpload, removeUploadedFile } from '../lib/upload.js'

const router = Router()
router.use(authenticate)

const isManager = (req) => req.role === 'SUPER_ADMIN' || req.role === 'ADMIN'

const manageGuard = (req, _res, next) => {
  if (!isManager(req)) return next(new HttpError(403, 'Anda tidak memiliki hak mengelola pembelajaran.', 'FORBIDDEN'))
  if (req.role === 'ADMIN' && !req.user.branchId) {
    return next(new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED'))
  }
  return next()
}

const resolveBranchId = (req, requested) => {
  if (req.role === 'ADMIN') {
    if (requested && requested !== req.user.branchId) {
      throw new HttpError(403, 'Materi hanya boleh dibuat di cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
    }
    return req.user.branchId
  }
  return requested || null
}

const courseScope = (req) => {
  if (req.role === 'SUPER_ADMIN') return {}
  if (req.role === 'ADMIN') return { branchId: req.user.branchId }
  return { enrollments: { some: { studentId: req.studentId, status: { in: ['AKTIF', 'SELESAI'] } } } }
}

const getCourse = async (req, id) => {
  const course = await prisma.course.findFirst({ where: { id, ...courseScope(req) } })
  if (!course) throw new HttpError(404, 'Kelas tidak ditemukan atau tidak dapat diakses.', 'COURSE_NOT_FOUND')
  return course
}

const getScopedMaterial = async (req, id) => {
  const material = await prisma.learningMaterial.findFirst({
    where: { id, course: courseScope(req), ...(isManager(req) ? {} : { status: 'AKTIF' }) },
    include: { course: true },
  })
  if (!material) throw new HttpError(404, 'Materi tidak ditemukan atau tidak dapat diakses.', 'MATERIAL_NOT_FOUND')
  return material
}

const getScopedAssignment = async (req, id) => {
  const assignment = await prisma.assignment.findFirst({
    where: { id, course: courseScope(req) },
    include: { course: true },
  })
  if (!assignment) throw new HttpError(404, 'Tugas tidak ditemukan atau tidak dapat diakses.', 'ASSIGNMENT_NOT_FOUND')
  return assignment
}

const getScopedQuiz = async (req, id) => {
  const quiz = await prisma.quiz.findFirst({
    where: { id, course: courseScope(req) },
    include: { course: true, questions: { include: { options: true }, orderBy: { sortOrder: 'asc' } } },
  })
  if (!quiz) throw new HttpError(404, 'Kuis tidak ditemukan atau tidak dapat diakses.', 'QUIZ_NOT_FOUND')
  return quiz
}

const quizDto = (quiz, includeKey = false) => ({
  id: quiz.id,
  courseId: quiz.courseId,
  title: quiz.title,
  description: quiz.description,
  timeLimitMinutes: quiz.timeLimitMinutes,
  passingScore: quiz.passingScore,
  status: quiz.status,
  questionCount: quiz.questions?.length ?? quiz._count?.questions ?? 0,
  ...(quiz.questions ? {
    questions: quiz.questions.map((question) => ({
      id: question.id,
      prompt: question.prompt,
      type: question.type,
      points: question.points,
      sortOrder: question.sortOrder,
      options: question.options.map((option) => ({
        id: option.id,
        label: option.label,
        sortOrder: option.sortOrder,
        ...(includeKey ? { isCorrect: option.isCorrect } : {}),
      })),
    })),
  } : {}),
})

const refreshProgress = async (courseId, studentId) => {
  const [assignmentTotal, submissionDone, quizTotal, quizPassed] = await Promise.all([
    prisma.assignment.count({ where: { courseId, status: 'AKTIF' } }),
    prisma.assignmentSubmission.count({ where: { assignment: { courseId }, studentId, status: { in: ['SUBMITTED', 'GRADED'] } } }),
    prisma.quiz.count({ where: { courseId, status: 'AKTIF' } }),
    prisma.quizAttempt.count({ where: { quiz: { courseId }, studentId, status: 'SELESAI' } }),
  ])
  const total = assignmentTotal + quizTotal
  const done = submissionDone + quizPassed
  const percent = total === 0 ? 0 : Math.min(100, Math.round((done / total) * 100))
  return prisma.learningProgress.upsert({
    where: { courseId_studentId: { courseId, studentId } },
    update: { assignmentsSubmitted: submissionDone, quizzesPassed: quizPassed, percent, lastAccessedAt: new Date() },
    create: {
      courseId, studentId, assignmentsSubmitted: submissionDone, quizzesPassed: quizPassed, percent,
    },
  })
}

// Tidak ada login SANTRI. Admin/Super Admin mencatat jawaban atau hasil kuis
// atas nama santri yang terdaftar pada kelas dan masih berada di cabangnya.
const resolveRecordingStudent = async (req, studentId, courseId) => {
  const parsed = z.string().min(1).safeParse(studentId)
  if (!parsed.success) throw new HttpError(422, 'Santri wajib dipilih.', 'VALIDATION_ERROR')
  const student = await prisma.student.findUnique({ where: { id: parsed.data }, select: { id: true, branchId: true, fullName: true } })
  if (!student) throw new HttpError(404, 'Santri tidak ditemukan.', 'STUDENT_NOT_FOUND')
  await assertStudentAccess(req, student.id)
  const enrollment = await prisma.courseEnrollment.findFirst({ where: { courseId, studentId: student.id } })
  if (!enrollment || enrollment.status === 'DIBATALKAN') {
    throw new HttpError(422, 'Santri belum terdaftar aktif pada kelas ini.', 'NOT_ENROLLED')
  }
  return student
}

// ---------------------------------------------------------------------------
// Kelas
// ---------------------------------------------------------------------------

router.get('/courses', asyncHandler(async (req, res) => {
  const category = req.query.category
  const status = req.query.status
  const search = req.query.search ? String(req.query.search).trim() : ''
  const where = {
    ...courseScope(req),
    ...(category ? { category } : {}),
    ...(status ? { status } : {}),
    ...(search ? { title: { contains: search } } : {}),
  }
  const items = await prisma.course.findMany({
    where,
    include: {
      branch: { select: { id: true, name: true } },
      teacher: { select: { id: true, displayName: true, name: true } },
      _count: { select: { materials: true, assignments: true, quizzes: true, enrollments: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  res.json({ items })
}))

const courseSchema = z.object({
  title: z.string().trim().min(3, 'Judul kelas minimal 3 karakter.').max(191),
  category: z.enum(['AL_QURAN', 'TAFSIR', 'HADITS', 'AQIDAH', 'FIKIH', 'SIRAH', 'BAHASA_ARAB', 'BAHASA_INGGRIS', 'PENDIDIKAN_UMUM', 'LAINNYA']),
  description: z.string().trim().max(4000).optional().nullable(),
  branchId: z.string().optional().nullable(),
  teacherId: z.string().optional().nullable(),
  status: z.enum(['AKTIF', 'NONAKTIF']).optional(),
})

router.post('/courses', manageGuard, asyncHandler(async (req, res) => {
  const body = parseBody(courseSchema, req.body)
  const branchId = resolveBranchId(req, body.branchId)
  const teacherId = body.teacherId || req.user.id
  const teacher = await prisma.user.findUnique({ where: { id: teacherId }, select: { id: true } })
  if (!teacher) throw new HttpError(422, 'Pengajar tidak ditemukan.', 'TEACHER_NOT_FOUND')
  const course = await prisma.course.create({
    data: {
      branchId,
      teacherId,
      createdBy: req.user.id,
      category: body.category,
      title: body.title,
      description: body.description || null,
      status: body.status || 'AKTIF',
    },
    include: { branch: { select: { id: true, name: true } }, teacher: { select: { id: true, displayName: true, name: true } } },
  })
  res.status(201).json({ item: course })
}))

router.get('/courses/:id', asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const [materials, assignments, quizzes] = await Promise.all([
    prisma.learningMaterial.findMany({
      where: { courseId: course.id, status: 'AKTIF' },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, title: true, description: true, type: true, fileName: true, fileSize: true, mimeType: true, sortOrder: true },
    }),
    prisma.assignment.findMany({
      where: { courseId: course.id, status: 'AKTIF' },
      orderBy: { createdAt: 'desc' },
      include: isManager(req) ? { _count: { select: { submissions: true } } } : { submissions: { where: { studentId: req.studentId }, take: 1 } },
    }),
    prisma.quiz.findMany({ where: { courseId: course.id, status: 'AKTIF' }, orderBy: { createdAt: 'desc' } }),
  ])
  const progress = req.studentId
    ? await refreshProgress(course.id, req.studentId).catch(() => null)
    : null
  res.json({
    item: {
      id: course.id, title: course.title, category: course.category, description: course.description,
      status: course.status, branchId: course.branchId, teacherId: course.teacherId,
      branch: course.branch, materials, assignments, quizzes: quizzes.map((quiz) => quizDto(quiz)), progress,
    },
  })
}))

router.patch('/courses/:id', manageGuard, asyncHandler(async (req, res) => {
  await getCourse(req, req.params.id)
  const body = parseBody(courseSchema.partial(), req.body)
  const data = {}
  if (body.title !== undefined) data.title = body.title
  if (body.category !== undefined) data.category = body.category
  if (body.description !== undefined) data.description = body.description || null
  if (body.status !== undefined) data.status = body.status
  if (body.teacherId !== undefined) {
    const teacher = await prisma.user.findUnique({ where: { id: body.teacherId }, select: { id: true } })
    if (!teacher) throw new HttpError(422, 'Pengajar tidak ditemukan.', 'TEACHER_NOT_FOUND')
    data.teacherId = body.teacherId
  }
  if (body.branchId !== undefined) data.branchId = resolveBranchId(req, body.branchId)
  const course = await prisma.course.update({ where: { id: req.params.id }, data })
  res.json({ item: course })
}))

// ---------------------------------------------------------------------------
// Pendaftaran kelas
// ---------------------------------------------------------------------------

router.post('/courses/:id/enrollments', manageGuard, asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const body = parseBody(z.object({ studentIds: z.array(z.string().min(1)).min(1).max(200) }), req.body)
  const students = await prisma.student.findMany({
    where: { id: { in: body.studentIds }, ...studentScopeWhere(req) },
    select: { id: true },
  })
  if (students.length !== new Set(body.studentIds).size) {
    throw new HttpError(422, 'Sebagian santri tidak ditemukan atau berada di luar cabang Anda.', 'STUDENT_OUT_OF_SCOPE')
  }
  const result = await prisma.courseEnrollment.createMany({
    data: body.studentIds.map((studentId) => ({ courseId: course.id, studentId })),
    skipDuplicates: true,
  })
  res.status(201).json({ item: { courseId: course.id, created: result.count } })
}))

router.get('/courses/:id/enrollments', manageGuard, asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const items = await prisma.courseEnrollment.findMany({
    where: { courseId: course.id },
    include: { student: { select: { id: true, nis: true, fullName: true, branchId: true } } },
    orderBy: { student: { fullName: 'asc' } },
  })
  res.json({ items })
}))

router.delete('/courses/:id/enrollments/:studentId', manageGuard, asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const result = await prisma.courseEnrollment.updateMany({
    where: { courseId: course.id, studentId: req.params.studentId },
    data: { status: 'DIBATALKAN' },
  })
  if (!result.count) throw new HttpError(404, 'Pendaftaran tidak ditemukan.', 'ENROLLMENT_NOT_FOUND')
  res.json({ ok: true })
}))

// ---------------------------------------------------------------------------
// Materi
// ---------------------------------------------------------------------------

router.get('/courses/:id/materials', asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const items = await prisma.learningMaterial.findMany({
    where: { courseId: course.id, status: 'AKTIF' },
    orderBy: { sortOrder: 'asc' },
    select: { id: true, title: true, description: true, type: true, fileName: true, fileSize: true, mimeType: true, sortOrder: true },
  })
  res.json({ items })
}))

const materialSchema = z.object({
  title: z.string().trim().min(2, 'Judul materi wajib diisi.').max(191),
  description: z.string().trim().max(4000).optional().nullable(),
  type: z.enum(['PDF', 'VIDEO', 'GAMBAR', 'TEKS', 'TAUTAN']),
  sortOrder: z.coerce.number().int().min(0).optional(),
})

router.post('/courses/:id/materials', manageGuard, learningUpload.single('file'), asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  if (!req.file) throw new HttpError(422, 'Berkas materi wajib diunggah.', 'FILE_REQUIRED')
  try {
    const body = parseBody(materialSchema, req.body)
    const material = await prisma.learningMaterial.create({
      data: {
        courseId: course.id,
        uploadedBy: req.user.id,
        title: body.title,
        description: body.description || null,
        type: body.type,
        filePath: req.file.filename,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        fileSize: req.file.size,
        sortOrder: body.sortOrder ?? 0,
      },
    })
    res.status(201).json({ item: material })
  } catch (error) {
    removeUploadedFile(req.file)
    throw error
  }
}))

router.get('/materials/:id/file', asyncHandler(async (req, res) => {
  const material = await getScopedMaterial(req, req.params.id)
  const filePath = learningPathFor(material.filePath)
  if (!fs.existsSync(filePath)) throw new HttpError(404, 'Berkas tidak ditemukan.', 'FILE_NOT_FOUND')
  res.setHeader('Content-Disposition', `inline; filename="${material.fileName.replace(/[^\w.-]/g, '_')}"`)
  return res.sendFile(filePath)
}))

router.delete('/materials/:id', manageGuard, asyncHandler(async (req, res) => {
  await getScopedMaterial(req, req.params.id)
  await prisma.learningMaterial.update({ where: { id: req.params.id }, data: { status: 'NONAKTIF' } })
  res.json({ ok: true })
}))

// ---------------------------------------------------------------------------
// Tugas
// ---------------------------------------------------------------------------

const assignmentSchema = z.object({
  title: z.string().trim().min(2, 'Judul tugas wajib diisi.').max(191),
  instructions: z.string().trim().min(5, 'Instruksi minimal 5 karakter.'),
  dueAt: z.string().optional().nullable(),
  maxScore: z.coerce.number().int().min(1).max(1000).optional(),
  status: z.enum(['AKTIF', 'NONAKTIF']).optional(),
})

router.get('/courses/:id/assignments', asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const items = await prisma.assignment.findMany({
    where: { courseId: course.id, status: 'AKTIF' },
    orderBy: { createdAt: 'desc' },
    include: isManager(req) ? { _count: { select: { submissions: true } } } : { submissions: { where: { studentId: req.studentId }, take: 1 } },
  })
  res.json({ items })
}))

router.post('/courses/:id/assignments', manageGuard, asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const body = parseBody(assignmentSchema, req.body)
  const assignment = await prisma.assignment.create({
    data: {
      courseId: course.id,
      createdBy: req.user.id,
      title: body.title,
      instructions: body.instructions,
      dueAt: body.dueAt ? new Date(body.dueAt) : null,
      maxScore: body.maxScore ?? 100,
      status: body.status || 'AKTIF',
    },
  })
  res.status(201).json({ item: assignment })
}))

router.patch('/assignments/:id', manageGuard, asyncHandler(async (req, res) => {
  await getScopedAssignment(req, req.params.id)
  const body = parseBody(assignmentSchema.partial(), req.body)
  const data = {}
  if (body.title !== undefined) data.title = body.title
  if (body.instructions !== undefined) data.instructions = body.instructions
  if (body.dueAt !== undefined) data.dueAt = body.dueAt ? new Date(body.dueAt) : null
  if (body.maxScore !== undefined) data.maxScore = body.maxScore
  if (body.status !== undefined) data.status = body.status
  const assignment = await prisma.assignment.update({ where: { id: req.params.id }, data })
  res.json({ item: assignment })
}))

router.post('/assignments/:id/submissions', manageGuard, learningUpload.single('file'), asyncHandler(async (req, res) => {
  const assignment = await getScopedAssignment(req, req.params.id)
  const body = parseBody(z.object({
    studentId: z.string().min(1, 'Santri wajib dipilih.'),
    note: z.string().trim().max(4000).optional().nullable(),
  }), req.body || {})
  const student = await resolveRecordingStudent(req, body.studentId, assignment.courseId)
  const existing = await prisma.assignmentSubmission.findUnique({
    where: { assignmentId_studentId: { assignmentId: assignment.id, studentId: student.id } },
  })
  if (existing && !['DRAFT', 'REVISION_REQUESTED'].includes(existing.status)) {
    removeUploadedFile(req.file)
    throw new HttpError(409, 'Tugas sudah dikumpulkan dan dinilai.', 'SUBMISSION_CLOSED')
  }
  if (!req.file && !body.note) {
    throw new HttpError(422, 'Catatan atau berkas jawaban wajib diisi.', 'SUBMISSION_EMPTY')
  }
  try {
    const submission = await prisma.assignmentSubmission.upsert({
      where: { assignmentId_studentId: { assignmentId: assignment.id, studentId: student.id } },
      update: {
        note: body.note || null,
        ...(req.file ? { filePath: req.file.filename, fileName: req.file.originalname } : {}),
        status: 'SUBMITTED',
        submittedAt: new Date(),
      },
      create: {
        assignmentId: assignment.id,
        studentId: student.id,
        note: body.note || null,
        filePath: req.file?.filename || null,
        fileName: req.file?.originalname || null,
        status: 'SUBMITTED',
        submittedAt: new Date(),
      },
    })
    await refreshProgress(assignment.courseId, student.id)
    res.status(201).json({ item: submission })
  } catch (error) {
    removeUploadedFile(req.file)
    throw error
  }
}))

router.get('/assignments/:id/submissions', manageGuard, asyncHandler(async (req, res) => {
  const assignment = await getScopedAssignment(req, req.params.id)
  const items = await prisma.assignmentSubmission.findMany({
    where: { assignmentId: assignment.id },
    include: { student: { select: { id: true, nis: true, fullName: true } } },
    orderBy: { submittedAt: 'desc' },
  })
  res.json({ items })
}))

router.post('/submissions/:id/grade', manageGuard, asyncHandler(async (req, res) => {
  const submission = await prisma.assignmentSubmission.findFirst({
    where: { id: req.params.id, assignment: { course: courseScope(req) } },
    include: { assignment: true },
  })
  if (!submission) throw new HttpError(404, 'Jawaban tidak ditemukan.', 'SUBMISSION_NOT_FOUND')
  const body = parseBody(z.object({
    score: z.coerce.number().int().min(0),
    feedback: z.string().trim().max(4000).optional().nullable(),
    status: z.enum(['GRADED', 'REVISION_REQUESTED']).optional(),
  }), req.body)
  if (body.score > submission.assignment.maxScore) {
    throw new HttpError(422, `Nilai tidak boleh melebihi ${submission.assignment.maxScore}.`, 'VALIDATION_ERROR')
  }
  const graded = await prisma.assignmentSubmission.update({
    where: { id: submission.id },
    data: {
      score: body.score,
      feedback: body.feedback || null,
      status: body.status || 'GRADED',
      gradedBy: req.user.id,
      gradedAt: new Date(),
    },
  })
  await refreshProgress(submission.assignment.courseId, submission.studentId)
  res.json({ item: graded })
}))

router.get('/submissions/:id/file', asyncHandler(async (req, res) => {
  const submission = await prisma.assignmentSubmission.findFirst({
    where: {
      id: req.params.id,
      ...(isManager(req) ? { assignment: { course: courseScope(req) } } : { studentId: req.studentId, assignment: { course: courseScope(req) } }),
    },
    include: { assignment: true },
  })
  if (!submission?.filePath) throw new HttpError(404, 'Berkas jawaban tidak ditemukan.', 'FILE_NOT_FOUND')
  const filePath = learningPathFor(submission.filePath)
  if (!fs.existsSync(filePath)) throw new HttpError(404, 'Berkas tidak ditemukan.', 'FILE_NOT_FOUND')
  res.setHeader('Content-Disposition', `attachment; filename="${submission.fileName.replace(/[^\w.-]/g, '_')}"`)
  return res.sendFile(filePath)
}))

// ---------------------------------------------------------------------------
// Kuis
// ---------------------------------------------------------------------------

const questionSchema = z.object({
  prompt: z.string().trim().min(3, 'Pertanyaan wajib diisi.'),
  type: z.enum(['PILIHAN_GANDA', 'BENAR_SALAH']),
  points: z.coerce.number().int().min(1).max(100).optional(),
  sortOrder: z.coerce.number().int().min(0).optional(),
  options: z.array(z.object({
    label: z.string().trim().min(1, 'Label opsi wajib diisi.'),
    isCorrect: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(0).optional(),
  })).min(2, 'Setiap pertanyaan minimal memiliki dua opsi.'),
}).refine((question) => question.options.filter((option) => option.isCorrect).length === 1, {
  message: 'Setiap pertanyaan harus memiliki tepat satu jawaban benar.',
})

const quizSchema = z.object({
  title: z.string().trim().min(2, 'Judul kuis wajib diisi.').max(191),
  description: z.string().trim().max(4000).optional().nullable(),
  timeLimitMinutes: z.coerce.number().int().min(1).max(240).optional(),
  passingScore: z.coerce.number().int().min(0).max(100).optional(),
  status: z.enum(['AKTIF', 'NONAKTIF']).optional(),
  questions: z.array(questionSchema).min(1, 'Kuis minimal memiliki satu pertanyaan.'),
})

router.get('/courses/:id/quizzes', asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const items = await prisma.quiz.findMany({
    where: { courseId: course.id, status: 'AKTIF' },
    include: { _count: { select: { questions: true } } },
    orderBy: { createdAt: 'desc' },
  })
  res.json({ items: items.map((quiz) => quizDto(quiz)) })
}))

router.post('/courses/:id/quizzes', manageGuard, asyncHandler(async (req, res) => {
  const course = await getCourse(req, req.params.id)
  const body = parseBody(quizSchema, req.body)
  const quiz = await prisma.quiz.create({
    data: {
      courseId: course.id,
      createdBy: req.user.id,
      title: body.title,
      description: body.description || null,
      timeLimitMinutes: body.timeLimitMinutes ?? 15,
      passingScore: body.passingScore ?? 70,
      status: body.status || 'AKTIF',
      questions: {
        create: body.questions.map((question, index) => ({
          prompt: question.prompt,
          type: question.type,
          points: question.points ?? 10,
          sortOrder: question.sortOrder ?? index,
          options: {
            create: question.options.map((option, optionIndex) => ({
              label: option.label,
              isCorrect: Boolean(option.isCorrect),
              sortOrder: option.sortOrder ?? optionIndex,
            })),
          },
        })),
      },
    },
    include: { questions: { include: { options: true }, orderBy: { sortOrder: 'asc' } } },
  })
  res.status(201).json({ item: quizDto(quiz, true) })
}))

router.get('/quizzes/:id', asyncHandler(async (req, res) => {
  const quiz = await getScopedQuiz(req, req.params.id)
  res.json({ item: quizDto(quiz, isManager(req)) })
}))

router.patch('/quizzes/:id', manageGuard, asyncHandler(async (req, res) => {
  await getScopedQuiz(req, req.params.id)
  const body = parseBody(z.object({
    title: z.string().trim().min(2).max(191).optional(),
    description: z.string().trim().max(4000).optional().nullable(),
    timeLimitMinutes: z.coerce.number().int().min(1).max(240).optional(),
    passingScore: z.coerce.number().int().min(0).max(100).optional(),
    status: z.enum(['AKTIF', 'NONAKTIF']).optional(),
  }), req.body)
  const quiz = await prisma.quiz.update({ where: { id: req.params.id }, data: body })
  res.json({ item: quiz })
}))

router.post('/quizzes/:id/attempts', manageGuard, asyncHandler(async (req, res) => {
  const quiz = await getScopedQuiz(req, req.params.id)
  const body = parseBody(z.object({
    studentId: z.string().min(1, 'Santri wajib dipilih.'),
    answers: z.array(z.object({ questionId: z.string().min(1), optionId: z.string().min(1) })),
  }), req.body)
  const student = await resolveRecordingStudent(req, body.studentId, quiz.courseId)
  const questionIds = new Set(quiz.questions.map((question) => question.id))
  if (body.answers.length !== questionIds.size || new Set(body.answers.map((answer) => answer.questionId)).size !== questionIds.size) {
    throw new HttpError(422, 'Setiap pertanyaan wajib dijawab tepat satu kali.', 'VALIDATION_ERROR')
  }
  let score = 0
  let maxScore = 0
  const prepared = body.answers.map((answer) => {
    if (!questionIds.has(answer.questionId)) throw new HttpError(422, 'Pertanyaan tidak sesuai dengan kuis.', 'VALIDATION_ERROR')
    const question = quiz.questions.find((item) => item.id === answer.questionId)
    const option = question.options.find((item) => item.id === answer.optionId)
    if (!option) throw new HttpError(422, 'Jawaban tidak sesuai dengan pertanyaan.', 'VALIDATION_ERROR')
    maxScore += question.points
    if (option.isCorrect) score += question.points
    return { questionId: question.id, selectedOptionId: option.id, isCorrect: option.isCorrect, pointsEarned: option.isCorrect ? question.points : 0 }
  })
  const attempt = await prisma.$transaction(async (tx) => {
    const created = await tx.quizAttempt.create({
      data: {
        quizId: quiz.id, studentId: student.id, score, maxScore,
        status: score >= quiz.passingScore ? 'SELESAI' : 'GAGAL',
        completedAt: new Date(),
        answers: { create: prepared },
      },
    })
    return created
  })
  await refreshProgress(quiz.courseId, student.id)
  res.status(201).json({
    item: {
      id: attempt.id, score, maxScore, passingScore: quiz.passingScore,
      passed: score >= quiz.passingScore, completedAt: attempt.completedAt,
    },
  })
}))

router.get('/quizzes/:id/attempts', asyncHandler(async (req, res) => {
  const quiz = await getScopedQuiz(req, req.params.id)
  const items = await prisma.quizAttempt.findMany({
    where: { quizId: quiz.id, ...(isManager(req) ? {} : { studentId: req.studentId }) },
    include: { student: { select: { id: true, nis: true, fullName: true } } },
    orderBy: { completedAt: 'desc' },
    take: 200,
  })
  res.json({ items })
}))

// ---------------------------------------------------------------------------
// Pengumuman & progres
// ---------------------------------------------------------------------------

router.get('/announcements', asyncHandler(async (req, res) => {
  let where
  if (isManager(req)) {
    where = { status: 'AKTIF', ...(req.role === 'ADMIN' ? { branchId: req.user.branchId } : {}) }
  } else {
    const student = await prisma.student.findUnique({ where: { id: req.studentId }, select: { branchId: true } })
    where = {
      status: 'AKTIF',
      publishedAt: { lte: new Date() },
      OR: [{ branchId: student?.branchId || null }, { branchId: null }],
    }
  }
  const items = await prisma.learningAnnouncement.findMany({
    where, include: { branch: { select: { id: true, name: true } } }, orderBy: { publishedAt: 'desc' }, take: 100,
  })
  res.json({ items })
}))

router.post('/announcements', manageGuard, asyncHandler(async (req, res) => {
  const body = parseBody(z.object({
    title: z.string().trim().min(3).max(191),
    content: z.string().trim().min(5),
    branchId: z.string().optional().nullable(),
    publishedAt: z.string().optional().nullable(),
  }), req.body)
  const item = await prisma.learningAnnouncement.create({
    data: {
      branchId: resolveBranchId(req, body.branchId),
      authorId: req.user.id,
      title: body.title,
      content: body.content,
      publishedAt: body.publishedAt ? new Date(body.publishedAt) : new Date(),
    },
  })
  res.status(201).json({ item })
}))

router.get('/progress', asyncHandler(async (req, res) => {
  if (!isManager(req)) {
    const enrollments = await prisma.courseEnrollment.findMany({
      where: { studentId: req.studentId, status: { in: ['AKTIF', 'SELESAI'] } },
      include: { course: { select: { id: true, title: true, category: true } } },
    })
    const items = await Promise.all(enrollments.map(async (enrollment) => ({
      course: enrollment.course,
      progress: await refreshProgress(enrollment.courseId, req.studentId),
    })))
    return res.json({ items })
  }
  const items = await prisma.learningProgress.findMany({
    where: { course: courseScope(req) },
    include: { course: { select: { id: true, title: true } }, student: { select: { id: true, nis: true, fullName: true } } },
    orderBy: { updatedAt: 'desc' },
    take: 200,
  })
  return res.json({ items })
}))

export default router
