import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight, Award, BookOpen, CalendarDays, CheckCircle2, ClipboardCheck, Clock3,
  FileText, HeartHandshake, House, Sparkles, TrendingDown, Users,
} from 'lucide-react'
import { api, messageOf } from '../api/client'
import { useApp } from '../app-context'
import {
  formatDateTimeID, genderTone, pointTone, reportStatusTone, safeText, statusTone,
} from '../lib/constants'
import {
  Avatar, Badge, Button, EmptyState, ErrorNotice, LoadingState, PageHeader, StatCard,
  formatDateID, formatNumber, toDateKey,
} from '../ui'
import BrandLogo from '../components/BrandLogo'

const shortDate = (value) => formatDateID(value, { day: 'numeric', month: 'short', year: 'numeric' })

function Hero({ role, session, todayLabel, timeLabel }) {
  const { navigate } = useApp()
  const isWali = role === 'WALI_MURID'
  return <div className="relative overflow-hidden rounded-[26px] bg-leaf-800 p-6 text-white md:p-8">
    <div className="absolute -right-10 -top-20 h-64 w-64 rounded-full border border-white/10" />
    <div className="absolute -right-1 top-5 h-44 w-44 rounded-full border border-white/10" />
    <div className="absolute bottom-0 right-28 h-24 w-24 rounded-full bg-leaf-500/20 blur-2xl" />
    <div className="relative z-10 max-w-2xl">
      <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.17em] text-leaf-100"><Sparkles size={12}/> Ringkasan hari ini · {todayLabel}</div>
      <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2">
        <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-70"></span><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-300"></span></span>
        <span className="text-[10px] font-extrabold uppercase tracking-[.14em] text-emerald-100">Waktu server</span>
        <span className="text-xs font-bold tabular-nums text-white">{timeLabel} WIB</span>
      </div>
      <h2 className="mt-5 font-display text-2xl font-extrabold leading-tight md:text-3xl">Assalamu’alaikum, {safeText(session.name)}</h2>
      <p className="mt-2 max-w-lg text-sm leading-6 text-leaf-100/80">Pantau kedisiplinan, aktivitas ibadah, dan perkembangan santri dari data yang tersimpan di sistem.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={() => navigate(isWali ? 'Laporan Poin' : 'Absensi Sholat')} className="!bg-white !text-leaf-800 hover:!bg-leaf-100" icon={ClipboardCheck}>{isWali ? 'Lihat Laporan' : 'Input Absensi'}</Button>
        <Button variant="ghost" onClick={() => navigate(isWali ? 'Progres Belajar' : 'Tahfidz')} className="!text-white hover:!bg-white/10" icon={ArrowRight}>{isWali ? 'Progres Belajar' : 'Buka Tahfidz'}</Button>
      </div>
    </div>
    <div className="absolute bottom-0 right-0 hidden h-full w-[36%] items-end justify-center md:flex">
      <div className="mb-[-22px] mr-10 flex h-56 w-56 items-center justify-center rounded-t-full border border-white/15 bg-white/[.06]">
        <div className="flex h-40 w-40 items-center justify-center rounded-t-full border border-white/20 bg-white/[.05]">
          <BrandLogo variant="document" size={88} className="shadow-soft" />
        </div>
      </div>
    </div>
  </div>
}

