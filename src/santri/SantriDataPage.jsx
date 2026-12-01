// Data Santri berbasis API backend. Kategori dipilih lebih dulu, tabel tidak
// pernah menggabungkan Ikhwan/Akhwat/Belum Ditentukan. Mutasi data hanya tersedia
// untuk SUPER_ADMIN; backend tetap memvalidasi hak akses secara mandiri.
import { useEffect, useMemo, useState } from 'react'
import {
  Copy, Eye, Pencil, Plus, RotateCcw, UserX, Users,
} from 'lucide-react'
import { api, messageOf } from '../api/client'
import { useApiData, useDebounced } from '../api/hooks'
import { useApp } from '../app-context'
import { genderTone, pointTone, safeText, statusTone } from '../lib/constants'
import {
  Avatar, Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Field,
  FilterSelect, LoadingState, Modal, PageHeader, Pagination, SearchInput, inputClass,
} from '../ui'
import SantriExcelTools from '../pages/SantriExcelApi'

const TABS = [
  { label: 'Ikhwan', value: 'IKHWAN' },
  { label: 'Akhwat', value: 'AKHWAT' },
  { label: 'Belum Ditentukan', value: 'Belum Ditentukan' },
]
const TAB_BY_LABEL = Object.fromEntries(TABS.map((tab) => [tab.label, tab.value]))
const STATUS_OPTIONS = ['Aktif', 'Perlu perhatian', 'Nonaktif']
const PAGE_SIZE = 10

const emptyForm = (gender) => ({
  fullName: '', nis: '', gender: gender === 'Ikhwan' ? 'IKHWAN' : gender === 'Akhwat' ? 'AKHWAT' : '',
  branchId: '', dormitoryId: '', birthDate: '', address: '', status: 'Aktif',
})

const formFromStudent = (student) => ({
  fullName: student.name || '',
  nis: student.nis || '',
  gender: student.genderRaw || '',
  branchId: student.branchId || '',
  dormitoryId: student.dormitoryId || '',
  birthDate: student.birthDate || '',
  address: student.address || '',
  status: student.status || 'Aktif',
})

const notify = (message, tone = 'success') => window.dispatchEvent(new CustomEvent('resource:notify', { detail: { message, tone } }))

