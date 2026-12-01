import { useMemo, useState } from 'react'
import {
  Building2, Copy, Eye, KeyRound, Pencil, Plus, RefreshCw, ShieldCheck, UserCog,
  UsersRound, Wrench,
} from 'lucide-react'
import {
  Badge, Button, EmptyState, ErrorNotice, Field, FilterSelect, LoadingState,
  Modal, PageHeader, SearchInput, inputClass,
} from '../ui'
import { api, messageOf } from '../api/client'
import { useApiData } from '../api/hooks'
import { useApp } from '../app-context'
import { formatDateTimeID, roleLabel, safeText, statusTone } from '../lib/constants'

const TABS = [
  { key: 'SUPER_ADMIN', label: 'Super Admin', icon: ShieldCheck },
  { key: 'ADMIN', label: 'Admin Cabang (Ustadz/Ustadzah)', icon: UserCog },
  { key: 'WALI_MURID', label: 'Wali Murid', icon: UsersRound },
]

const SEARCH_KEYS = {
  SUPER_ADMIN: ['username', 'displayName', 'name'],
  ADMIN: ['username', 'displayName', 'name', 'branch'],
  WALI_MURID: ['username', 'displayName', 'name', 'studentName', 'studentNis', 'studentBranch', 'studentDormitory'],
}

const USERNAME_PATTERN = /^[A-Za-z0-9._-]+$/

const columnsFor = (tab) => {
  const role = { key: 'roleLabel', label: 'Role', render: (row) => <Badge tone="neutral">{safeText(row.roleLabel)}</Badge> }
  const status = { key: 'status', label: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{safeText(row.statusLabel)}</Badge> }
  const login = { key: 'lastLoginAt', label: 'Login terakhir', render: (row) => formatDateTimeID(row.lastLoginAt) }
  const identity = {
    key: 'displayName', label: 'Nama Tampilan',
    render: (row) => <div className="min-w-0">
      <p className="font-extrabold text-leaf-900">{safeText(row.displayName || row.name, '-')}</p>
      <p className="mt-0.5 truncate text-[10px] text-stone-400">
        {tab === 'WALI_MURID' ? 'Login/NIS: ' : 'Login: '}{safeText(row.username, '-')}
      </p>
    </div>,
  }
  if (tab === 'SUPER_ADMIN') return [identity, role, status, login]
  if (tab === 'ADMIN') return [identity, role, { key: 'branch', label: 'Cabang' }, status, login]
  return [
    identity,
    { key: 'studentName', label: 'Nama santri terkait', render: (row) => <div>
      <p className="font-bold text-leaf-900">{safeText(row.studentName)}</p>
      <p className="mt-0.5 text-[10px] text-stone-400">NIS {safeText(row.studentNis)}</p>
    </div> },
    { key: 'studentBranch', label: 'Cabang santri' },
    { key: 'studentDormitory', label: 'Asrama' },
    { key: 'studentGenderLabel', label: 'Kategori' },
    { key: 'mustChangePassword', label: 'Wajib ganti sandi', render: (row) => <Badge tone={row.mustChangePassword ? 'amber' : 'green'}>{row.mustChangePassword ? 'Ya' : 'Tidak'}</Badge> },
    status,
    login,
  ]
}

const emptyForm = (role = 'SUPER_ADMIN') => ({ displayName: '', username: '', password: '', role, branchId: '' })
const emptyEditForm = (row) => ({
  displayName: row.displayName || row.name || '',
  username: row.username || '',
  password: '',
  role: row.role,
  branchId: row.branchId || '',
})

