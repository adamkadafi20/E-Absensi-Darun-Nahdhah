// Portal wali murid: progres belajar, materi, tugas, dan nilai anak.
// Semua data berasal dari API; tidak ada akses tulis untuk Wali Murid.
import { useState } from 'react'
import {
  ArrowLeft, Award, BookOpen, CheckCircle2, ClipboardList, Download, FileText,
  Send, Sparkles, Upload,
} from 'lucide-react'
import { api, messageOf } from '../api/client'
import { useApiData } from '../api/hooks'
import { useApp } from '../app-context'
import { safeText } from '../lib/constants'
import {
  Avatar, Badge, Button, EmptyState, ErrorNotice, Field, LoadingState, PageHeader, inputClass,
} from '../ui'

const MATERIAL_LABELS = { PDF: 'PDF', VIDEO: 'Video', GAMBAR: 'Gambar', TEKS: 'Teks', TAUTAN: 'Tautan' }
const CATEGORY_LABELS = {
  AL_QURAN: 'Al-Qur’an', TAFSIR: 'Tafsir', HADITS: 'Hadits', AQIDAH: 'Aqidah', FIKIH: 'Fikih',
  SIRAH: 'Sirah', BAHASA_ARAB: 'Bahasa Arab', BAHASA_INGGRIS: 'Bahasa Inggris',
  PENDIDIKAN_UMUM: 'Pendidikan Umum', LAINNYA: 'Lainnya',
}

function CourseCard({ course, progress, onClick }) {
  return <button onClick={onClick} className="w-full rounded-2xl border border-[#e0e9de] bg-white p-5 text-left shadow-soft transition hover:border-leaf-300 hover:shadow-md">
    <div className="flex items-start justify-between gap-3">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-leaf-100 text-leaf-700"><BookOpen size={19}/></div>
      <Badge tone="neutral">{CATEGORY_LABELS[course.category] || course.category}</Badge>
    </div>
    <p className="mt-4 font-display text-sm font-extrabold text-leaf-900">{course.title}</p>
    <p className="mt-1 text-[11px] text-stone-500">{course.description || 'Belum ada deskripsi kelas.'}</p>
    <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-leaf-100">
      <div className="h-full rounded-full bg-leaf-600 transition-all" style={{ width: `${progress?.percent || 0}%` }}/>
    </div>
    <p className="mt-2 text-[10px] font-bold text-leaf-700">Progres {progress?.percent || 0}% · {progress?.assignmentsSubmitted || 0} tugas · {progress?.quizzesPassed || 0} kuis</p>
  </button>
}

