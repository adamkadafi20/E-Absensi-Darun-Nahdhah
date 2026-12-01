// Kalender bulanan operasional untuk dashboard Super Admin dan Admin.
// Titik dan detail diambil dari /api/calendar/activities (data kegiatan nyata),
// bukan dari master/dummy. Tidak ada agenda maka kalender tetap tampil.
import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays, ChevronLeft, ChevronRight, Clock3, House, MapPin, Users, X,
} from 'lucide-react'
import { api } from '../api/client'
import { useApiData } from '../api/hooks'
import { Badge, EmptyState, ErrorNotice, formatDateID, toDateKey } from '../ui'

const WEEKDAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']
const monthRangeOf = (date) => {
  const year = date.getFullYear()
  const monthIndex = date.getMonth()
  const pad = (value) => String(value).padStart(2, '0')
  return {
    startDate: `${year}-${pad(monthIndex + 1)}-01`,
    endDate: `${year}-${pad(monthIndex + 1)}-${pad(new Date(year, monthIndex + 1, 0).getDate())}`,
  }
}

function ActivityCard({ activity }) {
  const participants = Array.isArray(activity.participants) ? activity.participants : []
  return <div className="rounded-2xl border border-leaf-200 bg-white p-3.5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <p className="text-xs font-extrabold leading-5 text-leaf-900">{activity.title}</p>
      <Badge tone="leaf">{activity.category || 'Kegiatan'}</Badge>
    </div>
    <div className="mt-2.5 space-y-1.5 text-[11px] leading-5 text-stone-500">
      <p className="flex items-center gap-1.5"><CalendarDays size={12} className="shrink-0 text-leaf-600"/>{formatDateID(activity.date)}</p>
      <p className="flex items-center gap-1.5"><Clock3 size={12} className="shrink-0 text-leaf-600"/>{activity.startTime || '-'}{activity.endTime ? ` – ${activity.endTime}` : ''} WIB</p>
      <p className="flex items-center gap-1.5"><House size={12} className="shrink-0 text-leaf-600"/>{activity.branch}{activity.dorm && activity.dorm !== 'Semua Asrama' ? ` · ${activity.dorm}` : ''}</p>
      {activity.location && <p className="flex items-center gap-1.5"><MapPin size={12} className="shrink-0 text-leaf-600"/>{activity.location}</p>}
    </div>
    <div className="mt-3 rounded-xl bg-leaf-50 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-leaf-800"><Users size={12}/>{activity.participantCount} peserta terdaftar</p>
      {participants.length ? (
        <ul className="mt-1.5 max-h-28 space-y-1 overflow-y-auto pr-1 text-[11px] leading-4 text-stone-600">
          {participants.map((participant) => <li key={`${activity.id}-${participant.id}`}>• {participant.name} <span className="text-stone-400">({participant.nis})</span></li>)}
        </ul>
      ) : <p className="mt-1 text-[11px] text-stone-500">Peserta belum ditentukan.</p>}
    </div>
  </div>
}

function HoverDetail({ date, activities, onClose, position }) {
  return <div
    role="dialog"
    aria-label={`Detail kegiatan ${formatDateID(date)}`}
    onMouseDown={(event) => event.stopPropagation()}
    onClick={(event) => event.stopPropagation()}
    className={`absolute z-40 w-[19rem] max-w-[calc(100vw-2.5rem)] rounded-2xl border border-leaf-200 bg-white p-3.5 shadow-2xl ${position.horizontal} ${position.vertical}`}
  >
    <div className="flex items-start justify-between gap-2 border-b border-leaf-100 pb-2.5">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-wider text-leaf-600">Agenda</p>
        <p className="mt-0.5 text-xs font-extrabold text-leaf-900">{formatDateID(date)}</p>
      </div>
      <button type="button" onClick={onClose} aria-label="Tutup detail" className="rounded-lg p-1 text-stone-400 hover:bg-leaf-100 hover:text-leaf-700"><X size={14}/></button>
    </div>
    <div className="mt-3 max-h-72 space-y-2.5 overflow-y-auto pr-1">
      {activities.map((activity) => <ActivityCard key={activity.id} activity={activity}/>)}
    </div>
  </div>
}