export default function PenggunaPage() {
  const { meta, notify, navigate } = useApp()
  const branches = meta?.branches || []
  const [tab, setTab] = useState('SUPER_ADMIN')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('Semua')
  const [branchFilter, setBranchFilter] = useState('Semua')
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState(emptyForm())
  const [formError, setFormError] = useState('')
  const [editTarget, setEditTarget] = useState(null)
  const [editForm, setEditForm] = useState(emptyEditForm({ role: 'ADMIN' }))
  const [editError, setEditError] = useState('')
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState(null)
  const [branchTarget, setBranchTarget] = useState(null)
  const [branchChoice, setBranchChoice] = useState('')
  const [resetResult, setResetResult] = useState(null)
  const [provisioningOpen, setProvisioningOpen] = useState(false)
  const [preview, setPreview] = useState(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [migrateLegacy, setMigrateLegacy] = useState(false)
  const [provisioningResult, setProvisioningResult] = useState(null)

  const users = useApiData(() => api.get('/users', { all: 1, role: tab }), [tab])
  const countsState = useApiData(() => api.get('/users/counts'), [])

  const counts = countsState.data?.counts || {}
  const rows = useMemo(() => {
    const items = Array.isArray(users.data?.items) ? users.data.items : []
    const keys = SEARCH_KEYS[tab]
    return items.filter((row) => {
      const haystack = keys.map((key) => String(row[key] ?? '')).join(' ').toLowerCase()
      const matchesSearch = !search || haystack.includes(search.toLowerCase())
      const matchesStatus = statusFilter === 'Semua' || row.status === statusFilter
      const rowBranch = row.branch || row.studentBranch
      const matchesBranch = branchFilter === 'Semua' || rowBranch === branchFilter
      return matchesSearch && matchesStatus && matchesBranch
    })
  }, [users.data, tab, search, statusFilter, branchFilter])

  const reloadAll = async () => {
    await Promise.all([users.reload(), countsState.reload()])
  }

  const runAction = async (label, action) => {
    try {
      await action()
      await reloadAll()
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }

  const copyValue = async (label, value) => {
    if (!value) return
    try {
      await navigator.clipboard.writeText(String(value))
      notify(`${label} berhasil disalin.`)
    } catch {
      notify(`Salin ${label} gagal. Pilih dan salin manual.`, 'error')
    }
  }

  const openCreate = () => {
    setForm(emptyForm(tab === 'ADMIN' ? 'ADMIN' : 'SUPER_ADMIN'))
    setFormError('')
    setCreateOpen(true)
  }

  const submitCreate = async (event) => {
    event.preventDefault()
    setFormError('')
    if (form.displayName.trim().length < 2) {
      setFormError('Nama tampilan minimal 2 karakter.')
      return
    }
    if (!USERNAME_PATTERN.test(form.username.trim())) {
      setFormError('Username hanya boleh huruf, angka, titik, underscore, dan strip tanpa spasi.')
      return
    }
    if (form.password.length < 8) {
      setFormError('Password awal minimal 8 karakter.')
      return
    }
    if (form.role === 'ADMIN' && !form.branchId) {
      setFormError('Cabang wajib dipilih untuk akun Admin.')
      return
    }
    setBusy(true)
    try {
      const payload = {
        displayName: form.displayName.trim(), username: form.username.trim(),
        password: form.password, role: form.role,
      }
      if (form.role === 'ADMIN') payload.branchId = form.branchId
      await api.post('/users', payload)
      setCreateOpen(false)
      await reloadAll()
      notify(`Akun ${roleLabel(form.role)} berhasil dibuat. Sampaikan kredensial dengan aman.`)
    } catch (error) {
      setFormError(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  const openDetail = async (row) => {
    try {
      const result = await api.get(`/users/${row.id}`)
      setDetail(result.item)
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }

  const openEdit = (row) => {
    setEditTarget(row)
    setEditForm(emptyEditForm(row))
    setEditError('')
  }

  const submitEdit = async (event) => {
    event.preventDefault()
    setEditError('')
    if (editForm.displayName.trim().length < 2) {
      setEditError('Nama tampilan minimal 2 karakter.')
      return
    }
    if (editTarget.role !== 'WALI_MURID' && !USERNAME_PATTERN.test(editForm.username.trim())) {
      setEditError('Username hanya boleh huruf, angka, titik, underscore, dan strip tanpa spasi.')
      return
    }
    if (editForm.role === 'ADMIN' && !editForm.branchId) {
      setEditError('Cabang wajib dipilih untuk akun Admin.')
      return
    }
    if (editForm.password && editForm.password.length < 8) {
      setEditError('Password baru minimal 8 karakter.')
      return
    }

    const payload = {}
    const currentDisplayName = editTarget.displayName || editTarget.name || ''
    if (editForm.displayName.trim() !== currentDisplayName) payload.displayName = editForm.displayName.trim()
    if (editTarget.role !== 'WALI_MURID' && editForm.username.trim() !== editTarget.username) {
      payload.username = editForm.username.trim()
    }
    if (editTarget.role !== 'WALI_MURID' && editForm.role !== editTarget.role) payload.role = editForm.role
    if (editForm.role === 'ADMIN' && editForm.branchId !== (editTarget.branchId || '')) {
      payload.branchId = editForm.branchId
    }
    if (editForm.password) payload.password = editForm.password

    if (Object.keys(payload).length === 0) {
      setEditTarget(null)
      notify('Tidak ada perubahan identitas.')
      return
    }

    setBusy(true)
    try {
      const result = await api.patch(`/users/${editTarget.id}`, payload)
      setEditTarget(null)
      await reloadAll()
      notify('Perubahan akun berhasil disimpan.')
    } catch (error) {
      setEditError(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  const openBranchEditor = (row) => {
    setBranchTarget(row)
    setBranchChoice(row.branchId || '')
  }

  const submitBranch = async (event) => {
    event.preventDefault()
    if (!branchChoice) return
    await runAction('ubah cabang', async () => {
      await api.patch(`/users/${branchTarget.id}`, { branchId: branchChoice })
      setBranchTarget(null)
      notify('Penugasan cabang diperbarui. Data historis tidak diubah.')
    })
  }

  const resetPassword = async (row) => {
    if (row.role === 'WALI_MURID') {
      await runAction('reset password', async () => {
        const result = await api.post(`/users/${row.id}/reset-password`, {})
        setResetResult({ username: row.username, password: result.temporaryPassword })
        notify(result.message)
      })
      return
    }
    const newPassword = window.prompt('Password baru untuk akun ini (minimal 8 karakter):')
    if (!newPassword) return
    if (newPassword.length < 8) {
      notify('Password baru minimal 8 karakter.', 'error')
      return
    }
    await runAction('reset password', async () => {
      const result = await api.post(`/users/${row.id}/reset-password`, { newPassword })
      notify(result.message)
    })
  }

  const toggleStatus = (row) => {
    const next = row.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF'
    if (!window.confirm(`${next === 'AKTIF' ? 'Aktifkan' : 'Nonaktifkan'} akun ${row.username}?`)) return
    runAction('ubah status', async () => {
      await api.patch(`/users/${row.id}`, { status: next })
      notify('Status akun berhasil diperbarui.')
    })
  }

  const openProvisioning = async () => {
    setProvisioningOpen(true)
    setProvisioningResult(null)
    setPreviewBusy(true)
    try {
      const result = await api.get('/users/provisioning/preview')
      setPreview(result.preview)
    } catch (error) {
      notify(messageOf(error), 'error')
    } finally {
      setPreviewBusy(false)
    }
  }

  const runProvisioning = async () => {
    setBusy(true)
    try {
      const result = await api.post('/users/provisioning/bulk', { migrateLegacyUsernames: migrateLegacy })
      setProvisioningResult(result)
      await reloadAll()
      notify(result.message)
    } catch (error) {
      notify(messageOf(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const renderActions = (row) => {
    const buttons = []
    buttons.push(<button key="edit" onClick={() => openEdit(row)} className="rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50">Ubah identitas</button>)
    if (row.role === 'ADMIN') {
      buttons.push(<button key="branch" onClick={() => openBranchEditor(row)} className="rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50">Ubah cabang</button>)
    }
    buttons.push(<button key="reset" onClick={() => resetPassword(row)} className="rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50">Reset sandi</button>)
    buttons.push(<button key="status" onClick={() => toggleStatus(row)} className="rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50">{row.status === 'AKTIF' ? 'Nonaktifkan' : 'Aktifkan'}</button>)
    buttons.push(<button key="detail" onClick={() => openDetail(row)} className="rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50">Detail</button>)
    if (row.role === 'WALI_MURID') {
      buttons.push(<button key="student" onClick={() => openDetail(row)} className="rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50">Profil santri</button>)
    }
    return <div className="flex flex-wrap gap-2">{buttons}</div>
  }

  const activeTab = TABS.find((item) => item.key === tab)
  const showBranchFilter = branchFilter !== 'Semua' || (tab === 'ADMIN' || tab === 'WALI_MURID')
  const branchOptions = branches.map((branch) => ({ value: branch.name, label: branch.name }))

  return <div className="space-y-5">
    <PageHeader
      title="Pengguna & Role"
      description="Tiga role kanonik dari database: Super Admin, Admin (Ustadz/Ustadzah), dan Wali Murid. Akun Wali Murid dibuat otomatis dari NIS santri."
      icon={UserCog}
      badge={<div className="flex flex-wrap gap-2">
        {TABS.map((item) => <Badge key={item.key} tone="leaf">{item.label}: {counts[item.key]?.total ?? '-'} akun</Badge>)}
      </div>}
      actions={tab !== 'WALI_MURID'
        ? <Button icon={Plus} onClick={openCreate}>Tambah Pengguna</Button>
        : <Button icon={Wrench} variant="outline" onClick={openProvisioning}>Buat Akun Wali untuk Santri Lama</Button>}
    />

    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Kategori pengguna">
      {TABS.map((item) => {
        const Icon = item.icon
        const selected = tab === item.key
        return <button
          key={item.key} role="tab" aria-selected={selected} onClick={() => setTab(item.key)}
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition ${selected ? 'border-leaf-700 bg-leaf-700 text-white shadow-sm' : 'border-[#e0e9de] bg-white text-stone-500 hover:bg-leaf-50 hover:text-leaf-800'}`}
        >
          <Icon size={15}/>{item.label}
          <span className={`rounded-full px-2 py-0.5 text-[10px] ${selected ? 'bg-white/20 text-white' : 'bg-leaf-100 text-leaf-700'}`}>{counts[item.key]?.total ?? '...'}</span>
        </button>
      })}
    </div>

    <section className="overflow-hidden rounded-2xl border border-[#e0e9de] bg-white shadow-soft">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-stone-100 p-4">
        <SearchInput value={search} onChange={setSearch} placeholder={`Cari ${activeTab?.label.toLowerCase()}...`}/>
        <FilterSelect label="Status" value={statusFilter} onChange={setStatusFilter} options={['Semua', 'AKTIF', 'NONAKTIF']}/>
        {showBranchFilter && <FilterSelect label="Cabang" value={branchFilter} onChange={setBranchFilter} options={[
          { value: 'Semua', label: 'Semua cabang' }, ...branchOptions,
        ]}/>}
        {(search || statusFilter !== 'Semua' || branchFilter !== 'Semua') && <Button variant="ghost" onClick={() => { setSearch(''); setStatusFilter('Semua'); setBranchFilter('Semua') }}>Reset filter</Button>}
      </div>

      {users.loading && !users.data ? <LoadingState label={`Memuat daftar ${activeTab?.label.toLowerCase()}...`}/>
        : users.error && !users.data ? <ErrorNotice message={users.error} onRetry={reloadAll}/>
          : <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left">
              <thead className="bg-leaf-50/70">
                <tr>
                  {columnsFor(tab).map((column) => <th key={column.key} className="px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-stone-400">{column.label}</th>)}
                  <th className="px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-stone-400">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => <tr key={row.id} className="border-t border-stone-100 transition hover:bg-leaf-50/40">
                  {columnsFor(tab).map((column) => <td key={column.key} className="px-5 py-4 text-xs text-stone-600">
                    {column.render ? column.render(row) : safeText(row[column.key])}
                  </td>)}
                  <td className="px-5 py-4">{renderActions(row)}</td>
                </tr>)}
              </tbody>
            </table>
            {rows.length === 0 && <EmptyState
              title={`Belum ada akun ${activeTab?.label}`}
              desc={tab === 'WALI_MURID'
                ? 'Akun Wali Murid dibuat otomatis ketika santri ditambahkan atau melalui provisioning massal.'
                : 'Gunakan tombol Tambah Pengguna untuk membuat akun baru.'}
            />}
          </div>}
      <div className="border-t border-stone-100 px-5 py-3 text-[11px] text-stone-400">
        Menampilkan {rows.length} dari {Array.isArray(users.data?.items) ? users.data.items.length : 0} akun pada bagian ini · Sumber: API backend
      </div>
    </section>

    {createOpen && <Modal
      title="Tambah Pengguna"
      subtitle="Hanya Super Admin dan Admin yang dapat dibuat manual. Wali Murid otomatis dari data santri."
      icon={Plus}
      onClose={() => setCreateOpen(false)}
      onSubmit={submitCreate}
      footer={<>
        <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={busy}>Batal</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</Button>
      </>}
    >
      {formError && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{formError}</div>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Nama Tampilan" required><input required value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} className={inputClass} placeholder="Contoh: Ust Adam Muamar Kadafi"/></Field>
        <Field label="Username" required><input required value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} className={inputClass} placeholder="Contoh: ust.adam.muamar.kadafi"/></Field>
        <Field label="Password awal" required><input required type="password" minLength={8} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} className={inputClass} placeholder="Minimal 8 karakter"/></Field>
        <Field label="Role" required><select required value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value, branchId: '' })} className={inputClass}>
          <option value="SUPER_ADMIN">Super Admin</option>
          <option value="ADMIN">Admin (Ustadz/Ustadzah)</option>
        </select></Field>
        {form.role === 'ADMIN' && <Field label="Cabang" required><select required value={form.branchId} onChange={(event) => setForm({ ...form, branchId: event.target.value })} className={inputClass}>
          <option value="">Pilih cabang</option>
          {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </select></Field>}
      </div>
      <p className="mt-4 rounded-xl bg-leaf-50 px-3 py-2.5 text-[11px] leading-5 text-stone-500">Nama Tampilan dapat memuat spasi dan gelar. Username hanya huruf, angka, titik, underscore, dan strip tanpa spasi. Email dan Wali Murid tidak dibuat manual.</p>
    </Modal>}

    {editTarget && <Modal
      title="Ubah Identitas Pengguna"
      subtitle={`${roleLabel(editTarget.role)} · login: ${editTarget.username}`}
      icon={Pencil}
      onClose={() => setEditTarget(null)}
      onSubmit={submitEdit}
      footer={<>
        <Button variant="outline" onClick={() => setEditTarget(null)} disabled={busy}>Batal</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Perubahan'}</Button>
      </>}
    >
      {editError && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{editError}</div>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Nama Tampilan" required><input required value={editForm.displayName} onChange={(event) => setEditForm({ ...editForm, displayName: event.target.value })} className={inputClass} placeholder="Contoh: Ust Adam Muamar Kadafi"/></Field>
        <Field label="Username" required={editTarget.role !== 'WALI_MURID'}>
          <input
            required={editTarget.role !== 'WALI_MURID'} disabled={editTarget.role === 'WALI_MURID'}
            value={editForm.username} onChange={(event) => setEditForm({ ...editForm, username: event.target.value })} className={inputClass}
            placeholder="Contoh: ust.adam.muamar.kadafi"
          />
        </Field>
        <Field label="Role">
          {editTarget.role === 'WALI_MURID'
            ? <input disabled value="Wali Murid" className={inputClass}/>
            : <select value={editForm.role} onChange={(event) => setEditForm({ ...editForm, role: event.target.value, branchId: event.target.value === 'SUPER_ADMIN' ? '' : editForm.branchId })} className={inputClass}>
              <option value="SUPER_ADMIN">Super Admin</option>
              <option value="ADMIN">Admin (Ustadz/Ustadzah)</option>
            </select>}
        </Field>
        {editForm.role === 'ADMIN' && <Field label="Cabang" required><select required value={editForm.branchId} onChange={(event) => setEditForm({ ...editForm, branchId: event.target.value })} className={inputClass}>
          <option value="">Pilih cabang</option>
          {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </select></Field>}
        <Field label="Password baru (opsional)"><input type="password" minLength={8} value={editForm.password} onChange={(event) => setEditForm({ ...editForm, password: event.target.value })} className={inputClass} placeholder="Kosongkan jika tidak diubah"/></Field>
      </div>
      <p className="mt-4 rounded-xl bg-leaf-50 px-3 py-2.5 text-[11px] leading-5 text-stone-500">Nama Tampilan dan Username disimpan terpisah. Username Wali Murid tetap mengikuti NIS santri dan tidak dapat diubah di sini.</p>
    </Modal>}

    {branchTarget && <Modal
      title="Ubah Penugasan Cabang"
      subtitle={`Akun ${branchTarget.username}. Perubahan hanya memengaruhi pembatasan data, bukan riwayat lama.`}
      icon={Building2}
      onClose={() => setBranchTarget(null)}
      onSubmit={submitBranch}
      footer={<>
        <Button variant="outline" onClick={() => setBranchTarget(null)} disabled={busy}>Batal</Button>
        <Button type="submit" disabled={busy || !branchChoice}>Simpan</Button>
      </>}
    >
      <div className="mt-5"><Field label="Cabang" required><select required value={branchChoice} onChange={(event) => setBranchChoice(event.target.value)} className={inputClass}>
        <option value="">Pilih cabang</option>
        {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </select></Field></div>
    </Modal>}

    {detail && <Modal
      title="Detail Akun"
      subtitle={`Role: ${roleLabel(detail.role)} · Status: ${safeText(detail.statusLabel)}`}
      icon={Eye}
      onClose={() => setDetail(null)}
      footer={<>
        {detail.role === 'WALI_MURID' && detail.student && <Button variant="outline" icon={Eye} onClick={() => { setDetail(null); navigate('Data Santri') }}>Buka Data Santri</Button>}
        <Button variant="outline" onClick={() => setDetail(null)}>Tutup</Button>
      </>}
    >
      <div className="mt-5 grid gap-3 text-xs sm:grid-cols-2">
        {[
          ['Nama Tampilan', detail.displayName || detail.name], ['Username', detail.username], ['Cabang admin', detail.branch],
          ['Login terakhir', formatDateTimeID(detail.lastLoginAt)], ['Status', detail.statusLabel],
          ['Wajib ganti sandi', detail.mustChangePassword ? 'Ya' : 'Tidak'],
        ].map(([label, value]) => <div key={label} className="rounded-xl border border-[#e0e9de] bg-leaf-50/40 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">{label}</p>
          <p className="mt-1 font-bold text-leaf-900">{safeText(value)}</p>
        </div>)}
      </div>
      {detail.role === 'WALI_MURID' && <div className="mt-4 rounded-xl border border-leaf-200 bg-white p-4">
        <p className="text-[11px] font-extrabold text-leaf-800">Santri terkait</p>
        <p className="mt-2 text-xs font-bold text-leaf-900">{safeText(detail.studentName)} · NIS {safeText(detail.studentNis)}</p>
        <p className="mt-1 text-[11px] text-stone-500">Cabang: {safeText(detail.studentBranch)} · Asrama: {safeText(detail.studentDormitory)} · Kategori: {safeText(detail.studentGenderLabel)}</p>
        <p className="mt-2 text-[10px] text-stone-400">Relasi Wali–santri bersifat satu banding satu dan tidak diubah melalui halaman ini.</p>
      </div>}
    </Modal>}

    {resetResult && <Modal
      title="Password Wali Direset"
      subtitle="Password sementara dikembalikan ke NIS santri dan wajib diganti pada login berikutnya."
      icon={KeyRound}
      onClose={() => setResetResult(null)}
      footer={<Button variant="outline" onClick={() => setResetResult(null)}>Tutup</Button>}
    >
      <div className="mt-5 space-y-3">
        {[['Username / NIS', resetResult.username], ['Password sementara', resetResult.password]].map(([label, value]) => <div key={label} className="flex items-center justify-between gap-3 rounded-xl border border-[#e0e9de] bg-leaf-50/50 p-3">
          <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">{label}</p><p className="mt-1 truncate font-extrabold text-leaf-900">{safeText(value)}</p></div>
          <button onClick={() => copyValue(label, value)} className="flex items-center gap-1 rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700"><Copy size={13}/> Salin</button>
        </div>)}
      </div>
      <p className="mt-4 text-[11px] leading-5 text-stone-500">Sampaikan kredensial dengan aman. Password tidak disimpan dalam log server.</p>
    </Modal>}

    {provisioningOpen && <Modal
      title="Buat Akun Wali Murid untuk Santri Lama"
      subtitle="Pratinjau akun yang akan dibuat sebelum konfirmasi. Proses aman dan dapat dijalankan ulang."
      icon={Wrench}
      size="lg"
      onClose={() => setProvisioningOpen(false)}
      footer={<>
        <Button variant="outline" onClick={() => setProvisioningOpen(false)} disabled={busy}>Tutup</Button>
        {!provisioningResult && <Button icon={RefreshCw} onClick={runProvisioning} disabled={busy || previewBusy || !preview}>{busy ? 'Memproses...' : 'Konfirmasi & Proses'}</Button>}
      </>}
    >
      {previewBusy && <div className="mt-5"><LoadingState label="Menyusun pratinjau..."/></div>}
      {preview && !provisioningResult && <div className="mt-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ['Total santri', preview.total], ['Sudah punya akun', preview.alreadyCount],
            ['Belum punya akun', preview.toCreateCount + preview.toLinkCount],
            ['Akan dibuat', preview.toCreateCount], ['Akan dihubungkan', preview.toLinkCount],
            ['Konflik', preview.conflictCount], ['Migrasi username', preview.migrationCount],
          ].map(([label, value]) => <div key={label} className="rounded-xl border border-[#e0e9de] bg-leaf-50/40 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">{label}</p>
            <p className="mt-1 font-display text-xl font-extrabold text-leaf-900">{value}</p>
          </div>)}
        </div>
        {preview.conflicts.length > 0 && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
          <p className="text-[11px] font-extrabold text-rose-700">Konflik yang tidak diproses otomatis</p>
          <ul className="mt-2 space-y-1 text-[11px] text-rose-700">
            {preview.conflicts.slice(0, 8).map((item) => <li key={item.studentId}>{item.nis} — {item.reason}</li>)}
          </ul>
        </div>}
        {preview.migrationCandidates.length > 0 && <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">
          <input type="checkbox" checked={migrateLegacy} onChange={(event) => setMigrateLegacy(event.target.checked)} className="mt-1"/>
          <span><b>Migrasi akun Wali lama ke username NIS.</b> {preview.migrationCandidates.length} akun akan dicatat pada audit log dan kata sandinya direset ke NIS (wajib diganti). Kosongkan centang untuk melewati.</span>
        </label>}
      </div>}
      {provisioningResult && <div className="mt-5 space-y-3">
        <p className="rounded-xl border border-leaf-200 bg-leaf-50 p-3 text-xs font-bold text-leaf-800">{provisioningResult.message}</p>
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            ['Akun dibuat', provisioningResult.result.created],
            ['Akun dihubungkan', provisioningResult.result.linked],
            ['Akun dimigrasi', provisioningResult.result.migrated],
            ['Konflik', provisioningResult.result.conflicts.length],
          ].map(([label, value]) => <div key={label} className="rounded-xl border border-[#e0e9de] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">{label}</p><p className="mt-1 font-display text-xl font-extrabold text-leaf-900">{value}</p>
          </div>)}
        </div>
        {provisioningResult.result.conflicts.length > 0 && <ul className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-700">
          {provisioningResult.result.conflicts.map((item) => <li key={item.studentId}>{item.nis} — {item.reason}</li>)}
        </ul>}
      </div>}
    </Modal>}
  </div>
}