export default function SantriDataPage({ selected, setGenderFilter }) {
  const { meta, isSuper, isAdmin } = useApp()
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search, 350)
  const [status, setStatus] = useState('Semua')
  const [branchId, setBranchId] = useState('')
  const [dormitoryId, setDormitoryId] = useState('')
  const [page, setPage] = useState(1)
  const [detail, setDetail] = useState(null)
  const [detailExtras, setDetailExtras] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [editor, setEditor] = useState(null)
  const [form, setForm] = useState(() => emptyForm(selected))
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [guardianCreated, setGuardianCreated] = useState(null)

  const gender = TAB_BY_LABEL[selected] || 'Belum Ditentukan'
  const branches = Array.isArray(meta?.branches) ? meta.branches : []
  const dormitories = Array.isArray(meta?.dormitories) ? meta.dormitories : []
  const visibleDormitories = branchId ? dormitories.filter((dorm) => dorm.branchId === branchId) : dormitories

  const query = useMemo(() => ({
    page,
    pageSize: PAGE_SIZE,
    gender,
    search: debouncedSearch || undefined,
    status: status === 'Semua' ? undefined : status,
    branchId: branchId || undefined,
    dormitoryId: dormitoryId || undefined,
  }), [page, gender, debouncedSearch, status, branchId, dormitoryId])

  const { data, loading, error, reload } = useApiData(() => api.get('/students', query), [JSON.stringify(query)])
  const summaryState = useApiData(() => api.get('/students/summary'), [])

  useEffect(() => { setPage(1) }, [gender, debouncedSearch, status, branchId, dormitoryId])
  useEffect(() => {
    window.addEventListener('resource:changed', reload)
    return () => window.removeEventListener('resource:changed', reload)
  }, [reload])

  const items = Array.isArray(data?.items) ? data.items : []
  const total = data?.total ?? 0
  const pageCount = data?.pageCount ?? 1
  const summary = summaryState.data || {}
  const canManage = isSuper

  const afterChange = async (message) => {
    await Promise.all([reload(), summaryState.reload()])
    notify(message)
  }

  const copyCredential = async (label, value) => {
    try {
      await navigator.clipboard.writeText(String(value))
      notify(`${label} berhasil disalin.`)
    } catch {
      notify(`Salin ${label} gagal. Silakan salin manual.`, 'error')
    }
  }

  const openDetail = async (student) => {
    setDetail(student)
    setDetailExtras(null)
    setDetailLoading(true)
    try {
      const result = await api.get(`/students/${student.id}`)
      setDetail(result.item)
      setDetailExtras(result)
    } catch (err) {
      setDetail(null)
      notify(messageOf(err), 'error')
    } finally {
      setDetailLoading(false)
    }
  }

  const openCreate = () => {
    setEditor({ mode: 'create' })
    setForm(emptyForm(selected))
    setFormError('')
  }

  const openEdit = (student) => {
    setEditor({ mode: 'edit', id: student.id })
    setForm(formFromStudent(student))
    setFormError('')
  }

  const closeEditor = () => { setEditor(null); setFormError('') }

  const submitEditor = async (event) => {
    event.preventDefault()
    if (!canManage || !editor) return
    setFormError('')
    if (!form.fullName.trim()) {
      setFormError('Nama lengkap wajib diisi.')
      return
    }
    if (form.dormitoryId && form.branchId) {
      const dorm = dormitories.find((item) => item.id === form.dormitoryId)
      if (dorm && dorm.branchId !== form.branchId) {
        setFormError('Asrama yang dipilih tidak berada pada cabang yang dipilih.')
        return
      }
    }
    setBusy(true)
    try {
      const payload = {
        fullName: form.fullName.trim(),
        gender: form.gender || null,
        branchId: form.branchId || null,
        dormitoryId: form.dormitoryId || null,
        birthDate: form.birthDate || null,
        address: form.address || null,
        status: form.status,
      }
      let provisioning = null
      if (editor.mode === 'create') {
        if (form.nis.trim()) payload.nis = form.nis.trim()
        const result = await api.post('/students', payload)
        provisioning = result.guardian
      } else {
        await api.patch(`/students/${editor.id}`, payload)
      }
      closeEditor()
      if (provisioning) {
        setGuardianCreated({ ...provisioning, studentName: form.fullName.trim() })
      }
      await afterChange(editor.mode === 'create'
        ? 'Data santri berhasil ditambahkan dan akun Wali Murid berhasil dibuat.'
        : 'Data santri berhasil diperbarui.')
    } catch (err) {
      setFormError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const runConfirm = async () => {
    if (!confirm || !canManage) return
    setBusy(true)
    try {
      if (confirm.type === 'deactivate') await api.del(`/students/${confirm.student.id}`)
      else await api.patch(`/students/${confirm.student.id}`, { status: 'Aktif' })
      setConfirm(null)
      await afterChange(confirm.type === 'deactivate' ? 'Santri dinonaktifkan (data tetap tersimpan).' : 'Santri berhasil diaktifkan kembali.')
    } catch (err) {
      notify(messageOf(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  const resetFilters = () => {
    setSearch('')
    setStatus('Semua')
    setBranchId('')
    setDormitoryId('')
    setPage(1)
  }

  const exportQuery = { ...query, page: undefined, pageSize: undefined }
  const tabCount = (value) => ({
    IKHWAN: summary.ikhwan, AKHWAT: summary.akhwat, 'Belum Ditentukan': summary.belumDitentukan,
  })[value]

  return <div className="space-y-5">
    <PageHeader
      title="Data Santri"
      description="Data santri yang tersimpan di backend. Pilih kategori, lalu kelola profil dan penempatan tanpa mencampur Ikhwan dan Akhwat."
      badge={<Badge tone="leaf">{total} santri pada kategori ini</Badge>}
      actions={<>
        {canManage && <SantriExcelTools query={exportQuery} selected={selected}/>}
        {canManage && <Button icon={Plus} onClick={openCreate}>Tambah Santri</Button>}
        {isAdmin && !isSuper && <Badge tone="blue">Akses hanya cabang yang ditugaskan</Badge>}
      </>}
    />

    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Kategori santri">
      {TABS.map((tab) => {
        const active = tab.label === selected
        return <button
          key={tab.label}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => setGenderFilter(tab.label)}
          className={`rounded-xl border px-4 py-2.5 text-xs font-bold transition ${active ? 'border-leaf-700 bg-leaf-700 text-white' : 'border-leaf-200 bg-white text-leaf-700 hover:bg-leaf-50'}`}
        >
          {tab.label}
          {tabCount(tab.value) != null && <span className={`ml-2 rounded-full px-1.5 py-0.5 text-[10px] ${active ? 'bg-white/20 text-white' : 'bg-leaf-100 text-leaf-700'}`}>{tabCount(tab.value)}</span>}
        </button>
      })}
    </div>

    <section className="overflow-hidden rounded-2xl border border-[#e0e9de] bg-white shadow-soft">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-stone-100 p-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Cari nama atau NIS..."/>
        <FilterSelect icon={Users} label="Status" value={status} onChange={setStatus} options={['Semua', ...STATUS_OPTIONS]} ariaLabel="Filter status"/>
        <FilterSelect label="Cabang" value={branchId} onChange={(value) => setBranchId(value)} options={[{ value: '', label: 'Semua cabang' }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]} ariaLabel="Filter cabang"/>
        <FilterSelect label="Asrama" value={dormitoryId} onChange={(value) => setDormitoryId(value)} options={[{ value: '', label: 'Semua asrama' }, ...visibleDormitories.map((dorm) => ({ value: dorm.id, label: dorm.name }))]} ariaLabel="Filter asrama"/>
        {(search || status !== 'Semua' || branchId || dormitoryId) && <Button variant="ghost" icon={RotateCcw} onClick={resetFilters}>Reset filter</Button>}
      </div>

      {error && <div className="px-4 pt-4"><ErrorNotice message={error} onRetry={reload}/></div>}
      {loading && !data ? <LoadingState label="Memuat data santri..."/> : <>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left">
            <thead className="bg-leaf-50/70">
              <tr>
                {['NIS', 'Nama Santri', 'Kategori', 'Cabang', 'Asrama', 'Poin', 'Status', 'Aksi'].map((label) => <th key={label} className="px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-stone-400">{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {items.map((student) => <tr key={student.id} className="border-t border-stone-100 transition hover:bg-leaf-50/40">
                <td className="px-5 py-3.5 text-xs font-bold tabular-nums text-leaf-800">{student.nis}</td>
                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={student.name} tone={genderTone(student.gender)} size="sm"/>
                    <div className="min-w-0"><p className="truncate text-xs font-extrabold text-leaf-900">{student.name}</p><p className="text-[10px] text-stone-400">{student.birthDate || 'Tanggal lahir belum diisi'}</p></div>
                  </div>
                </td>
                <td className="px-5 py-3.5"><Badge tone={genderTone(student.gender)}>{student.gender || 'Belum Ditentukan'}</Badge></td>
                <td className="px-5 py-3.5 text-xs text-stone-600">{student.branch}</td>
                <td className="px-5 py-3.5 text-xs text-stone-600">{student.dorm}</td>
                <td className="px-5 py-3.5"><Badge tone={pointTone(student.points)}>{student.points}</Badge></td>
                <td className="px-5 py-3.5"><Badge tone={statusTone(student.status)}>{student.status}</Badge></td>
                <td className="px-5 py-3.5">
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => openDetail(student)} className="rounded-lg border border-leaf-200 px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50">Detail</button>
                    {canManage && <>
                      <button type="button" onClick={() => openEdit(student)} aria-label={`Ubah ${student.name}`} className="rounded-lg border border-leaf-200 p-1.5 text-leaf-700 hover:bg-leaf-50"><Pencil size={13}/></button>
                      {student.statusRaw !== 'AKTIF'
                        ? <button type="button" onClick={() => setConfirm({ type: 'activate', student })} aria-label={`Aktifkan ${student.name}`} className="rounded-lg border border-emerald-200 p-1.5 text-emerald-700 hover:bg-emerald-50"><RotateCcw size={13}/></button>
                        : <button type="button" onClick={() => setConfirm({ type: 'deactivate', student })} aria-label={`Nonaktifkan ${student.name}`} className="rounded-lg border border-rose-200 p-1.5 text-rose-700 hover:bg-rose-50"><UserX size={13}/></button>}
                    </>}
                  </div>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>
        {items.length === 0 && <EmptyState title="Belum ada santri pada kategori ini" desc="Ubah filter, pindah kategori, atau tambah data santri (Super Admin)."/>}
        <div className="border-t border-stone-100 px-5 py-3 text-[11px] text-stone-400">Menampilkan {items.length} dari {total} santri · Sumber: API backend</div>
        <Pagination page={data?.page || 1} pageCount={pageCount} onChange={setPage}/>
      </>}
    </section>

    {/* Detail santri */}
    {detail && <Modal
      title={detailLoading ? 'Memuat detail...' : detail.name}
      subtitle={detailLoading ? 'Mengambil data dari backend.' : `${detail.nis} · ${detail.gender || 'Belum Ditentukan'} · ${detail.branch}`}
      icon={Eye}
      onClose={() => { setDetail(null); setDetailExtras(null) }}
      footer={<Button variant="outline" onClick={() => { setDetail(null); setDetailExtras(null) }}>Tutup</Button>}
    >
      {detailLoading ? <div className="mt-5"><LoadingState label="Memuat detail santri..."/></div> : <div className="mt-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ['NIS', detail.nis], ['Kategori', detail.gender || 'Belum Ditentukan'], ['Cabang', detail.branch],
            ['Asrama', detail.dorm], ['Tanggal lahir', detail.birthDate || '-'], ['Status', detail.status],
            ['Poin saat ini', detail.currentPoints], ['Wali terdaftar', detail.guardianCount ?? '-'],
          ].map(([label, value]) => <div key={label} className="rounded-xl border border-stone-100 bg-leaf-50/40 px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-stone-400">{label}</p>
            <p className="mt-1 text-xs font-extrabold text-leaf-900">{value}</p>
          </div>)}
        </div>
        {detail.address && <div className="rounded-xl border border-stone-100 px-3 py-2.5"><p className="text-[10px] font-bold uppercase tracking-wide text-stone-400">Alamat</p><p className="mt-1 text-xs text-stone-600">{detail.address}</p></div>}
        {detailExtras?.pointThreshold && <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-[11px] text-amber-800">Ambang poin saat ini: {detailExtras.pointThreshold.name || detailExtras.pointThreshold.label || JSON.stringify(detailExtras.pointThreshold)}</p>}
        {detailExtras?.transactions?.length > 0 && <div>
          <p className="text-[11px] font-extrabold text-leaf-800">Mutasi poin terbaru</p>
          <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
            {detailExtras.transactions.slice(0, 5).map((item) => <p key={item.id} className="flex justify-between gap-3 rounded-lg bg-stone-50 px-3 py-2 text-[11px] text-stone-600"><span className="truncate">{item.description || item.typeLabel}</span><span className="font-bold">{item.points > 0 ? '+' : ''}{item.points}</span></p>)}
          </div>
        </div>}
        <p className="text-[10px] text-stone-400">Detail diambil dari endpoint /students/:id. Data wali murid hanya tersedia sesuai hak akses backend.</p>
      </div>}
    </Modal>}

    {/* Form tambah/ubah santri — hanya SUPER_ADMIN */}
    {editor && canManage && <Modal
      title={editor.mode === 'create' ? 'Tambah Santri' : 'Ubah Data Santri'}
      subtitle="Kategori kosong berarti Belum Ditentukan. NIS tidak dapat diubah setelah santri dibuat."
      icon={Users}
      onClose={closeEditor}
      onSubmit={submitEditor}
      footer={<>
        <Button variant="outline" onClick={closeEditor} disabled={busy}>Batal</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</Button>
      </>}
    >
      {formError && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{formError}</div>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Nama lengkap" required><input required value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} className={inputClass} placeholder="Nama santri"/></Field>
        <Field label="NIS"><input value={form.nis} disabled={editor.mode === 'edit'} onChange={(event) => setForm({ ...form, nis: event.target.value })} className={inputClass} placeholder="Kosongkan untuk otomatis"/></Field>
        <Field label="Kategori"><select value={form.gender} onChange={(event) => setForm({ ...form, gender: event.target.value })} className={inputClass}>
          <option value="">Belum Ditentukan</option><option value="IKHWAN">Ikhwan</option><option value="AKHWAT">Akhwat</option>
        </select></Field>
        <Field label="Status"><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })} className={inputClass}>
          {STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
        </select></Field>
        <Field label="Cabang"><select value={form.branchId} onChange={(event) => setForm({ ...form, branchId: event.target.value, dormitoryId: '' })} className={inputClass}>
          <option value="">Belum Ditentukan</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </select></Field>
        <Field label="Asrama"><select value={form.dormitoryId} onChange={(event) => setForm({ ...form, dormitoryId: event.target.value })} className={inputClass}>
          <option value="">Belum Ditentukan</option>{visibleDormitories.map((dorm) => <option key={dorm.id} value={dorm.id}>{dorm.name}</option>)}
        </select></Field>
        <Field label="Tanggal lahir"><input type="date" value={form.birthDate} onChange={(event) => setForm({ ...form, birthDate: event.target.value })} className={inputClass}/></Field>
        <Field label="Alamat" className="sm:col-span-2"><textarea rows={3} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} className={inputClass} placeholder="Alamat santri"/></Field>
      </div>
      <p className="mt-4 rounded-xl bg-leaf-50 px-3 py-2.5 text-[11px] leading-5 text-stone-500">Perubahan kategori, cabang, dan status dicatat pada audit log oleh backend.</p>
    </Modal>}

    {/* Akun Wali Murid otomatis — kredensial hanya tampil sekali saat provisioning */}
    {guardianCreated && <Modal
      title="Akun Wali Murid Berhasil Dibuat"
      subtitle="Data santri berhasil ditambahkan dan akun Wali Murid berhasil dibuat."
      icon={Users}
      onClose={() => setGuardianCreated(null)}
      footer={<>
        <Button variant="outline" onClick={() => setGuardianCreated(null)}>Tutup</Button>
        <Button icon={Copy} onClick={() => copyCredential('Password', guardianCreated.temporaryPassword)}>Salin Password</Button>
      </>}
    >
      <div className="mt-5 space-y-3">
        <div className="rounded-xl border border-leaf-200 bg-leaf-50/60 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Santri terkait</p>
          <p className="mt-1 text-xs font-extrabold text-leaf-900">{safeText(guardianCreated.studentName)} · NIS {safeText(guardianCreated.username)}</p>
        </div>
        {[
          ['Username Wali Murid', guardianCreated.username],
          ['Password awal sementara', guardianCreated.temporaryPassword],
        ].map(([label, value]) => <div key={label} className="flex items-center justify-between gap-3 rounded-xl border border-[#e0e9de] bg-white p-3">
          <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">{label}</p><p className="mt-1 truncate font-extrabold text-leaf-900">{safeText(value)}</p></div>
          <button onClick={() => copyCredential(label, value)} className="flex items-center gap-1 rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50"><Copy size={13}/> Salin</button>
        </div>)}
      </div>
      <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-5 text-amber-800">
        Password sementara sama dengan NIS. Wali wajib menggantinya pada login pertama dan belum dapat membuka dashboard sebelum password diganti.
      </p>
    </Modal>}

    {confirm && canManage && <ConfirmDialog
      title={confirm.type === 'deactivate' ? 'Nonaktifkan santri?' : 'Aktifkan santri?'}
      description={confirm.type === 'deactivate'
        ? `${confirm.student.name} akan ditandai Nonaktif. Data tidak dihapus dan dapat diaktifkan kembali.`
        : `${confirm.student.name} akan dikembalikan ke status Aktif.`}
      confirmLabel={confirm.type === 'deactivate' ? 'Nonaktifkan' : 'Aktifkan'}
      tone={confirm.type === 'deactivate' ? 'danger' : 'info'}
      busy={busy}
      onConfirm={runConfirm}
      onClose={() => setConfirm(null)}
    />}
  </div>
}
