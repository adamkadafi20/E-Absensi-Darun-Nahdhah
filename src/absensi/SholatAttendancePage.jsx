// Absensi Sholat operasional. Super Admin memilih kategori; Admin mengikuti
// penugasan aktif dari backend; Wali mendapat tampilan baca-saja terpisah.
import { useEffect, useMemo, useState } from 'react'
import {
  Building2, CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight,
  CircleAlert, ClipboardCheck, Clock3, History, RefreshCw, Save, Users,
} from 'lucide-react'
import { api, messageOf } from '../api/client'
import { useApiData } from '../api/hooks'
import { useApp } from '../app-context'
import {
  Badge, Button, ConfirmDialog, EmptyState, ErrorNotice, Field, FilterSelect,
  LoadingState, Modal, PageHeader, formatDateID, inputClass, toDateKey,
} from '../ui'
import { SHOLAT_INPUT_STATUSES, SHOLAT_OPTIONS, attendanceLabelOf } from '../lib/constants'
import PrayerAssignmentPanel from './PrayerAssignmentPanel'
import PrayerRecorderHistory from './PrayerRecorderHistory'
import WaliSholatView from './WaliSholatView'

const shiftDate = (key, days) => {
  const date = new Date(`${key}T12:00:00`)
  date.setDate(date.getDate() + days)
  return toDateKey(date)
}

const summaryCards = (summary) => [
  { label: 'Total santri', value: summary?.total ?? 0, tone: 'leaf' },
  { label: 'Sudah diabsen', value: summary?.recorded ?? 0, tone: 'green' },
  { label: 'Belum diabsen', value: summary?.unrecorded ?? 0, tone: 'amber' },
  { label: 'Hadir', value: summary?.HADIR ?? 0, tone: 'green' },
  { label: 'Telat', value: summary?.TERLAMBAT ?? 0, tone: 'amber' },
  { label: 'Izin', value: summary?.IZIN ?? 0, tone: 'blue' },
  { label: 'Sakit', value: summary?.SAKIT ?? 0, tone: 'blue' },
  { label: 'Pulang', value: summary?.PULANG ?? 0, tone: 'neutral' },
]

export default function SholatAttendancePage(props) {
  const { isWali } = useApp()
  return isWali ? <WaliSholatView/> : <SholatOperationalPage {...props}/>
}

