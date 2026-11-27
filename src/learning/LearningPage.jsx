// Pengelolaan E-Learning untuk Super Admin dan Admin (Ustadz/Ustadzah).
// Semua perubahan (kelas, materi, tugas, kuis, pendaftaran) melalui API.
import { useState } from 'react'
import {
  ArrowLeft, BookOpen, ClipboardList, FileUp, GraduationCap, Plus, Send, Sparkles, Users,
} from 'lucide-react'
import { api, messageOf } from '../api/client'
import { useApiData } from '../api/hooks'
import { useApp } from '../app-context'
import { safeText } from '../lib/constants'
import {
  Badge, Button, EmptyState, ErrorNotice, Field, LoadingState, Modal, PageHeader, inputClass,
} from '../ui'

const CATEGORIES = [
  ['AL_QURAN', 'Al-Qur’an'], ['TAFSIR', 'Tafsir'], ['HADITS', 'Hadits'], ['AQIDAH', 'Aqidah'],
  ['FIKIH', 'Fikih'], ['SIRAH', 'Sirah'], ['BAHASA_ARAB', 'Bahasa Arab'],
  ['BAHASA_INGGRIS', 'Bahasa Inggris'], ['PENDIDIKAN_UMUM', 'Pendidikan Umum'], ['LAINNYA', 'Lainnya'],
]
const labelOf = (key) => CATEGORIES.find(([value]) => value === key)?.[1] || key
const blankQuestion = () => ({
  prompt: '', type: 'PILIHAN_GANDA', points: 10,
  options: [{ label: '', isCorrect: true }, { label: '', isCorrect: false }],
})