function QuizRunner({ quiz, onDone }) {
  const { notify } = useApp()
  const [answers, setAnswers] = useState({})
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const questions = Array.isArray(quiz?.questions) ? quiz.questions : []

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await api.post(`/learning/quizzes/${quiz.id}/attempts`, {
        answers: Object.entries(answers).map(([questionId, optionId]) => ({ questionId, optionId })),
      })
      setResult(response.item)
      notify(`Kuis selesai. Nilai Anda ${response.item.score} dari ${response.item.maxScore}.`)
      onDone?.()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={submit} className="space-y-4">
    {error && <ErrorNotice message={error}/>}
    {result ? <div className="rounded-2xl border border-leaf-200 bg-leaf-50 p-5 text-center">
      <CheckCircle2 className="mx-auto text-leaf-700" size={30}/>
      <p className="mt-2 font-display text-lg font-extrabold text-leaf-900">Nilai {result.score} / {result.maxScore}</p>
      <p className="mt-1 text-xs text-stone-600">Kelas lulus: {result.passingScore}. {result.passed ? 'Selamat, Anda lulus.' : 'Belum lulus; silakan coba lagi.'}</p>
      <Button type="button" variant="outline" className="mt-4" onClick={() => { setResult(null); setAnswers({}) }}>Ulangi kuis</Button>
    </div> : <>
      {questions.map((question, index) => <div key={question.id} className="rounded-xl border border-stone-100 p-4">
        <p className="text-xs font-extrabold text-leaf-900">{index + 1}. {safeText(question?.prompt)}</p>
        <div className="mt-3 space-y-2">
          {(Array.isArray(question?.options) ? question.options : []).map((option) => <label key={option.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-xs transition ${answers[question.id] === option.id ? 'border-leaf-400 bg-leaf-50 text-leaf-900' : 'border-stone-200 hover:bg-leaf-50/40'}`}>
            <input type="radio" name={question.id} value={option.id} checked={answers[question.id] === option.id} onChange={() => setAnswers({ ...answers, [question.id]: option.id })} className="accent-leaf-700"/>
            {safeText(option?.label)}
          </label>)}
        </div>
      </div>)}
      <Button type="submit" icon={Send} disabled={busy}>{busy ? 'Mengirim...' : 'Kirim Jawaban'}</Button>
    </>}
  </form>
}

export default function PortalPage({ view = 'portal' }) {
  const { session, isWali, notify } = useApp()
  const isClasses = view === 'classes'
  const [courseId, setCourseId] = useState(null)
  const [quizId, setQuizId] = useState(null)
  const [assignmentNote, setAssignmentNote] = useState('')
  const [assignmentFile, setAssignmentFile] = useState(null)
  const [busyAssignment, setBusyAssignment] = useState(false)

  const coursesQuery = useApiData(() => api.get('/learning/courses'), [])
  const progressQuery = useApiData(() => api.get('/learning/progress'), [courseId])
  const announcementsQuery = useApiData(() => api.get('/learning/announcements'), [])
  const detailQuery = useApiData(() => courseId ? api.get(`/learning/courses/${courseId}`) : Promise.resolve(null), [courseId])
  const quizQuery = useApiData(() => quizId ? api.get(`/learning/quizzes/${quizId}`) : Promise.resolve(null), [quizId])
  const attemptsQuery = useApiData(() => (isWali && quizId ? api.get(`/learning/quizzes/${quizId}/attempts`) : Promise.resolve(null)), [isWali, quizId])

  if (coursesQuery.loading && !coursesQuery.data) return <LoadingState label="Memuat portal..."/>
  if (coursesQuery.error && !coursesQuery.data) return <ErrorNotice message={coursesQuery.error} onRetry={coursesQuery.reload}/>

  const courses = coursesQuery.data?.items || []
  const progressList = progressQuery.data?.items || []
  const progressByCourse = Object.fromEntries(progressList.map((item) => [item.course?.id, item.progress]))
  const announcements = announcementsQuery.data?.items || []
  const detail = detailQuery.data?.item
  const quiz = quizQuery.data?.item
  const materials = Array.isArray(detail?.materials) ? detail.materials : []
  const assignments = Array.isArray(detail?.assignments) ? detail.assignments : []
  const quizzes = Array.isArray(detail?.quizzes) ? detail.quizzes : []
  const quizQuestions = Array.isArray(quiz?.questions) ? quiz.questions : []
  const attempts = Array.isArray(attemptsQuery.data?.items) ? attemptsQuery.data.items : []

  const submitAssignment = async (event, assignmentId) => {
    event.preventDefault()
    setBusyAssignment(true)
    try {
      const form = new FormData()
      if (assignmentNote.trim()) form.append('note', assignmentNote.trim())
      if (assignmentFile) form.append('file', assignmentFile)
      await api.upload(`/learning/assignments/${assignmentId}/submissions`, form)
      notify('Jawaban tugas berhasil dikumpulkan.')
      setAssignmentNote('')
      setAssignmentFile(null)
      detailQuery.reload()
      progressQuery.reload()
    } catch (err) {
      notify(messageOf(err), 'error')
    } finally {
      setBusyAssignment(false)
    }
  }

  if (detail) return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Button variant="outline" icon={ArrowLeft} onClick={() => { setCourseId(null); setQuizId(null) }}>Kembali ke kelas</Button>
      <Badge tone="green">{CATEGORY_LABELS[detail.category] || detail.category}</Badge>
    </div>
    <PageHeader title={detail.title} description={detail.description || 'Materi, tugas, dan kuis kelas.'} badge={<Badge tone="neutral">Progres {detail.progress?.percent || 0}%</Badge>}/>
    {quiz ? <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div><h3 className="font-display text-base font-extrabold text-leaf-900">{safeText(quiz.title)}</h3><p className="mt-1 text-xs text-stone-500">{quizQuestions.length} pertanyaan · Kulas {safeText(quiz.passingScore)}</p></div>
        <Button variant="ghost" onClick={() => setQuizId(null)}>Tutup kuis</Button>
      </div>
      {isWali ? <div className="space-y-3">
        <p className="text-xs leading-6 text-stone-500">Nilai dan hasil kuis yang sudah tercatat untuk anak Anda.</p>
        {attempts.length === 0
          ? <EmptyState title="Belum ada nilai" desc="Hasil kuis belum tersedia atau belum diumumkan."/>
          : attempts.map((attempt) => <div key={attempt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 p-3">
            <p className="text-xs font-bold text-leaf-900">{attempt.student?.fullName || session.student?.fullName || 'Santri'}</p>
            <Badge tone={attempt.status === 'SELESAI' ? 'green' : 'amber'}>{safeText(attempt.score)} / {safeText(attempt.maxScore)} · {safeText(attempt.status)}</Badge>
          </div>)}
      </div> : <QuizRunner quiz={quiz} onDone={() => { detailQuery.reload(); progressQuery.reload() }}/>}
    </section> : <div className="grid gap-5 xl:grid-cols-2">
      <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-leaf-900"><FileText size={17} className="text-leaf-600"/> Materi</h3>
        <div className="mt-4 space-y-2">
          {materials.length === 0 && <EmptyState title="Belum ada materi" desc="Pengajar belum mengunggah materi pada kelas ini."/>}
          {materials.map((material) => <a key={material.id} href={`/api/learning/materials/${material.id}/file`} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl border border-stone-100 p-3 transition hover:border-leaf-200 hover:bg-leaf-50/50">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-leaf-100 text-leaf-700"><FileText size={15}/></div>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-extrabold text-leaf-900">{material.title}</p><p className="mt-0.5 text-[10px] text-stone-400">{MATERIAL_LABELS[material.type] || material.type} · {material.fileName}</p></div>
            <Download size={15} className="text-leaf-600"/>
          </a>)}
        </div>
      </section>

      <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-leaf-900"><ClipboardList size={17} className="text-leaf-600"/> Tugas</h3>
        <div className="mt-4 space-y-3">
          {assignments.length === 0 && <EmptyState title="Belum ada tugas" desc="Tugas dari pengajar akan tampil di sini."/>}
          {assignments.map((assignment) => {
            const submission = assignment.submissions?.[0]
            return <div key={assignment.id} className="rounded-xl border border-stone-100 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="text-xs font-extrabold text-leaf-900">{assignment.title}</p><p className="mt-1 text-[11px] leading-5 text-stone-500">{assignment.instructions}</p></div>
                {submission && <Badge tone={submission.status === 'GRADED' ? 'green' : 'amber'}>{submission.status === 'GRADED' ? `Nilai ${submission.score}` : submission.status}</Badge>}
              </div>
              {!isWali && (!submission || submission.status === 'REVISION_REQUESTED') && <form onSubmit={(event) => submitAssignment(event, assignment.id)} className="mt-3 flex flex-wrap items-end gap-2">
                <div className="min-w-[180px] flex-1"><Field label="Catatan jawaban"><input value={assignmentNote} onChange={(event) => setAssignmentNote(event.target.value)} className={inputClass} placeholder="Tulis jawaban atau catatan"/></Field></div>
                <div className="min-w-[180px] flex-1"><Field label="Berkas (opsional)"><input type="file" onChange={(event) => setAssignmentFile(event.target.files?.[0] || null)} className="mt-2 w-full text-[11px]"/></Field></div>
                <Button type="submit" icon={Upload} disabled={busyAssignment}>{busyAssignment ? 'Mengirim...' : 'Kumpulkan'}</Button>
              </form>}
            </div>
          })}
        </div>
      </section>
    </div>}

    {!quiz && <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-leaf-900"><Sparkles size={17} className="text-leaf-600"/> Kuis</h3>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {quizzes.length === 0 && <EmptyState title="Belum ada kuis" desc="Kuis akan muncul setelah pengajar membuatnya."/>}
        {quizzes.map((item) => <button key={item.id} onClick={() => setQuizId(item.id)} className="flex items-center justify-between gap-3 rounded-xl border border-stone-100 p-4 text-left transition hover:border-leaf-200 hover:bg-leaf-50/50">
          <div><p className="text-xs font-extrabold text-leaf-900">{item.title}</p><p className="mt-1 text-[10px] text-stone-400">{item.questionCount} soal · Kelulusan {item.passingScore}</p></div>
          {isWali ? <Badge tone="blue">Lihat nilai</Badge> : <Badge tone="green">Kerjakan</Badge>}
        </button>)}
      </div>
    </section>}
  </div>

  return <div className="space-y-6">
    <PageHeader
      title="Progres Belajar Anak"
      description={`Data belajar ${session.student?.fullName || 'santri yang terhubung'} beserta nilai yang sudah diumumkan.`}
      badge={<Badge tone="green">Terhubung database</Badge>}
    />
    {!isClasses && <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <Avatar name={session.student?.fullName || session.name} size="lg"/>
      <div className="min-w-0 flex-1">
        <p className="font-display text-base font-extrabold text-leaf-900">{safeText(session.student?.fullName || session.name, 'Pengguna')}</p>
        <p className="mt-1 text-xs text-stone-500">NIS {safeText(session.student?.nis)} · {safeText(session.branch, 'Cabang belum ditentukan')}</p>
      </div>
      <div className="rounded-xl bg-leaf-50 px-4 py-3 text-center"><p className="text-[10px] font-bold uppercase text-stone-400">Poin</p><p className="mt-1 font-display text-xl font-extrabold text-leaf-800">{session.student?.currentPoints ?? '-'}</p></div>
    </section>}

    <div className={isClasses ? 'grid gap-5' : 'grid gap-5 xl:grid-cols-[1.5fr_1fr]'}>
      <section>
        <h3 className="mb-3 font-display text-base font-extrabold text-leaf-900">Kelas saya</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {courses.length === 0 && <EmptyState title="Belum ada kelas" desc="Anda belum didaftarkan ke kelas pembelajaran."/>}
          {courses.map((course) => <CourseCard key={course.id} course={course} progress={progressByCourse[course.id]} onClick={() => { setCourseId(course.id); setQuizId(null) }}/>)}
        </div>
      </section>
      {!isClasses && <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-leaf-900"><Award size={17} className="text-leaf-600"/> Pengumuman</h3>
        <div className="mt-4 space-y-2">
          {announcements.length === 0 && <EmptyState title="Belum ada pengumuman" desc="Pengumuman pengajar akan tampil di sini."/>}
          {announcements.map((item) => <div key={item.id} className="rounded-xl border border-stone-100 p-3">
            <p className="text-xs font-extrabold text-leaf-900">{item.title}</p>
            <p className="mt-1 text-[11px] leading-5 text-stone-500">{item.content}</p>
          </div>)}
        </div>
      </section>}
    </div>
  </div>
}
