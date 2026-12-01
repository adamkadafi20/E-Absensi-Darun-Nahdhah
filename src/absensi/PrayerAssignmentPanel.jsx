// Panel Super Admin: jadwal pengabsen dari User/Role dan jam sholat per cabang.
// Nama, peran, dan cabang selalu berasal dari database melalui API.
import { useEffect, useMemo, useState } from 'react'
import {
  CalendarClock, CircleAlert, Clock3, Pencil, Plus, RefreshCw, ShieldCheck,
} from 'lucide-react'
import { api, messageOf } from '../api/client'
import { useApiData } from '../api/hooks'
import { useApp } from '../app-context'
import {
  Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Field, FilterSelect,
  LoadingState, Modal, inputClass, toDateKey,
} from '../ui'

const emptyForm = () => ({
  id: null, userId: '', branchId: '', gender: 'IKHWAN', date: toDateKey(), status: 'AKTIF',
})
const emptyTimes = () => ({ subuh: '', dzuhur: '', ashar: '', maghrib: '', isya: '' })
const timeFields = [
  { key: 'subuh', label: 'Subuh' },
  { key: 'dzuhur', label: 'Dhuhur' },
  { key: 'ashar', label: 'Ashar' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isya', label: 'Isya' },
]
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export default function PrayerAssignmentPanel({ onClose }) {
  const { notify } = useApp()
  const [tab, setTab] = useState('schedule')
  const [statusFilter, setStatusFilter] = useState('AKTIF')
  const [dateFilter, setDateFilter] = useState('')
  const [form, setForm] = useState(null)
  const [roleFilter, setRoleFilter] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [selectedBranch, setSelectedBranch] = useState('')
  const [times, setTimes] = useState(emptyTimes)
  const [timeError, setTimeError] = useState('')

  const options = useApiData(() => api.get('/prayer-assignments/options'), [])
  const assignments = useApiData(() => api.get('/prayer-assignments', {
    all: 'true', ...(statusFilter ? { status: statusFilter } : {}), ...(dateFilter ? { date: dateFilter } : {}),
  }), [statusFilter, dateFilter])
  const prayerTimes = useApiData(() => api.get('/prayer-times'), [])

  const users = options.data?.users || []
  const branches = options.data?.branches || []
  const roles = options.data?.roles || []
  const assignmentRows = assignments.data?.items || []
  const timeRows = prayerTimes.data?.items || []

  useEffect(() => {
    if (selectedBranch || !branches.length) return
    setSelectedBranch(branches[0].id)
  }, [branches, selectedBranch])

  const selectedTimeRow = useMemo(
    () => timeRows.find((row) => row.branchId === selectedBranch),
    [timeRows, selectedBranch],
  )

  useEffect(() => {
    const next = emptyTimes()
    if (selectedTimeRow) timeFields.forEach(({ key }) => { next[key] = selectedTimeRow[key] || '' })
    setTimes(next)
    setTimeError('')
  }, [selectedTimeRow, selectedBranch])

  const filteredUsers = roleFilter ? users.filter((user) => user.role === roleFilter) : users

  const openCreate = () => {
    setForm(emptyForm())
    setRoleFilter('')
    setFormError('')
  }

  const openEdit = (item) => {
    setForm({
      id: item.id, userId: item.userId, branchId: item.branchId,
      gender: item.gender, date: item.date, status: item.status,
    })
    setRoleFilter(users.find((user) => user.id === item.userId)?.role || '')
    setFormError('')
  }

  const changeUser = (userId) => {
    const user = users.find((entry) => entry.id === userId)
    setForm((current) => ({
      ...current, userId,
      branchId: user?.branchId && branches.some((branch) => branch.id === user.branchId) ? user.branchId : current.branchId,
    }))
  }

  const saveAssignment = async (event) => {
    event.preventDefault()
    if (!form.userId || !form.branchId || !form.date) {
      setFormError('Lengkapi pengabsen, cabang, dan tanggal.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const payload = {
        userId: form.userId, branchId: form.branchId, gender: form.gender,
        date: form.date, status: form.status,
      }
      if (form.id) await api.patch(`/prayer-assignments/${form.id}`, payload)
      else await api.post('/prayer-assignments', payload)
      notify(form.id ? 'Jadwal pengabsen diperbarui dan tercatat di audit log.' : 'Jadwal pengabsen dibuat dan tercatat di audit log.', 'success')
      setForm(null)
      await assignments.reload()
    } catch (error) {
      const existing = error?.details?.existing
      const detail = existing
        ? ` Jadwal yang sudah ada: ${existing.userName || ''} · ${existing.branchName || ''} · ${existing.date}.`
        : ''
      setFormError(`${messageOf(error)}${detail}`)
    } finally {
      setSaving(false)
    }
  }

  const confirmCancel = async () => {
    if (!cancelTarget) return
    setSaving(true)
    try {
      await api.del(`/prayer-assignments/${cancelTarget.id}`)
      notify('Jadwal dibatalkan. Data lama tetap tersimpan untuk audit.', 'success')
      setCancelTarget(null)
      await assignments.reload()
    } catch (error) {
      notify(`Gagal membatalkan jadwal: ${messageOf(error)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveTimes = async (event) => {
    event.preventDefault()
    const invalid = timeFields.find(({ key }) => !TIME_PATTERN.test(times[key] || ''))
    if (!selectedBranch || invalid) {
      setTimeError(!selectedBranch ? 'Pilih cabang terlebih dahulu.' : `Format jam ${invalid.label} harus HH:mm.`)
      return
    }
    setSaving(true)
    setTimeError('')
    try {
      await api.put(`/prayer-times/${selectedBranch}`, times)
      notify('Waktu sholat cabang disimpan dan tercatat di audit log.', 'success')
      await prayerTimes.reload()
    } catch (error) {
      setTimeError(messageOf(error))
    } finally {
      setSaving(false)
    }
  }

  return <>
    <Modal
      title="Pengaturan Absensi Sholat"
      subtitle="Kelola penugasan pengabsen dan jam sholat per cabang. Semua perubahan tercatat di audit log."
      icon={CalendarClock}
      onClose={onClose}
      size="xl"
      footer={<Button variant="outline" onClick={onClose}>Tutup</Button>}
    >
      <div className="mt-5 flex flex-wrap gap-2 border-b border-stone-100 pb-3">
        <button type="button" onClick={() => setTab('schedule')} className={`rounded-xl px-3 py-2 text-xs font-bold transition ${tab === 'schedule' ? 'bg-leaf-700 text-white' : 'bg-leaf-50 text-leaf-700 hover:bg-leaf-100'}`}>Jadwal Pengabsen</button>
        <button type="button" onClick={() => setTab('times')} className={`rounded-xl px-3 py-2 text-xs font-bold transition ${tab === 'times' ? 'bg-leaf-700 text-white' : 'bg-leaf-50 text-leaf-700 hover:bg-leaf-100'}`}>Waktu Sholat</button>
      </div>

      {tab === 'schedule' ? <div className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect icon={ShieldCheck} label="Status" value={statusFilter} onChange={setStatusFilter} options={['AKTIF', 'NONAKTIF', '']} ariaLabel="Filter status jadwal"/>
          <input aria-label="Filter tanggal jadwal" type="date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} className="rounded-xl border border-stone-200 px-3 py-2.5 text-xs outline-none focus:border-leaf-400"/>
          <Button icon={RefreshCw} variant="outline" onClick={() => assignments.reload()}>Muat Ulang</Button>
          <Button icon={Plus} onClick={openCreate} className="ml-auto">Tambah Jadwal</Button>
        </div>
        {assignments.error && <ErrorNotice message={assignments.error} onRetry={assignments.reload}/>}
        {assignments.loading && !assignments.data ? <LoadingState label="Memuat jadwal pengabsen..."/> : assignmentRows.length === 0 ? <EmptyState title="Belum ada jadwal" desc="Tambahkan jadwal pengabsen untuk tanggal, cabang, dan kategori tertentu."/> : <div className="overflow-x-auto rounded-2xl border border-stone-100">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-stone-100 bg-leaf-50/60 text-[11px] font-extrabold uppercase tracking-wide text-stone-500">
                <th className="px-3 py-2.5">Pengabsen</th>
                <th className="px-3 py-2.5">Peran</th>
                <th className="px-3 py-2.5">Cabang</th>
                <th className="px-3 py-2.5">Kategori</th>
                <th className="px-3 py-2.5">Tanggal</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {assignmentRows.map((item) => <tr key={item.id} className="border-b border-stone-50">
                <td className="px-3 py-2.5 font-bold text-leaf-900">{item.userName || '-'}</td>
                <td className="px-3 py-2.5 text-stone-500">{item.roleLabel || item.role || '-'}</td>
                <td className="px-3 py-2.5 text-stone-500">{item.branchName || '-'}</td>
                <td className="px-3 py-2.5 text-stone-500">{item.genderLabel || item.gender}</td>
                <td className="px-3 py-2.5 text-stone-500">{item.date}</td>
                <td className="px-3 py-2.5"><Badge tone={item.status === 'AKTIF' ? 'green' : 'neutral'}>{item.status === 'AKTIF' ? 'Aktif' : 'Nonaktif'}</Badge></td>
                <td className="px-3 py-2.5">
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => openEdit(item)} aria-label={`Ubah jadwal ${item.userName}`} className="rounded-lg border border-leaf-200 p-1.5 text-leaf-700 hover:bg-leaf-50"><Pencil size={13}/></button>
                    {item.status === 'AKTIF' && <button type="button" onClick={() => setCancelTarget(item)} aria-label={`Batalkan jadwal ${item.userName}`} className="rounded-lg border border-rose-200 px-2 py-1.5 text-[10px] font-bold text-rose-600 hover:bg-rose-50">Batal</button>}
                  </div>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>}
        <p className="flex items-start gap-2 text-[11px] leading-5 text-stone-500">
          <CircleAlert size={13} className="mt-0.5 shrink-0 text-leaf-600"/>
          Wali Murid tidak dapat menjadi pengabsen. Satu pengabsen hanya boleh memiliki satu jadwal aktif per tanggal.
        </p>
      </div> : <div className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cabang">
            <FilterSelect icon={Clock3} label="" ariaLabel="Pilih cabang waktu sholat" value={selectedBranch} onChange={setSelectedBranch} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} className="!mt-2 !w-full"/>
          </Field>
          <div className="flex items-end">
            <Button variant="outline" icon={RefreshCw} onClick={() => prayerTimes.reload()}>Muat Ulang</Button>
          </div>
        </div>
        <p className="text-[11px] text-stone-500">
          {selectedTimeRow ? 'Jam tersimpan untuk cabang ini.' : 'Cabang ini belum memiliki konfigurasi jam sholat.'} Zona waktu: Asia/Jakarta.
        </p>
        <form onSubmit={saveTimes} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {timeFields.map(({ key, label }) => <Field key={key} label={label} required>
              <input aria-label={`Jam ${label}`} type="time" value={times[key]} onChange={(event) => setTimes((current) => ({ ...current, [key]: event.target.value }))} className={inputClass}/>
            </Field>)}
          </div>
          {timeError && <ErrorNotice message={timeError}/>}
          <Button type="submit" icon={Clock3} disabled={saving || !selectedBranch}>{saving ? 'Menyimpan...' : 'Simpan Waktu Sholat'}</Button>
        </form>
        <div className="grid gap-2 sm:grid-cols-2">
          {timeRows.map((row) => <div key={row.branchId} className="rounded-xl border border-stone-100 bg-leaf-50/40 p-3">
            <p className="text-xs font-extrabold text-leaf-900">{row.branchName}</p>
            <p className="mt-1 text-[11px] text-stone-500">{row.configured ? `${row.subuh} · ${row.dzuhur} · ${row.ashar} · ${row.maghrib} · ${row.isya}` : 'Belum dikonfigurasi'}</p>
          </div>)}
        </div>
      </div>}
    </Modal>

    {form && <Modal
      title={form.id ? 'Ubah Jadwal Pengabsen' : 'Tambah Jadwal Pengabsen'}
      subtitle="Pilih pengabsen aktif dari User/Role. Wali Murid tidak tersedia sebagai pengabsen."
      icon={CalendarClock}
      onClose={() => setForm(null)}
      size="lg"
      onSubmit={saveAssignment}
      footer={<>
        <Button variant="outline" onClick={() => setForm(null)} disabled={saving}>Batal</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Menyimpan...' : 'Simpan Jadwal'}</Button>
      </>}
    >
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Field label="Peran">
          <FilterSelect icon={ShieldCheck} label="" ariaLabel="Filter peran pengabsen" value={roleFilter} onChange={setRoleFilter} options={[{ value: '', label: 'Semua Peran' }, ...roles.map((role) => ({ value: role.name, label: role.label }))]} className="!mt-2 !w-full"/>
        </Field>
        <Field label="Pengabsen" required>
          <FilterSelect icon={ShieldCheck} label="" ariaLabel="Pilih pengabsen" value={form.userId} onChange={changeUser} options={[{ value: '', label: 'Pilih pengabsen' }, ...filteredUsers.map((user) => ({ value: user.id, label: `${user.name} · ${user.roleLabel}` }))]} className="!mt-2 !w-full"/>
        </Field>
        <Field label="Cabang" required>
          <FilterSelect icon={Clock3} label="" ariaLabel="Pilih cabang penugasan" value={form.branchId} onChange={(branchId) => setForm((current) => ({ ...current, branchId }))} options={[{ value: '', label: 'Pilih cabang' }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]} className="!mt-2 !w-full"/>
        </Field>
        <Field label="Kategori Santri" required>
          <FilterSelect label="" ariaLabel="Pilih kategori penugasan" value={form.gender} onChange={(gender) => setForm((current) => ({ ...current, gender }))} options={[{ value: 'IKHWAN', label: 'Ikhwan' }, { value: 'AKHWAT', label: 'Akhwat' }]} className="!mt-2 !w-full"/>
        </Field>
        <Field label="Tanggal" required>
          <input aria-label="Tanggal penugasan" type="date" value={form.date} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} className={`${inputClass} max-w-xs`}/>
        </Field>
        <Field label="Status">
          <FilterSelect label="" ariaLabel="Pilih status jadwal" value={form.status} onChange={(status) => setForm((current) => ({ ...current, status }))} options={[{ value: 'AKTIF', label: 'Aktif' }, { value: 'NONAKTIF', label: 'Nonaktif' }]} className="!mt-2 !w-full"/>
        </Field>
      </div>
      {formError && <div className="mt-4"><ErrorNotice message={formError}/></div>}
      <p className="mt-4 flex items-start gap-2 text-[11px] leading-5 text-stone-500">
        <CircleAlert size={13} className="mt-0.5 shrink-0 text-leaf-600"/>
        Jika jadwal bentrok, detail jadwal yang sudah ada akan ditampilkan di sini.
      </p>
    </Modal>}

    {cancelTarget && <ConfirmDialog
      title="Batalkan jadwal pengabsen?"
      description={`Jadwal ${cancelTarget.userName} pada ${cancelTarget.date} akan dinonaktifkan. Riwayat dan audit tetap tersimpan.`}
      confirmLabel="Ya, Batalkan"
      tone="danger"
      busy={saving}
      onClose={() => setCancelTarget(null)}
      onConfirm={confirmCancel}
    />}
  </>
}