function SholatOperationalPage({ gender, genderLabel, onGenderChange }) {
  const { meta, user, isSuper, isAdmin, notify } = useApp()
  const [date, setDate] = useState(() => toDateKey())
  const [prayerName, setPrayerName] = useState('Subuh')
  const [branchId, setBranchId] = useState(() => (isSuper ? '' : user?.branchId || ''))
  const [draft, setDraft] = useState({})
  const [selected, setSelected] = useState(() => new Set())
  const [bulkStatus, setBulkStatus] = useState('HADIR')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [assignmentData, setAssignmentData] = useState(null)
  const [assignmentError, setAssignmentError] = useState(null)
  const [assignmentLoading, setAssignmentLoading] = useState(false)
  const [assignmentNonce, setAssignmentNonce] = useState(0)
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('')

  const genderValue = gender || 'IKHWAN'

  // Admin tidak menentukan sendiri cabang/kategori: keduanya berasal dari jadwal aktif.
  useEffect(() => {
    if (!isAdmin) return undefined
    let active = true
    setAssignmentLoading(true)
    api.get('/prayer-attendance/assignment', { date })
      .then((result) => {
        if (!active) return
        setAssignmentData(result)
        setAssignmentError(null)
        const list = result.assignments || []
        setSelectedAssignmentId((current) => (
          list.some((item) => item.id === current) ? current : (result.assignment?.id || list[0]?.id || '')
        ))
      })
      .catch((error) => {
        if (!active) return
        setAssignmentData(null)
        setAssignmentError(error)
      })
      .finally(() => { if (active) setAssignmentLoading(false) })
    return () => { active = false }
  }, [date, assignmentNonce, isAdmin])

  const assignmentList = isAdmin ? (assignmentData?.assignments || []) : []
  const assignment = isAdmin
    ? (assignmentList.find((item) => item.id === selectedAssignmentId) || assignmentData?.assignment || null)
    : null
  const noAssignment = Boolean(isAdmin && assignmentError?.code === 'NO_ASSIGNMENT')
  const assignmentId = assignment?.id || ''
  const rosterReady = !isAdmin || Boolean(assignmentId)
  const effectiveBranchId = isAdmin ? (assignment?.branchId || '') : branchId
  const effectiveGender = isAdmin ? (assignment?.gender || genderValue) : genderValue
  const effectiveGenderLabel = isAdmin ? (assignment?.genderLabel || '-') : (genderLabel || effectiveGender)
  const branchName = isSuper
    ? ([{ value: '', label: 'Semua Cabang' }, ...(meta?.branches || []).map((item) => ({ value: item.id, label: item.name }))]
      .find((option) => option.value === effectiveBranchId)?.label || 'Semua Cabang')
    : (assignment?.branchName || user?.branch?.name || 'Cabang belum ditentukan')

  const query = useMemo(() => ({
    date, prayerName, gender: effectiveGender,
    ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
    ...(assignmentId ? { assignmentId } : {}),
  }), [date, prayerName, effectiveGender, effectiveBranchId, assignmentId])
  const { data, loading, error, reload } = useApiData(
    () => (rosterReady ? api.get('/attendance/sholat/roster', query) : Promise.resolve({ items: [], summary: {} })),
    [date, prayerName, effectiveGender, effectiveBranchId, assignmentId, rosterReady],
  )

  useEffect(() => {
    const refresh = () => reload()
    window.addEventListener('resource:changed', refresh)
    window.addEventListener('resource:notify', refresh)
    return () => {
      window.removeEventListener('resource:changed', refresh)
      window.removeEventListener('resource:notify', refresh)
    }
  }, [reload])

  // Filter berganti berarti konteks absensi berganti: draft lama tidak dibawa.
  useEffect(() => {
    setDraft({})
    setSelected(new Set())
  }, [date, prayerName, effectiveGender, effectiveBranchId, assignmentId])

  const items = Array.isArray(data?.items) ? data.items : []
  const summary = data?.summary || {}
  const dirtyIds = items
    .filter((item) => draft[item.studentId] !== undefined && draft[item.studentId] !== (item.statusRaw || ''))
    .map((item) => item.studentId)
  const allSelected = items.length > 0 && items.every((item) => selected.has(item.studentId))
  const prayerLabel = SHOLAT_OPTIONS.find((option) => option.value === prayerName)?.label || prayerName

  const toggleStudent = (studentId) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(studentId)) next.delete(studentId)
      else next.add(studentId)
      return next
    })
  }

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(items.map((item) => item.studentId)))
  }

  const applyBulkStatus = () => {
    if (!selected.size) return
    setDraft((current) => {
      const next = { ...current }
      selected.forEach((studentId) => { next[studentId] = bulkStatus })
      return next
    })
    notify(`Status ${attendanceLabelOf(bulkStatus)} diterapkan pada ${selected.size} santri. Klik "Simpan Absensi" untuk menyimpan.`, 'info')
  }

  const submitRows = async (rows) => {
    if (!rows.length) return
    setSaving(true)
    try {
      const result = await api.post('/attendance/bulk', {
        context: {
          type: 'SHOLAT', date, prayerName, gender: effectiveGender,
          ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
          ...(assignmentId ? { assignmentId } : {}),
        },
        records: rows.map(({ studentId, status }) => ({
          studentId, type: 'SHOLAT', date, prayerName, status,
        })),
      })
      const savedIds = rows.map((row) => row.studentId)
      setDraft((current) => {
        const next = { ...current }
        savedIds.forEach((studentId) => { delete next[studentId] })
        return next
      })
      setSelected((current) => {
        const next = new Set(current)
        savedIds.forEach((studentId) => next.delete(studentId))
        return next
      })
      setConfirmOpen(false)
      await reload()
      notify(`Absensi tersimpan: ${result.summary?.created || 0} baru, ${result.summary?.updated || 0} diperbarui.`, 'success')
    } catch (err) {
      const rowsDetail = err?.details?.length
        ? ` (${err.details.slice(0, 3).map((row) => `baris ${row.index + 1}: ${row.message}`).join('; ')})`
        : ''
      notify(`Gagal menyimpan absensi: ${messageOf(err)}${rowsDetail}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveAttendance = () => submitRows(dirtyIds
    .map((studentId) => ({ studentId, status: draft[studentId] }))
    .filter((row) => row.status))

  const saveOne = (item) => {
    const status = draft[item.studentId] || item.statusRaw
    if (!status) {
      notify('Pilih status santri terlebih dahulu.', 'error')
      return
    }
    submitRows([{ studentId: item.studentId, status }])
  }

  const requestSave = () => {
    if (!dirtyIds.length) return
    if (dirtyIds.length > 1) setConfirmOpen(true)
    else saveAttendance()
  }

  const branchOptions = [{ value: '', label: 'Semua Cabang' }, ...(meta?.branches || []).map((branch) => ({ value: branch.id, label: branch.name }))]

  return <div className="space-y-5">
    <PageHeader
      title="Absensi Sholat"
      description={isAdmin
        ? 'Cabang dan kategori mengikuti jadwal pengabsen aktif Anda. Pilih tanggal dan sholat, lalu catat absensi.'
        : 'Tentukan tanggal, sholat, cabang, dan kategori sekali. Seluruh santri pada filter tersebut tampil untuk dicatat sekaligus.'}
      badge={<Badge tone="leaf">{formatDateID(date)} · {prayerLabel} · {effectiveGenderLabel}</Badge>}
      actions={<>
        {isSuper && <Button variant="outline" icon={CalendarClock} onClick={() => setSettingsOpen(true)}>Kelola Jadwal & Waktu</Button>}
        {isSuper && <Button variant="outline" icon={History} onClick={() => setHistoryOpen((current) => !current)}>{historyOpen ? 'Tutup Riwayat' : 'Riwayat Pengabsen'}</Button>}
        <Button icon={Save} onClick={requestSave} disabled={!dirtyIds.length || saving}>
          Simpan Absensi{dirtyIds.length ? ` (${dirtyIds.length})` : ''}
        </Button>
      </>}
    />

    <section className="rounded-2xl border border-[#e0e9de] bg-white p-4 shadow-soft sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="Tanggal">
          <div className="mt-2 flex gap-1.5">
            <button type="button" aria-label="Tanggal sebelumnya" onClick={() => setDate((current) => shiftDate(current, -1))} className="rounded-xl border border-stone-200 p-2.5 text-stone-500 hover:bg-leaf-50"><ChevronLeft size={16}/></button>
            <input aria-label="Tanggal absensi" type="date" value={date} onChange={(event) => event.target.value && setDate(event.target.value)} className={`${inputClass} !mt-0 min-w-0 flex-1`}/>
            <button type="button" aria-label="Tanggal berikutnya" onClick={() => setDate((current) => shiftDate(current, 1))} className="rounded-xl border border-stone-200 p-2.5 text-stone-500 hover:bg-leaf-50"><ChevronRight size={16}/></button>
          </div>
        </Field>
        <Field label="Sholat">
          <FilterSelect icon={Clock3} label="" ariaLabel="Pilih sholat" value={prayerName} onChange={setPrayerName} options={SHOLAT_OPTIONS} className="!mt-2 !w-full"/>
        </Field>
        <Field label="Cabang">
          {isSuper ? <FilterSelect icon={Building2} label="" ariaLabel="Pilih cabang" value={branchId} onChange={setBranchId} options={branchOptions} className="!mt-2 !w-full"/>
            : <div className="mt-2 flex min-h-[42px] items-center gap-2 rounded-xl border border-leaf-200 bg-leaf-50 px-3 text-xs font-bold text-leaf-800"><Building2 size={14}/><span className="truncate">{branchName}</span></div>}
        </Field>
        <Field label="Kategori">
          {isSuper ? <FilterSelect icon={Users} label="" ariaLabel="Pilih kategori" value={genderLabel} onChange={(value) => onGenderChange(value)} options={[{ value: 'Ikhwan', label: 'Ikhwan' }, { value: 'Akhwat', label: 'Akhwat' }]} className="!mt-2 !w-full"/>
            : <div className="mt-2 flex min-h-[42px] items-center gap-2 rounded-xl border border-leaf-200 bg-leaf-50 px-3 text-xs font-bold text-leaf-800"><Users size={14}/><span className="truncate">{effectiveGenderLabel}</span></div>}
        </Field>
        {isAdmin && assignmentList.length > 1 && <Field label="Penugasan">
          <FilterSelect icon={CalendarClock} label="" ariaLabel="Pilih penugasan" value={selectedAssignmentId} onChange={setSelectedAssignmentId} options={assignmentList.map((item) => ({ value: item.id, label: `${item.branchName} · ${item.genderLabel} · ${item.roleLabel}` }))} className="!mt-2 !w-full"/>
        </Field>}
      </div>
      <p className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-stone-500">
        <CircleAlert size={13} className="mt-0.5 shrink-0 text-leaf-600"/>
        {isAdmin
          ? 'Cabang dan kategori dikunci dari jadwal aktif. Jika tidak ada jadwal pada tanggal ini, Anda tidak dapat mengisi absensi.'
          : 'Santri tanpa kategori pada Data Santri tidak ditampilkan di Ikhwan/Akhwat. Lengkapi kategorinya melalui halaman Data Santri agar muncul di sini.'}
      </p>
    </section>

    <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
      {summaryCards(summary).map((card) => <div key={card.label} className="rounded-2xl border border-[#e0e9de] bg-white px-3.5 py-3 shadow-soft">
        <p className="truncate text-[10px] font-bold uppercase tracking-wide text-stone-400">{card.label}</p>
        <div className="mt-1.5 flex items-end justify-between gap-2">
          <p className="font-display text-xl font-extrabold text-leaf-900">{card.value}</p>
          <Badge tone={card.tone}>{card.value}</Badge>
        </div>
      </div>)}
    </section>

    {error && <ErrorNotice message={error} onRetry={reload}/>}
    {isAdmin && assignmentError && !noAssignment && <ErrorNotice message={messageOf(assignmentError)} onRetry={() => setAssignmentNonce((current) => current + 1)}/>}

    {selected.size > 0 && <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-leaf-200 bg-leaf-50 p-3">
      <p className="mr-1 text-xs font-extrabold text-leaf-900">{selected.size} santri terpilih</p>
      <FilterSelect icon={ClipboardCheck} label="" ariaLabel="Status massal" value={bulkStatus} onChange={setBulkStatus} options={SHOLAT_INPUT_STATUSES} className="!bg-white"/>
      <Button icon={Check} onClick={applyBulkStatus}>Terapkan Status</Button>
      <Button variant="outline" onClick={() => setSelected(new Set())}>Batalkan Pilihan</Button>
    </section>}

    <section className="overflow-hidden rounded-2xl border border-[#e0e9de] bg-white shadow-soft">
      {(loading || assignmentLoading) && !data ? <LoadingState label="Memuat daftar absensi sholat..."/> : items.length === 0 ? <EmptyState
        title="Belum ada santri pada filter ini"
        desc={noAssignment
          ? 'Tidak ada jadwal pengabsen aktif pada tanggal ini. Hubungi Super Admin untuk membuat penugasan.'
          : `Tidak ada santri ${effectiveGenderLabel}${isSuper && effectiveBranchId ? ` di ${branchName}` : ''} yang dapat ditampilkan untuk ${formatDateID(date)}. Periksa kategori santri di Data Santri atau ubah filter.`}
      /> : <>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-stone-100 bg-leaf-50/60 text-[11px] font-extrabold uppercase tracking-wide text-stone-500">
                <th className="w-12 px-4 py-3">
                  <input aria-label="Pilih semua santri pada filter aktif" type="checkbox" checked={allSelected} onChange={toggleAll} className="h-4 w-4 accent-[#4F8060]"/>
                </th>
                <th className="px-4 py-3">NIS</th>
                <th className="px-4 py-3">Nama Santri</th>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Sholat</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const current = draft[item.studentId] !== undefined ? draft[item.studentId] : (item.statusRaw || '')
                const statusOptions = [...SHOLAT_INPUT_STATUSES]
                if (item.statusRaw && !statusOptions.some((option) => option.value === item.statusRaw)) {
                  statusOptions.push({ value: item.statusRaw, label: `${attendanceLabelOf(item.statusRaw)} (historis)` })
                }
                return <tr key={item.studentId} className="border-b border-stone-50 transition hover:bg-leaf-50/40">
                  <td className="px-4 py-3">
                    <input aria-label={`Pilih ${item.name}`} type="checkbox" checked={selected.has(item.studentId)} onChange={() => toggleStudent(item.studentId)} className="h-4 w-4 accent-[#4F8060]"/>
                  </td>
                  <td className="px-4 py-3 font-semibold text-stone-500">{item.nis}</td>
                  <td className="px-4 py-3 font-bold text-leaf-900">{item.name}</td>
                  <td className="px-4 py-3 text-stone-500">{item.date}</td>
                  <td className="px-4 py-3"><Badge tone="leaf">{item.prayerLabel}</Badge></td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Status ${item.name}`}
                      value={current}
                      onChange={(event) => setDraft((state) => ({ ...state, [item.studentId]: event.target.value }))}
                      className="w-32 rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs font-bold outline-none focus:border-leaf-400"
                    >
                      <option value="">Belum Diabsen</option>
                      {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <button type="button" disabled={saving} onClick={() => saveOne(item)} className="rounded-lg border border-leaf-200 px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 transition enabled:hover:bg-leaf-50 disabled:cursor-not-allowed disabled:opacity-40">Simpan</button>
                  </td>
                </tr>
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-stone-100 px-4 py-3 text-[11px] text-stone-400">
          Menampilkan {items.length} santri sesuai filter aktif. Pilih Semua hanya berlaku untuk daftar ini.
        </p>
      </>}
    </section>

    {isSuper && historyOpen && <PrayerRecorderHistory/>}

    {settingsOpen && <PrayerAssignmentPanel onClose={() => setSettingsOpen(false)}/>}

    {noAssignment && <Modal
      title="Tidak Ada Jadwal Tersedia"
      subtitle={`Tidak ditemukan penugasan pengabsen aktif untuk ${formatDateID(date)}. Hubungi Super Admin jika jadwal memang sudah dibuat.`}
      icon={CalendarClock}
      onClose={() => setAssignmentError(null)}
      footer={<>
        <Button variant="outline" onClick={() => setAssignmentError(null)}>Tutup</Button>
        <Button icon={RefreshCw} onClick={() => { setAssignmentError(null); setAssignmentNonce((current) => current + 1) }}>Muat Ulang Jadwal</Button>
      </>}
    >
      <p className="mt-5 flex items-start gap-2 text-xs leading-5 text-stone-500">
        <CircleAlert size={14} className="mt-0.5 shrink-0 text-leaf-600"/>
        Absensi tidak dapat diisi sampai ada jadwal pengabsen aktif pada tanggal yang dipilih.
      </p>
    </Modal>}

    {confirmOpen && <ConfirmDialog
      title="Simpan absensi massal?"
      description={`${dirtyIds.length} santri akan disimpan dengan status yang telah Anda pilih untuk ${formatDateID(date)} · ${prayerLabel} · ${branchName}.`}
      confirmLabel={saving ? 'Memproses...' : 'Ya, Simpan'}
      tone="primary"
      onClose={() => setConfirmOpen(false)}
      onConfirm={saveAttendance}
    />}
  </div>
}
