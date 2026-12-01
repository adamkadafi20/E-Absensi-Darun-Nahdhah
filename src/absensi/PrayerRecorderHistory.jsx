// Riwayat absensi sholat untuk Super Admin. Filter Pengabsen memakai recordedBy
// dari database; Admin dan Wali tidak memiliki akses ke kontrol ini.
import { useEffect, useMemo, useState } from 'react'
import { Filter, History, RefreshCw } from 'lucide-react'
import { api } from '../api/client'
import { useApiData } from '../api/hooks'
import { Badge, Button, EmptyState, ErrorNotice, Field, FilterSelect, LoadingState, inputClass, toDateKey } from '../ui'
import { SHOLAT_OPTIONS, attendanceLabelOf } from '../lib/constants'

export default function PrayerRecorderHistory() {
  const [date, setDate] = useState(toDateKey)
  const [prayerName, setPrayerName] = useState('')
  const [recorderId, setRecorderId] = useState('')

  const recorders = useApiData(() => api.get('/prayer-assignments/recorders'), [])
  const query = useMemo(() => ({
    type: 'SHOLAT', date, all: 'true',
    ...(prayerName ? { prayerName } : {}),
    ...(recorderId ? { recorderId } : {}),
  }), [date, prayerName, recorderId])
  const rowsData = useApiData(() => api.get('/prayer-attendance', query), [date, prayerName, recorderId])

  useEffect(() => {
    const refresh = () => rowsData.reload()
    window.addEventListener('resource:changed', refresh)
    window.addEventListener('resource:notify', refresh)
    return () => {
      window.removeEventListener('resource:changed', refresh)
      window.removeEventListener('resource:notify', refresh)
    }
  }, [rowsData.reload])

  const recorderOptions = [
    { value: '', label: 'Semua Pengabsen' },
    ...(recorders.data?.items || []).map((user) => ({
      value: user.id,
      label: `${user.name} · ${user.roleLabel}${user.hasHistory ? ` (${user.recordCount} catatan)` : ''}`,
    })),
  ]
  const items = rowsData.data?.items || []
  const selectedRecorder = (recorders.data?.items || []).find((user) => user.id === recorderId)

  return <section className="space-y-4 rounded-2xl border border-[#e0e9de] bg-white p-4 shadow-soft sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-leaf-900"><History size={18}/> Riwayat Pengabsen</h2>
        <p className="mt-1 text-[11px] text-stone-500">Filter berdasarkan akun pencatat yang tersimpan pada data absensi.</p>
      </div>
      <Button variant="outline" icon={RefreshCw} onClick={() => rowsData.reload()}>Muat Ulang</Button>
    </div>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Field label="Tanggal">
        <input aria-label="Tanggal riwayat pengabsen" type="date" value={date} onChange={(event) => event.target.value && setDate(event.target.value)} className={`${inputClass} max-w-xs`}/>
      </Field>
      <Field label="Waktu Sholat">
        <FilterSelect icon={Filter} label="" ariaLabel="Filter sholat riwayat" value={prayerName} onChange={setPrayerName} options={[{ value: '', label: 'Semua Waktu' }, ...SHOLAT_OPTIONS]} className="!mt-2 !w-full"/>
      </Field>
      <Field label="Pengabsen">
        <FilterSelect icon={Filter} label="" ariaLabel="Filter pengabsen" value={recorderId} onChange={setRecorderId} options={recorderOptions} className="!mt-2 !w-full"/>
      </Field>
      <div className="flex items-end">
        <div className="rounded-xl border border-leaf-200 bg-leaf-50 px-3 py-2.5 text-[11px] font-bold text-leaf-800">
          {selectedRecorder ? `${selectedRecorder.recordCount} catatan oleh ${selectedRecorder.name}` : `${rowsData.data?.total ?? 0} catatan ditampilkan`}
        </div>
      </div>
    </div>

    {recorders.error && <ErrorNotice message={recorders.error} onRetry={recorders.reload}/>}
    {rowsData.error && <ErrorNotice message={rowsData.error} onRetry={rowsData.reload}/>}
    {rowsData.loading && !rowsData.data ? <LoadingState label="Memuat riwayat pengabsen..."/> : items.length === 0 ? <EmptyState
      title="Belum ada catatan pengabsen"
      desc="Tidak ada absensi sholat untuk filter tanggal, waktu, dan pengabsen ini."
    /> : <div className="overflow-x-auto rounded-xl border border-stone-100">
      <table className="w-full min-w-[720px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-stone-100 bg-leaf-50/60 text-[11px] font-extrabold uppercase tracking-wide text-stone-500">
            <th className="px-3 py-2.5">Tanggal</th>
            <th className="px-3 py-2.5">Santri</th>
            <th className="px-3 py-2.5">Sholat</th>
            <th className="px-3 py-2.5">Status</th>
            <th className="px-3 py-2.5">Pengabsen</th>
            <th className="px-3 py-2.5">Diubah</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => <tr key={item.id} className="border-b border-stone-50">
            <td className="px-3 py-2.5 text-stone-500">{item.date}</td>
            <td className="px-3 py-2.5 font-bold text-leaf-900">{item.name}<span className="ml-2 font-normal text-stone-400">{item.nis}</span></td>
            <td className="px-3 py-2.5"><Badge tone="leaf">{item.sholat}</Badge></td>
            <td className="px-3 py-2.5">{attendanceLabelOf(item.statusRaw || item.status)}</td>
            <td className="px-3 py-2.5 text-stone-600">{item.recorderName || '-'}</td>
            <td className="px-3 py-2.5 text-stone-400">{item.updatedAt ? new Date(item.updatedAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '-'}</td>
          </tr>)}
        </tbody>
      </table>
    </div>}
  </section>
}
