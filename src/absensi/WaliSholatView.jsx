// Tampilan Wali Murid: read-only, lima waktu sholat, hanya absensi anak sendiri.
import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, CircleAlert, Clock3, ShieldCheck } from 'lucide-react'
import { api } from '../api/client'
import { useApiData } from '../api/hooks'
import { Badge, EmptyState, ErrorNotice, Field, FilterSelect, LoadingState, PageHeader, formatDateID, inputClass } from '../ui'
import { SHOLAT_OPTIONS } from '../lib/constants'

const prayerOptions = [{ value: '', label: 'Semua Waktu' }, ...SHOLAT_OPTIONS]

const jakartaDateKey = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const value = (type) => parts.find((part) => part.type === type)?.value || ''
  return `${value('year')}-${value('month')}-${value('day')}`
}

export default function WaliSholatView() {
  const [date, setDate] = useState(jakartaDateKey)
  const [prayerName, setPrayerName] = useState('')
  const query = useMemo(() => ({ date, ...(prayerName ? { prayerName } : {}) }), [date, prayerName])
  const { data, loading, error, reload } = useApiData(() => api.get('/guardian/prayer-attendance', query), [date, prayerName])

  useEffect(() => {
    const refresh = () => reload()
    window.addEventListener('resource:changed', refresh)
    window.addEventListener('resource:notify', refresh)
    return () => {
      window.removeEventListener('resource:changed', refresh)
      window.removeEventListener('resource:notify', refresh)
    }
  }, [reload])

  const rows = Array.isArray(data?.items) ? data.items : []
  const student = data?.student

  return <div className="space-y-5">
    <PageHeader
      title="Absensi Sholat Anak"
      description="Pantau kehadiran sholat anak Anda. Data hanya bisa dilihat, tidak diubah."
      badge={<Badge tone="leaf">Zona Asia/Jakarta</Badge>}
    />

    <section className="rounded-2xl border border-[#e0e9de] bg-white p-4 shadow-soft sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tanggal">
          <input aria-label="Tanggal absensi sholat" type="date" value={date} onChange={(event) => event.target.value && setDate(event.target.value)} className={`${inputClass} max-w-xs`}/>
        </Field>
        <Field label="Waktu Sholat">
          <FilterSelect icon={Clock3} label="" ariaLabel="Pilih waktu sholat" value={prayerName} onChange={setPrayerName} options={prayerOptions} className="!mt-2 !w-full"/>
        </Field>
      </div>
      <p className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-stone-500">
        <CircleAlert size={13} className="mt-0.5 shrink-0 text-leaf-600"/>
        Secara default tampil Subuh, Dhuhur, Ashar, Maghrib, dan Isya. Sebelum waktu tiba, status menampilkan tanda "-".
      </p>
    </section>

    {student && <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-leaf-200 bg-leaf-50 p-4">
      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-wide text-leaf-600">Data santri</p>
        <p className="mt-1 font-display text-lg font-extrabold text-leaf-900">{student.name}</p>
        <p className="mt-0.5 text-xs text-stone-500">NIS {student.nis || '-'}</p>
      </div>
      <Badge tone="blue"><ShieldCheck size={12}/> Akses baca saja</Badge>
    </section>}

    {error && <ErrorNotice message={error} onRetry={reload}/>}

    <section className="overflow-hidden rounded-2xl border border-[#e0e9de] bg-white shadow-soft">
      {loading && !data ? <LoadingState label="Memuat absensi sholat..."/> : rows.length === 0 ? <EmptyState
        title="Belum ada data sholat"
        desc={`Tidak ada data untuk ${formatDateID(date)}${prayerName ? ` pada ${prayerName}` : ''}.`}
      /> : <>
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 px-4 py-3 text-[11px] font-semibold text-stone-500">
          <CalendarDays size={14}/>
          <span>{formatDateID(date)}</span>
          <span className="text-stone-300">·</span>
          <span>{prayerName ? prayerName === 'Dzuhur' ? 'Dhuhur' : prayerName : 'Semua Waktu'}</span>
          {!data?.timeConfigured && <Badge tone="amber">Jam sholat belum dikonfigurasi</Badge>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-stone-100 bg-leaf-50/60 text-[11px] font-extrabold uppercase tracking-wide text-stone-500">
                <th className="px-4 py-3">Waktu Sholat</th>
                <th className="px-4 py-3">Jam</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => <tr key={row.prayerName} className="border-b border-stone-50">
                <td className="px-4 py-3 font-bold text-leaf-900">{row.prayerLabel}</td>
                <td className="px-4 py-3 font-semibold text-stone-600">{row.time || '-'}</td>
                <td className="px-4 py-3"><Badge tone={row.status === 'Hadir' ? 'green' : row.status === 'Belum Diabsen' ? 'amber' : 'neutral'}>{row.status}</Badge></td>
                <td className="px-4 py-3 text-stone-500">{row.note || '-'}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <p className="border-t border-stone-100 px-4 py-3 text-[11px] text-stone-400">
          Jam mengikuti konfigurasi cabang oleh Super Admin. Status "-"
          berarti waktu belum tiba atau jam belum dikonfigurasi.
        </p>
      </>}
    </section>
  </div>
}