function AdminDashboard({ data }) {
  const { meta, activities, navigate } = useApp()
  const stats = data?.stats && typeof data.stats === 'object' ? data.stats : {}
  const todayActivities = Array.isArray(data?.todayActivities) ? data.todayActivities : []
  const lowPoints = Array.isArray(data?.lowPoints) ? data.lowPoints : []
  const recentReports = Array.isArray(data?.recentReports) ? data.recentReports : []
  const recentTransactions = Array.isArray(data?.recentTransactions) ? data.recentTransactions : []
  const today = toDateKey()
  const upcoming = useMemo(() => (activities || [])
    .filter((item) => item.status === 'Aktif' && item.date >= today)
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
    .slice(0, 6), [activities, today])

  return <div className="space-y-6">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Santri aktif" value={formatNumber(stats.students)} note="Data sesuai cabang akses" icon={Users} color="bg-leaf-100 text-leaf-700"/>
      <StatCard label="Kehadiran hari ini" value={stats.attendancePercent == null ? 'Belum ada' : `${stats.attendancePercent}%`} note={stats.attendanceTotal ? `${stats.attendancePresent} dari ${stats.attendanceTotal} catatan` : 'Belum ada absensi tercatat hari ini'} icon={ClipboardCheck} color="bg-[#e4efdf] text-[#4f8060]"/>
      <StatCard label="Laporan menunggu" value={formatNumber(stats.pendingReports)} note={`${stats.revisionReports} laporan perlu revisi`} icon={FileText} color="bg-[#fbf0dc] text-[#b07d2b]"/>
      <StatCard label="Reward menunggu" value={formatNumber(stats.pendingRedemptions)} note="Pengajuan penukaran reward" icon={Award} color="bg-[#fbe9e4] text-[#c1705f]"/>
    </div>

    <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
      <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="font-display text-base font-extrabold text-leaf-900">Kegiatan hari ini</h3><p className="mt-1 text-xs text-stone-500">Agenda aktif pada {formatDateID(today)}</p></div>
          <Button variant="outline" onClick={() => navigate('Kegiatan')}>Kelola kegiatan <ArrowRight size={14}/></Button>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left">
            <thead><tr className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-400"><th className="pb-3 font-bold">Kegiatan</th><th className="pb-3 font-bold">Waktu</th><th className="pb-3 font-bold">Peserta</th><th className="pb-3 font-bold">Tercatat</th></tr></thead>
            <tbody>
              {todayActivities.map((item) => <tr key={item.id} className="border-b border-stone-50 last:border-0">
                <td className="py-3.5"><p className="text-xs font-bold text-leaf-900">{item.name}</p><p className="mt-1 text-[10px] text-stone-400">{item.category} · {item.branch}</p></td>
                <td className="py-3.5 text-xs font-semibold text-stone-600">{item.startTime || '-'}{item.endTime ? `–${item.endTime}` : ''}</td>
                <td className="py-3.5 text-xs font-semibold text-stone-600">{formatNumber(item.participantCount)} santri</td>
                <td className="py-3.5"><Badge tone={item.recordedCount > 0 ? 'green' : 'neutral'}>{item.recordedCount > 0 ? `${formatNumber(item.recordedCount)} catatan` : 'Belum ada'}</Badge></td>
              </tr>)}
            </tbody>
          </table>
          {todayActivities.length === 0 && <EmptyState title="Belum ada kegiatan hari ini" desc="Tambahkan kegiatan pada menu Kegiatan agar absensi kegiatan dapat dicatat."/>}
        </div>
      </section>

      <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <div className="flex items-center gap-2"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-leaf-100 text-leaf-700"><TrendingDown size={17}/></div><div><h3 className="font-display text-base font-extrabold text-leaf-900">Poin perlu perhatian</h3><p className="mt-1 text-xs text-stone-500">Santri dengan poin pada/ di bawah ambang SP 1</p></div></div>
        <div className="mt-4 space-y-2.5">
          {lowPoints.map((student) => <button key={student.id} onClick={() => navigate('Data Santri')} className="flex w-full items-center gap-3 rounded-xl border border-stone-100 p-3 text-left transition hover:border-leaf-200 hover:bg-leaf-50/50">
            <Avatar name={student.name} tone={genderTone(student.gender)} size="sm"/>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-extrabold text-leaf-900">{student.name}</p><p className="mt-0.5 text-[10px] text-stone-400">{student.nis} · {student.dorm}</p></div>
            <Badge tone={pointTone(student.points)}>{student.points} poin</Badge>
          </button>)}
          {lowPoints.length === 0 && <p className="rounded-xl bg-leaf-50 px-3 py-5 text-center text-[11px] text-stone-500">Tidak ada santri di bawah ambang poin saat ini.</p>}
        </div>
      </section>
    </div>

    <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
      <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3"><div><h3 className="font-display text-base font-extrabold text-leaf-900">Laporan terbaru</h3><p className="mt-1 text-xs text-stone-500">Pelanggaran dan prestasi yang tercatat</p></div><Button variant="outline" onClick={() => navigate('Laporan Poin')}>Semua laporan <ArrowRight size={14}/></Button></div>
        <div className="mt-4 space-y-2.5">
          {recentReports.map((report) => <button key={report.id} onClick={() => navigate('Laporan Poin')} className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-stone-100 p-3 text-left transition hover:border-leaf-200 hover:bg-leaf-50/50">
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${report.reportType === 'PELANGGARAN' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'}`}><FileText size={16}/></div>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-extrabold text-leaf-900">{report.studentName} · {report.violationName || report.achievementName || report.type}</p><p className="mt-1 text-[10px] text-stone-400">{report.branch} · {shortDate(report.incidentDate)} · Pelapor {report.reporterName}</p></div>
            <Badge tone={reportStatusTone(report.status)}>{report.statusLabel}</Badge>
          </button>)}
          {recentReports.length === 0 && <EmptyState title="Belum ada laporan" desc="Laporan pelanggaran atau prestasi yang dibuat akan tampil di sini."/>}
        </div>
      </section>

      <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3"><div><h3 className="font-display text-base font-extrabold text-leaf-900">Agenda mendatang</h3><p className="mt-1 text-xs text-stone-500">Dari master kegiatan aktif</p></div><CalendarDays size={18} className="text-leaf-500"/></div>
        <div className="mt-4 space-y-2.5">
          {upcoming.map((activity) => <button key={activity.id} onClick={() => navigate('Kegiatan')} className="flex w-full items-start gap-3 rounded-xl border border-stone-100 p-3 text-left transition hover:bg-leaf-50/50">
            <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-leaf-100 text-leaf-800"><span className="text-[10px] font-bold uppercase">{formatDateID(activity.date, { month: 'short' })}</span><span className="text-xs font-extrabold">{formatDateID(activity.date, { day: 'numeric' })}</span></div>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-extrabold text-leaf-900">{activity.title}</p><p className="mt-1 text-[10px] text-stone-400">{activity.startTime || '-'} WIB · {activity.branch} · {activity.category}</p></div>
          </button>)}
          {upcoming.length === 0 && <p className="rounded-xl bg-leaf-50 px-3 py-5 text-center text-[11px] text-stone-500">Belum ada agenda mendatang yang tersimpan.</p>}
        </div>
        <div className="mt-4 rounded-xl bg-leaf-50 p-3.5 text-[11px] leading-5 text-stone-500">
          Cabang: {formatNumber(stats.branches)} · Asrama aktif: {formatNumber(stats.dormitories)} · Total master kegiatan: {formatNumber(meta?.activities?.length || 0)}
        </div>
      </section>
    </div>

    <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <div className="flex items-center justify-between gap-3"><div><h3 className="font-display text-base font-extrabold text-leaf-900">Mutasi poin terbaru</h3><p className="mt-1 text-xs text-stone-500">Hanya transaksi yang sudah tercatat di sistem</p></div><Button variant="outline" onClick={() => navigate('Data Santri')}>Lihat santri <ArrowRight size={14}/></Button></div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left">
          <thead><tr className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-400"><th className="pb-3 font-bold">Waktu</th><th className="pb-3 font-bold">Santri</th><th className="pb-3 font-bold">Jenis</th><th className="pb-3 font-bold">Keterangan</th><th className="pb-3 text-right font-bold">Poin</th></tr></thead>
          <tbody>
            {recentTransactions.map((transaction) => <tr key={transaction.id} className="border-b border-stone-50 last:border-0">
              <td className="py-3.5 text-[11px] text-stone-500">{formatDateTimeID(transaction.createdAt)}</td>
              <td className="py-3.5 text-xs font-bold text-leaf-900">{transaction.studentName}</td>
              <td className="py-3.5"><Badge tone="neutral">{transaction.typeLabel}</Badge></td>
              <td className="py-3.5 text-[11px] text-stone-500">{transaction.description}</td>
              <td className="py-3.5 text-right"><Badge tone={pointTone(transaction.points)}>{transaction.points > 0 ? '+' : ''}{transaction.points}</Badge></td>
            </tr>)}
          </tbody>
        </table>
        {recentTransactions.length === 0 && <EmptyState title="Belum ada mutasi poin" desc="Transaksi poin muncul setelah laporan disetujui atau reward ditukar."/>}
      </div>
    </section>
  </div>
}

function WaliDashboard({ data }) {
  const { navigate } = useApp()
  const student = data?.student && typeof data.student === 'object' ? data.student : {}
  const attendance = data?.attendance && typeof data.attendance === 'object' ? data.attendance : {}
  const threshold = data?.threshold && typeof data.threshold === 'object' ? data.threshold : { tone: 'neutral', label: '-' }
  const schedules = Array.isArray(data?.schedules) ? data.schedules : []
  const tahfidzRecords = Array.isArray(data?.tahfidzRecords) ? data.tahfidzRecords : []
  const reports = Array.isArray(data?.reports) ? data.reports : []
  const redemptions = Array.isArray(data?.redemptions) ? data.redemptions : []
  const transactions = Array.isArray(data?.transactions) ? data.transactions : []
  return <div className="space-y-5">
    <div className="relative overflow-hidden rounded-[26px] bg-[#eaf2e6] p-6 md:p-8">
      <div className="absolute -right-5 -top-12 h-48 w-48 rounded-full border border-[#c8d6c2]"/>
      <div className="relative z-10 flex flex-wrap items-center gap-4">
        <Avatar name={student.name} tone="green" size="lg"/>
        <div className="min-w-0 flex-1">
          <Badge tone="green"><CheckCircle2 size={12}/> Santri Aktif</Badge>
          <h2 className="mt-3 font-display text-2xl font-extrabold text-leaf-900">Assalamu’alaikum, {student.name}</h2>
          <p className="mt-1 text-sm text-stone-600">{student.nis} · {student.dorm} · {student.branch}</p>
        </div>
        <div className="rounded-2xl border border-white/70 bg-white/70 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Poin saat ini</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-leaf-900">{formatNumber(student.points)}</p>
          <div className="mt-1"><Badge tone={threshold.tone}>{threshold.label}</Badge></div>
        </div>
      </div>
    </div>

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Kehadiran tercatat" value={student.attendance == null ? 'Belum ada' : `${student.attendance}%`} note={`${attendance.present} hadir dari ${attendance.total} catatan`} icon={ClipboardCheck} color="bg-[#e4efdf] text-[#4f8060]"/>
      <StatCard label="Capaian tahfidz" value={student.tahfidzJuz ? `${student.tahfidzJuz} Juz` : student.tahfidzPages ? `${student.tahfidzPages} hlm` : 'Belum ada'} note="Berdasarkan setoran tercatat" icon={BookOpen} color="bg-leaf-100 text-leaf-700"/>
      <StatCard label="Laporan disetujui" value={formatNumber(reports.length)} note="Laporan terbaru yang dapat dibaca" icon={FileText} color="bg-[#fbf0dc] text-[#b07d2b]"/>
      <StatCard label="Reward ditukar" value={formatNumber(redemptions.length)} note={`${data.unreadNotifications} notifikasi belum dibaca`} icon={Award} color="bg-[#fbe9e4] text-[#c1705f]"/>
    </div>

    <div className="grid gap-5 xl:grid-cols-2">
      <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3"><div><h3 className="font-display text-base font-extrabold text-leaf-900">Jadwal tahfidz terdekat</h3><p className="mt-1 text-xs text-stone-500">Jadwal yang melibatkan santri</p></div><BookOpen size={18} className="text-leaf-500"/></div>
        <div className="mt-4 space-y-2.5">
          {schedules.map((schedule) => <div key={schedule.id} className="flex items-start gap-3 rounded-xl border border-stone-100 p-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-leaf-100 text-leaf-700"><CalendarDays size={17}/></div>
            <div className="min-w-0 flex-1"><p className="text-xs font-extrabold text-leaf-900">{formatDateID(schedule.date)}</p><p className="mt-1 text-[10px] text-stone-500">{schedule.startTime}–{schedule.endTime} WIB · {schedule.muhafidzName}</p></div>
            <Badge tone="leaf">{schedule.branch}</Badge>
          </div>)}
          {schedules.length === 0 && <p className="rounded-xl bg-leaf-50 px-3 py-5 text-center text-[11px] text-stone-500">Belum ada jadwal tahfidz mendatang.</p>}
        </div>
      </section>

      <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3"><div><h3 className="font-display text-base font-extrabold text-leaf-900">Setoran tahfidz terakhir</h3><p className="mt-1 text-xs text-stone-500">Penilaian dari Muhafidz/Muhafidzah</p></div><BookOpen size={18} className="text-leaf-500"/></div>
        <div className="mt-4 space-y-2.5">
          {tahfidzRecords.map((record) => <div key={record.id} className="flex items-start gap-3 rounded-xl border border-stone-100 p-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><BookOpen size={17}/></div>
            <div className="min-w-0 flex-1"><p className="text-xs font-extrabold text-leaf-900">{record.kategori} · {record.pages} halaman</p><p className="mt-1 text-[10px] text-stone-500">Juz {record.juz || '-'} · {record.surahLabel} · {formatDateID(record.date)}</p></div>
            <Badge tone={statusTone(record.assessment)}>{record.penilaian}</Badge>
          </div>)}
          {tahfidzRecords.length === 0 && <p className="rounded-xl bg-leaf-50 px-3 py-5 text-center text-[11px] text-stone-500">Belum ada setoran tahfidz.</p>}
        </div>
      </section>
    </div>

    <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <div className="flex items-center justify-between gap-3"><div><h3 className="font-display text-base font-extrabold text-leaf-900">Laporan disetujui</h3><p className="mt-1 text-xs text-stone-500">Hanya laporan yang sudah disetujui yang ditampilkan</p></div><Button variant="outline" onClick={() => navigate('Laporan Poin')}>Lihat semua <ArrowRight size={14}/></Button></div>
      <div className="mt-4 space-y-2.5">
        {reports.map((report) => <div key={report.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-100 p-3">
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${report.reportType === 'PELANGGARAN' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'}`}><FileText size={16}/></div>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-extrabold text-leaf-900">{report.violationName || report.achievementName || report.type}</p><p className="mt-1 text-[10px] text-stone-400">{shortDate(report.incidentDate)} · {report.description}</p></div>
          <Badge tone={pointTone(report.effectivePoints)}>{report.effectivePoints == null ? '-' : `${report.effectivePoints > 0 ? '+' : ''}${report.effectivePoints}`}</Badge>
        </div>)}
        {reports.length === 0 && <p className="rounded-xl bg-leaf-50 px-3 py-5 text-center text-[11px] text-stone-500">Belum ada laporan disetujui.</p>}
      </div>
    </section>

    <section className="rounded-2xl border border-[#e0e9de] bg-white p-5 shadow-soft">
      <div className="flex items-center justify-between gap-3"><div><h3 className="font-display text-base font-extrabold text-leaf-900">Mutasi poin</h3><p className="mt-1 text-xs text-stone-500">Riwayat poin terbaru</p></div><HeartHandshake size={18} className="text-leaf-500"/></div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left"><thead><tr className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-400"><th className="pb-3 font-bold">Waktu</th><th className="pb-3 font-bold">Jenis</th><th className="pb-3 font-bold">Keterangan</th><th className="pb-3 text-right font-bold">Poin</th></tr></thead><tbody>
          {transactions.map((transaction) => <tr key={transaction.id} className="border-b border-stone-50 last:border-0"><td className="py-3.5 text-[11px] text-stone-500">{formatDateTimeID(transaction.createdAt)}</td><td className="py-3.5"><Badge tone="neutral">{transaction.typeLabel}</Badge></td><td className="py-3.5 text-[11px] text-stone-500">{transaction.description}</td><td className="py-3.5 text-right"><Badge tone={pointTone(transaction.points)}>{transaction.points > 0 ? '+' : ''}{transaction.points}</Badge></td></tr>)}
        </tbody></table>
        {transactions.length === 0 && <EmptyState title="Belum ada mutasi poin" desc="Transaksi poin akan tampil setelah laporan disetujui atau reward ditukar."/>}
      </div>
    </section>
  </div>
}

export default function DashboardPage() {
  const { session, role, isSuper, isAdmin, isWali } = useApp()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [liveNow, setLiveNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setLiveNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    api.get('/dashboard')
      .then((result) => { if (active) setData(result) })
      .catch((err) => { if (active) setError(messageOf(err)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [role, session.student?.id])

  const todayLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(liveNow)
  const timeLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(liveNow)

  if (loading) return <LoadingState label="Memuat ringkasan dashboard..."/>
  if (error) return <ErrorNotice message={error} onRetry={() => window.location.reload()}/>
  if (!data) return <EmptyState title="Dashboard belum tersedia" desc="Muat ulang halaman untuk mengambil data terbaru."/>

  const isPersonal = isWali
  const dashboardTitle = isSuper ? 'Dashboard Super Admin' : isAdmin ? 'Dashboard Admin' : 'Dashboard Wali'

  return <div className="space-y-6">
    <PageHeader
      title={dashboardTitle}
      description={isPersonal ? 'Ringkasan perkembangan santri yang terhubung dengan akun Anda.' : 'Ringkasan operasional pondok berdasarkan data yang tercatat di sistem.'}
      breadcrumb="Workspace"
      badge={<Badge tone={isPersonal ? 'blue' : 'leaf'}>{isPersonal ? 'Akses personal' : 'Ringkasan nyata dari database'}</Badge>}
    />
    <Hero role={role} session={session} todayLabel={todayLabel} timeLabel={timeLabel}/>
    {isPersonal ? <WaliDashboard data={data}/> : <AdminDashboard data={data}/>}
  </div>
}