export default function AgendaCalendar({ note }) {
  const [viewDate, setViewDate] = useState(() => {
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })
  const [selectedDate, setSelectedDate] = useState(null)
  const [hoverDate, setHoverDate] = useState(null)
  const range = useMemo(() => monthRangeOf(viewDate), [viewDate])
  const { data, loading, error, reload } = useApiData(
    () => api.get('/calendar/activities', { startDate: range.startDate, endDate: range.endDate }),
    [range.startDate, range.endDate],
  )

  useEffect(() => {
    const reloadCalendar = () => reload()
    window.addEventListener('resource:changed', reloadCalendar)
    window.addEventListener('resource:notify', reloadCalendar)
    return () => {
      window.removeEventListener('resource:changed', reloadCalendar)
      window.removeEventListener('resource:notify', reloadCalendar)
    }
  }, [reload])

  const activities = Array.isArray(data?.items) ? data.items : []
  const byDate = useMemo(() => {
    const map = new Map()
    activities.forEach((activity) => {
      if (!activity.date) return
      const list = map.get(activity.date) || []
      list.push(activity)
      map.set(activity.date, list)
    })
    return map
  }, [activities])

  const cells = useMemo(() => {
    const year = viewDate.getFullYear()
    const monthIndex = viewDate.getMonth()
    const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7
    const start = new Date(year, monthIndex, 1 - offset)
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
      return {
        key: toDateKey(date),
        day: date.getDate(),
        inMonth: date.getMonth() === monthIndex,
        column: (offset + index) % 7,
        row: Math.floor((offset + index) / 7),
      }
    })
  }, [viewDate])

  const todayKey = toDateKey()
  const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(viewDate)
  const selectedItems = byDate.get(selectedDate) || []
  const hoverItems = hoverDate ? (byDate.get(hoverDate) || []) : []

  const goToMonth = (delta) => {
    setViewDate((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1))
    setHoverDate(null)
  }
  const goToToday = () => {
    const today = new Date()
    setViewDate(new Date(today.getFullYear(), today.getMonth(), 1))
    setSelectedDate(null)
    setHoverDate(null)
  }
  const toggleDate = (key) => {
    setSelectedDate((current) => (current === key ? null : key))
    setHoverDate(null)
  }
  const popupPosition = (cell) => ({
    horizontal: cell.column >= 4 ? 'right-0' : 'left-0',
    vertical: cell.row >= 4 ? 'bottom-full mb-2' : 'top-full mt-2',
  })

  return <section className="min-w-0 rounded-2xl border border-[#e0e9de] bg-white p-4 shadow-soft sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="font-display text-base font-extrabold text-leaf-900">Agenda mendatang</h3>
        <p className="mt-1 text-xs text-stone-500">Kalender kegiatan terjadwal dari database · {data?.total ?? 0} agenda bulan ini</p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => goToMonth(-1)} aria-label="Bulan sebelumnya" className="rounded-xl border border-leaf-200 bg-white p-2 text-leaf-700 transition hover:bg-leaf-100"><ChevronLeft size={16}/></button>
        <button type="button" onClick={goToToday} className="rounded-xl border border-leaf-200 bg-white px-3 py-2 text-[11px] font-bold text-leaf-700 transition hover:bg-leaf-100">Hari ini</button>
        <button type="button" onClick={() => goToMonth(1)} aria-label="Bulan berikutnya" className="rounded-xl border border-leaf-200 bg-white p-2 text-leaf-700 transition hover:bg-leaf-100"><ChevronRight size={16}/></button>
      </div>
    </div>

    <div className="mt-4 rounded-2xl border border-leaf-200 bg-leaf-50/50 p-2.5 sm:p-3">
      <div className="mb-2 flex items-center justify-center gap-2 sm:hidden">
        <button type="button" onClick={() => goToMonth(-1)} aria-label="Bulan sebelumnya" className="rounded-lg p-1.5 text-leaf-700"><ChevronLeft size={18}/></button>
        <button type="button" onClick={goToToday} className="rounded-lg border border-leaf-200 bg-white px-2.5 py-1 text-[11px] font-bold text-leaf-700">Hari ini</button>
        <button type="button" onClick={() => goToMonth(1)} aria-label="Bulan berikutnya" className="rounded-lg p-1.5 text-leaf-700"><ChevronRight size={18}/></button>
      </div>
      <p className="mb-2 text-center font-display text-sm font-extrabold capitalize text-leaf-900 sm:hidden">{monthLabel}</p>
      <div className="hidden grid-cols-7 gap-1 sm:grid">
        {WEEKDAYS.map((day) => <div key={day} className="pb-1 text-center text-[10px] font-extrabold uppercase tracking-wide text-leaf-600">{day.slice(0, 3)}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {cells.map((cell) => {
          const items = byDate.get(cell.key) || []
          const isToday = cell.key === todayKey
          const isSelected = cell.key === selectedDate
          const isHovered = cell.key === hoverDate && items.length > 0
          return <div
            key={cell.key}
            role="button"
            tabIndex={0}
            aria-label={`${formatDateID(cell.key)}${items.length ? `, ${items.length} kegiatan` : ''}`}
            onClick={() => toggleDate(cell.key)}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') toggleDate(cell.key) }}
            onMouseEnter={() => setHoverDate(cell.key)}
            onMouseLeave={() => setHoverDate((current) => (current === cell.key ? null : current))}
            className={`relative flex aspect-square min-h-[2.75rem] cursor-pointer flex-col items-center justify-center rounded-xl border text-center transition sm:min-h-[3.25rem] ${!cell.inMonth ? 'border-transparent bg-white/40 text-stone-300' : 'border-transparent bg-white text-leaf-900 hover:border-leaf-300 hover:bg-leaf-100'} ${isToday ? 'ring-2 ring-inset ring-leaf-600' : ''} ${isSelected ? '!border-leaf-700 !bg-leaf-700 !text-white' : ''} ${isHovered ? 'border-leaf-400' : ''}`}
          >
            <span className="text-xs font-extrabold tabular-nums sm:text-sm">{cell.day}</span>
            <span className="mt-0.5 flex h-2.5 items-center justify-center gap-0.5">
              {items.length === 1 && <span className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-leaf-600'}`}/>}
              {items.length > 1 && <>
                <span className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-leaf-600'}`}/>
                <span className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-leaf-600'}`}/>
                <span className={`ml-0.5 text-[9px] font-bold leading-none ${isSelected ? 'text-white' : 'text-leaf-700'}`}>{items.length}</span>
              </>}
            </span>
            {isHovered && !isSelected && <HoverDetail date={cell.key} activities={hoverItems} onClose={() => setHoverDate(null)} position={popupPosition(cell)}/>}
          </div>
        })}
      </div>
    </div>

    <p className="mt-3 text-center text-[11px] font-semibold capitalize text-leaf-800 sm:hidden">{monthLabel}</p>
    <div className="mt-4 rounded-2xl border border-leaf-100 bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-leaf-600">Detail agenda terpilih</p>
          <p className="mt-0.5 text-xs font-extrabold text-leaf-900">{selectedDate ? formatDateID(selectedDate) : 'Pilih tanggal pada kalender'}</p>
        </div>
        {selectedItems.length > 0 && <Badge tone="leaf">{selectedItems.length} kegiatan</Badge>}
      </div>
      {selectedItems.length ? (
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {selectedItems.map((activity) => <ActivityCard key={activity.id} activity={activity}/>)}
        </div>
      ) : <p className="mt-3 rounded-xl bg-leaf-50 px-3 py-5 text-center text-[11px] leading-5 text-stone-500">
        {loading ? 'Memuat agenda bulan ini...' : 'Belum ada agenda tersimpan pada tanggal ini. Kalender tetap dapat dinavigasi ke bulan lain.'}
      </p>}
    </div>

    {error && <div className="mt-3"><ErrorNotice message={error} onRetry={reload}/></div>}
    {note && <p className="mt-4 border-t border-stone-100 pt-3 text-[11px] leading-5 text-stone-500">{note}</p>}

    {/* Detail pada ponsel: tap tanggal membuka panel, tap lagi/tombol tutup menutup. */}
    {selectedDate && <div className="fixed inset-x-3 bottom-3 z-50 max-h-[70vh] overflow-y-auto rounded-2xl border border-leaf-200 bg-white p-4 shadow-2xl sm:hidden">
      <div className="flex items-start justify-between gap-2 border-b border-leaf-100 pb-2.5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-leaf-600">Detail agenda</p>
          <p className="mt-0.5 text-xs font-extrabold text-leaf-900">{formatDateID(selectedDate)}</p>
        </div>
        <button type="button" onClick={() => setSelectedDate(null)} aria-label="Tutup detail" className="rounded-lg p-1.5 text-stone-400 hover:bg-leaf-100"><X size={16}/></button>
      </div>
      <div className="mt-3 space-y-2.5">
        {selectedItems.length ? selectedItems.map((activity) => <ActivityCard key={activity.id} activity={activity}/>) : (
          <div className="py-4"><EmptyState title="Belum ada agenda" desc="Tidak ada kegiatan terjadwal pada tanggal ini."/></div>
        )}
      </div>
    </div>}
  </section>
}