export default function LearningPage() {
  const { meta, students, isSuper, notify } = useApp()
  const [courseId, setCourseId] = useState(null)
  const [tab, setTab] = useState('Materi')
  const [openModal, setOpenModal] = useState(null)
  const [form, setForm] = useState({})
  const [questions, setQuestions] = useState([blankQuestion()])
  const [reviewAssignment, setReviewAssignment] = useState(null)
  const [gradeDrafts, setGradeDrafts] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const coursesQuery = useApiData(() => api.get('/learning/courses'), [])
  const detailQuery = useApiData(() => courseId ? api.get(`/learning/courses/${courseId}`) : Promise.resolve(null), [courseId])
  const enrollmentQuery = useApiData(() => courseId && tab === 'Peserta' ? api.get(`/learning/courses/${courseId}/enrollments`) : Promise.resolve(null), [courseId, tab])
  const submissionsQuery = useApiData(() => reviewAssignment ? api.get(`/learning/assignments/${reviewAssignment.id}/submissions`) : Promise.resolve(null), [reviewAssignment?.id])
  const detail = detailQuery.data?.item

  const showModal = (name, initial = {}) => {
    setForm(initial)
    setError('')
    if (name === 'Kuis') setQuestions([blankQuestion()])
    setOpenModal(name)
  }

  const openReview = (assignment) => {
    setReviewAssignment(assignment)
    setGradeDrafts({})
    setError('')
  }

  const saveGrades = async () => {
    const entries = Object.entries(gradeDrafts).filter(([, value]) => value.score !== '' && value.score != null)
    if (entries.length === 0) {
      notify('Isi nilai minimal satu pengumpulan sebelum menyimpan.')
      return
    }
    setBusy(true)
    setError('')
    try {
      for (const [id, value] of entries) {
        await api.post(`/learning/submissions/${id}/grade`, {
          score: Number(value.score),
          feedback: value.feedback || null,
          status: value.status || 'GRADED',
        })
      }
      submissionsQuery.reload()
      detailQuery.reload()
      setReviewAssignment(null)
      notify(`${entries.length} penilaian berhasil disimpan.`)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (openModal === 'Kelas') {
        await api.post('/learning/courses', form)
        coursesQuery.reload()
      } else if (openModal === 'Materi') {
        const data = new FormData()
        data.append('title', form.title)
        data.append('type', form.type)
        if (form.description) data.append('description', form.description)
        if (form.file) data.append('file', form.file)
        await api.upload(`/learning/courses/${courseId}/materials`, data)
        detailQuery.reload()
      } else if (openModal === 'Tugas') {
        await api.post(`/learning/courses/${courseId}/assignments`, form)
        detailQuery.reload()
      } else if (openModal === 'Kuis') {
        await api.post(`/learning/courses/${courseId}/quizzes`, { ...form, questions })
        detailQuery.reload()
      } else if (openModal === 'Peserta') {
        await api.post(`/learning/courses/${courseId}/enrollments`, { studentIds: form.studentIds })
        enrollmentQuery.reload()
        coursesQuery.reload()
      } else if (openModal === 'Pengumuman') {
        await api.post('/learning/announcements', { ...form, branchId: form.branchId || null })
      }
      setOpenModal(null)
      notify(`${openModal} berhasil disimpan.`)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  if (coursesQuery.loading && !coursesQuery.data) return <LoadingState label="Memuat kelas..."/>
  if (coursesQuery.error && !coursesQuery.data) return <ErrorNotice message={coursesQuery.error} onRetry={coursesQuery.reload}/>

  const courses = coursesQuery.data?.items || []
  const branches = meta?.branches || []
  const teachers = meta?.teachers || []
  const materials = Array.isArray(detail?.materials) ? detail.materials : []
  const assignments = Array.isArray(detail?.assignments) ? detail.assignments : []
  const quizzes = Array.isArray(detail?.quizzes) ? detail.quizzes : []
  const enrollments = Array.isArray(enrollmentQuery.data?.items) ? enrollmentQuery.data.items : []

  if (detail) return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Button variant="outline" icon={ArrowLeft} onClick={() => { setCourseId(null); setTab('Materi') }}>Kembali ke daftar kelas</Button>
      <Badge tone="green">{labelOf(detail.category)}</Badge>
    </div>
    <PageHeader
      title={detail.title}
      description={detail.description || 'Kelola materi, tugas, kuis, dan peserta kelas.'}
      badge={<Badge tone="neutral">{materials.length} materi · {assignments.length} tugas · {quizzes.length} kuis</Badge>}
    />
    <div className="flex flex-wrap gap-2">
      {['Materi', 'Tugas', 'Kuis', 'Peserta'].map((item) => <button key={item} onClick={() => setTab(item)} className={`rounded-xl px-4 py-2 text-xs font-bold transition ${tab === item ? 'bg-leaf-700 text-white' : 'border border-leaf-200 bg-white text-stone-600 hover:bg-leaf-50'}`}>{item}</button>)}
    </div>

    {tab === 'Materi' && <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <div className="flex items-center justify-between gap-3"><h3 className="font-display text-base font-extrabold text-leaf-900">Materi kelas</h3><Button icon={FileUp} onClick={() => showModal('Materi', { type: 'PDF' })}>Unggah Materi</Button></div>
      <div className="mt-4 space-y-2">
        {materials.length === 0 && <EmptyState title="Belum ada materi" desc="Unggah PDF, gambar, video, atau dokumen untuk kelas ini."/>}
        {materials.map((material) => <div key={material.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-100 p-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-leaf-100 text-leaf-700"><BookOpen size={15}/></div>
          <div className="min-w-0 flex-1"><p className="text-xs font-extrabold text-leaf-900">{material.title}</p><p className="mt-1 text-[10px] text-stone-400">{material.type} · {material.fileName}</p></div>
          <a href={`/api/learning/materials/${material.id}/file`} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-leaf-700 hover:underline">Buka</a>
        </div>)}
      </div>
    </section>}

    {tab === 'Tugas' && <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <div className="flex items-center justify-between gap-3"><h3 className="font-display text-base font-extrabold text-leaf-900">Tugas kelas</h3><Button icon={ClipboardList} onClick={() => showModal('Tugas', { maxScore: 100, status: 'AKTIF' })}>Buat Tugas</Button></div>
      <div className="mt-4 space-y-2">
        {assignments.length === 0 && <EmptyState title="Belum ada tugas" desc="Buat tugas agar santri dapat mengumpulkan jawaban."/>}
        {assignments.map((assignment) => <div key={assignment.id} className="rounded-xl border border-stone-100 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-extrabold text-leaf-900">{assignment.title}</p><p className="mt-1 text-[11px] leading-5 text-stone-500">{assignment.instructions}</p></div><Badge tone="neutral">Maks {assignment.maxScore}</Badge></div>
          <button type="button" onClick={() => openReview(assignment)} className="mt-2 inline-block text-[11px] font-bold text-leaf-700 hover:underline">Lihat pengumpulan ({assignment._count?.submissions || 0}) →</button>
        </div>)}
      </div>
    </section>}

    {tab === 'Kuis' && <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <div className="flex items-center justify-between gap-3"><h3 className="font-display text-base font-extrabold text-leaf-900">Kuis kelas</h3><Button icon={Sparkles} onClick={() => showModal('Kuis', { timeLimitMinutes: 15, passingScore: 70 })}>Buat Kuis</Button></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {quizzes.length === 0 && <EmptyState title="Belum ada kuis" desc="Buat kuis dengan pertanyaan dan kunci jawaban; kunci tidak dikirim ke santri."/>}
        {quizzes.map((quiz) => <div key={quiz.id} className="rounded-xl border border-stone-100 p-4"><p className="text-xs font-extrabold text-leaf-900">{quiz.title}</p><p className="mt-1 text-[10px] text-stone-400">{quiz.questionCount} soal · Kelulusan {quiz.passingScore}</p></div>)}
      </div>
    </section>}

    {tab === 'Peserta' && <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <div className="flex items-center justify-between gap-3"><h3 className="font-display text-base font-extrabold text-leaf-900">Santri terdaftar</h3><Button icon={Users} onClick={() => showModal('Peserta', { studentIds: [] })}>Tambah Peserta</Button></div>
      <div className="mt-4 space-y-2">
        {enrollments.length === 0 && <EmptyState title="Belum ada peserta" desc="Daftarkan santri agar mereka dapat mengakses kelas."/>}
        {enrollments.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-stone-100 p-3 text-xs"><span className="font-extrabold text-leaf-900">{safeText(item.student?.fullName)}</span><span className="text-stone-400">{safeText(item.student?.nis)}</span><Badge tone={item.status === 'AKTIF' ? 'green' : 'neutral'}>{safeText(item.status)}</Badge></div>)}
      </div>
    </section>}

    {openModal && <Modal
      title={`Tambah ${openModal}`}
      subtitle="Disimpan langsung ke database melalui API."
      icon={GraduationCap}
      onClose={() => setOpenModal(null)}
      onSubmit={submit}
      footer={<><Button variant="outline" onClick={() => setOpenModal(null)} disabled={busy}>Batal</Button><Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</Button></>}
    >
      {error && <ErrorNotice message={error}/>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {openModal === 'Materi' && <>
          <Field label="Judul materi" required><input required value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} className={inputClass}/></Field>
          <Field label="Jenis" required><select value={form.type || 'PDF'} onChange={(event) => setForm({ ...form, type: event.target.value })} className={inputClass}>{['PDF', 'VIDEO', 'GAMBAR', 'TEKS', 'TAUTAN'].map((type) => <option key={type}>{type}</option>)}</select></Field>
          <Field label="Berkas" required className="sm:col-span-2"><input required type="file" onChange={(event) => setForm({ ...form, file: event.target.files?.[0] })} className="mt-2 w-full text-xs"/></Field>
          <Field label="Deskripsi" className="sm:col-span-2"><textarea value={form.description || ''} onChange={(event) => setForm({ ...form, description: event.target.value })} className={inputClass} rows={3}/></Field>
        </>}
        {openModal === 'Tugas' && <>
          <Field label="Judul tugas" required><input required value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} className={inputClass}/></Field>
          <Field label="Nilai maksimal"><input type="number" min="1" value={form.maxScore ?? 100} onChange={(event) => setForm({ ...form, maxScore: Number(event.target.value) })} className={inputClass}/></Field>
          <Field label="Instruksi" required className="sm:col-span-2"><textarea required rows={4} value={form.instructions || ''} onChange={(event) => setForm({ ...form, instructions: event.target.value })} className={inputClass}/></Field>
        </>}
        {openModal === 'Kuis' && <>
          <Field label="Judul kuis" required><input required value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} className={inputClass}/></Field>
          <Field label="Nilai kelulusan"><input type="number" min="0" max="100" value={form.passingScore ?? 70} onChange={(event) => setForm({ ...form, passingScore: Number(event.target.value) })} className={inputClass}/></Field>
          <div className="sm:col-span-2 space-y-3">
            {questions.map((question, index) => <div key={index} className="rounded-xl border border-leaf-100 bg-leaf-50/40 p-3">
              <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-extrabold text-leaf-800">Pertanyaan {index + 1}</p>{questions.length > 1 && <button type="button" onClick={() => setQuestions(questions.filter((_, i) => i !== index))} className="text-[10px] font-bold text-rose-600">Hapus</button>}</div>
              <input required placeholder="Tulis pertanyaan" value={question.prompt} onChange={(event) => setQuestions(questions.map((q, i) => i === index ? { ...q, prompt: event.target.value } : q))} className={`${inputClass} mt-2`}/>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {question.options.map((option, optionIndex) => <div key={optionIndex} className="flex items-center gap-2">
                  <input required placeholder={`Opsi ${optionIndex + 1}`} value={option.label} onChange={(event) => setQuestions(questions.map((q, i) => i === index ? { ...q, options: q.options.map((o, j) => j === optionIndex ? { ...o, label: event.target.value } : o) } : q))} className={inputClass}/>
                  <label className="flex shrink-0 items-center gap-1 text-[10px] font-bold text-leaf-700"><input type="radio" name={`correct-${index}`} checked={option.isCorrect} onChange={() => setQuestions(questions.map((q, i) => i === index ? { ...q, options: q.options.map((o, j) => ({ ...o, isCorrect: j === optionIndex })) } : q))} className="accent-leaf-700"/> Benar</label>
                </div>)}
              </div>
            </div>)}
            <Button type="button" variant="outline" icon={Plus} onClick={() => setQuestions([...questions, blankQuestion()])}>Tambah Pertanyaan</Button>
          </div>
        </>}
        {openModal === 'Peserta' && <Field label="Pilih santri" className="sm:col-span-2">
          <select multiple value={form.studentIds || []} onChange={(event) => setForm({ ...form, studentIds: Array.from(event.target.selectedOptions).map((option) => option.value) })} className={`${inputClass} h-56`}>
            {students.map((student) => <option key={student.id} value={student.id}>{student.nis} · {student.fullName}</option>)}
          </select>
        </Field>}
      </div>
    </Modal>}
  </div>

  return <div className="space-y-5">
    <PageHeader
      title="Kelas Belajar"
      description="Buat kelas E-Learning, unggah materi, susun tugas dan kuis, serta daftarkan santri."
      icon={BookOpen}
      badge={<Badge tone="green">{courses.length} kelas</Badge>}
      actions={<>
        <Button variant="outline" icon={Send} onClick={() => showModal('Pengumuman', {})} >Pengumuman</Button>
        <Button icon={Plus} onClick={() => showModal('Kelas', { category: 'AL_QURAN', status: 'AKTIF' })}>Buat Kelas</Button>
      </>}
    />
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {courses.length === 0 && <EmptyState title="Belum ada kelas" desc="Buat kelas pertama untuk mulai mengelola pembelajaran."/>}
      {courses.map((course) => <button key={course.id} onClick={() => setCourseId(course.id)} className="rounded-2xl border border-[#e0e9de] bg-white p-5 text-left shadow-soft transition hover:border-leaf-300">
        <div className="flex items-center justify-between gap-2"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-leaf-100 text-leaf-700"><BookOpen size={18}/></div><Badge tone={course.status === 'AKTIF' ? 'green' : 'neutral'}>{labelOf(course.category)}</Badge></div>
        <p className="mt-4 font-display text-sm font-extrabold text-leaf-900">{course.title}</p>
        <p className="mt-1 text-[11px] text-stone-500">{course.teacher?.name || '-'} · {course._count?.enrollments || 0} peserta</p>
      </button>)}
    </div>

    {openModal === 'Kelas' && <Modal
      title="Buat Kelas" subtitle="Kelas baru langsung tersedia untuk pendaftaran santri." icon={BookOpen}
      onClose={() => setOpenModal(null)} onSubmit={submit}
      footer={<><Button variant="outline" onClick={() => setOpenModal(null)} disabled={busy}>Batal</Button><Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</Button></>}
    >
      {error && <ErrorNotice message={error}/>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Judul kelas" required><input required value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} className={inputClass}/></Field>
        <Field label="Kategori" required><select value={form.category || 'AL_QURAN'} onChange={(event) => setForm({ ...form, category: event.target.value })} className={inputClass}>{CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        {isSuper && <Field label="Cabang"><select value={form.branchId || ''} onChange={(event) => setForm({ ...form, branchId: event.target.value || undefined })} className={inputClass}><option value="">Semua cabang</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>}
        <Field label="Pengajar"><select value={form.teacherId || ''} onChange={(event) => setForm({ ...form, teacherId: event.target.value || undefined })} className={inputClass}><option value="Default">Akun saya</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></Field>
        <Field label="Deskripsi" className="sm:col-span-2"><textarea rows={3} value={form.description || ''} onChange={(event) => setForm({ ...form, description: event.target.value })} className={inputClass}/></Field>
      </div>
    </Modal>}
    {openModal === 'Pengumuman' && <Modal
      title="Buat Pengumuman" subtitle="Pengumuman tampil pada portal santri cabang terkait." icon={Send}
      onClose={() => setOpenModal(null)} onSubmit={submit}
      footer={<><Button variant="outline" onClick={() => setOpenModal(null)} disabled={busy}>Batal</Button><Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</Button></>}
    >
      {error && <ErrorNotice message={error}/>}
      <div className="mt-4 space-y-4">
        <Field label="Judul" required><input required value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} className={inputClass}/></Field>
        <Field label="Isi pengumuman" required><textarea required rows={4} value={form.content || ''} onChange={(event) => setForm({ ...form, content: event.target.value })} className={inputClass}/></Field>
        {isSuper && <Field label="Cabang"><select value={form.branchId || ''} onChange={(event) => setForm({ ...form, branchId: event.target.value || undefined })} className={inputClass}><option value="">Semua cabang</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>}
      </div>
    </Modal>}

    {reviewAssignment && <Modal
      title={`Pengumpulan: ${reviewAssignment.title}`}
      subtitle="Nilai jawaban santri. Kunci tidak dikirimkan ke portal santri."
      icon={ClipboardList}
      size="xl"
      onClose={() => setReviewAssignment(null)}
      footer={<><Button variant="outline" onClick={() => setReviewAssignment(null)} disabled={busy}>Tutup</Button><Button onClick={saveGrades} disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Penilaian'}</Button></>}
    >
      {error && <ErrorNotice message={error}/>}
      {submissionsQuery.loading && <LoadingState label="Memuat pengumpulan..."/>}
      {!submissionsQuery.loading && (submissionsQuery.data?.items || []).length === 0 && <div className="mt-4"><EmptyState title="Belum ada pengumpulan" desc="Jawaban santri akan muncul di sini setelah dikumpulkan."/></div>}
      <div className="mt-4 space-y-3">
        {(submissionsQuery.data?.items || []).map((item) => {
          const draft = gradeDrafts[item.id] || { score: item.score ?? '', feedback: item.feedback || '', status: item.status === 'GRADED' ? 'GRADED' : 'REVISION_REQUESTED' }
          const update = (patch) => setGradeDrafts({ ...gradeDrafts, [item.id]: { ...draft, ...patch } })
          return <div key={item.id} className="rounded-2xl border border-stone-100 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="text-xs font-extrabold text-leaf-900">{item.student?.fullName}</p><p className="text-[10px] text-stone-400">{item.student?.nis} · dikumpulkan {item.submittedAt ? new Date(item.submittedAt).toLocaleDateString('id-ID') : '-'}</p></div>
              <div className="flex items-center gap-2"><Badge tone={item.status === 'GRADED' ? 'green' : 'neutral'}>{item.status}</Badge>{item.fileName && <a href={`/api/learning/submissions/${item.id}/file`} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-leaf-700 hover:underline">Buka berkas</a>}</div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-[120px,1fr,180px]">
              <Field label={`Nilai (maks ${reviewAssignment.maxScore})`}><input type="number" min="0" max={reviewAssignment.maxScore} value={draft.score} onChange={(event) => update({ score: event.target.value })} className={inputClass}/></Field>
              <Field label="Catatan"><input value={draft.feedback} onChange={(event) => update({ feedback: event.target.value })} className={inputClass} placeholder="Opsional"/></Field>
              <Field label="Status"><select value={draft.status} onChange={(event) => update({ status: event.target.value })} className={inputClass}><option value="GRADED">Dinilai</option><option value="REVISION_REQUESTED">Perlu revisi</option></select></Field>
            </div>
          </div>
        })}
      </div>
    </Modal>}
  </div>
}
