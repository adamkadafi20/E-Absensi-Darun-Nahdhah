import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ArrowRight, Award, Bell, BookOpen, Building2, CalendarCheck, CalendarDays,
  Check, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, FileText, GraduationCap,
  History, House, KeyRound, LayoutDashboard, LogOut, Menu, PanelLeftClose, Settings,
  ShieldCheck, Sparkles, UserCog, UserRound, Users,
} from 'lucide-react'
import { api, messageOf } from './api/client'
import { AppContext } from './app-context'
import { roleLabel, safeText } from './lib/constants'
import {
  Button, Field, LoadingState, Modal, Toast, inputClass,
} from './ui'
import BrandLogo from './components/BrandLogo'
import DashboardPage from './pages/DashboardPage'
import {
  ApiActivitiesPage, ApiKegiatanAbsensiPage, ApiRiwayatPage,
  ApiSantriPage, ApiSholatPage, ApiTahfidzPage,
} from './pages/ApiModules'
import LaporanPoinPage from './pages/LaporanPoinPage'
import RewardPage from './pages/RewardPage'
import PelanggaranPage from './pages/PelanggaranPage'
import AsramaPage from './pages/AsramaPage'
import CabangPage from './pages/CabangPage'
import PenggunaPage from './pages/PenggunaPage'
import AuditPage from './pages/AuditPage'
import PengaturanPage from './pages/PengaturanPage'
import LearningPage from './learning/LearningPage'
import PortalPage from './learning/PortalPage'

const GENDER_MODULES = ['Data Santri', 'Absensi Sholat', 'Absensi Kegiatan', 'Tahfidz', 'Riwayat Setoran']

const NAV_GROUPS = [
  { label: 'WORKSPACE', items: [
    { name: 'Dashboard', icon: LayoutDashboard, roles: ['SUPER_ADMIN', 'ADMIN', 'WALI_MURID'] },
    { name: 'Data Santri', icon: Users, roles: ['SUPER_ADMIN', 'ADMIN'] },
    { name: 'Absensi Sholat', icon: ClipboardCheck, roles: ['SUPER_ADMIN', 'ADMIN', 'WALI_MURID'] },
    { name: 'Absensi Kegiatan', icon: CalendarCheck, roles: ['SUPER_ADMIN', 'ADMIN'] },
    { name: 'Tahfidz', icon: BookOpen, roles: ['SUPER_ADMIN', 'ADMIN', 'WALI_MURID'] },
    { name: 'Kegiatan', icon: CalendarDays, roles: ['SUPER_ADMIN', 'ADMIN'] },
    { name: 'Riwayat Setoran', icon: History, roles: ['SUPER_ADMIN', 'ADMIN', 'WALI_MURID'] },
  ] },
  { label: 'E-LEARNING', items: [
    { name: 'Kelas Belajar', icon: GraduationCap, roles: ['SUPER_ADMIN', 'ADMIN'] },
    { name: 'Progres Belajar', icon: BookOpen, roles: ['WALI_MURID'] },
  ] },
  { label: 'PEMBINAAN', items: [
    { name: 'Hukuman', icon: ShieldCheck, roles: ['SUPER_ADMIN', 'ADMIN'] },
    { name: 'Reward', icon: Award, roles: ['SUPER_ADMIN', 'ADMIN', 'WALI_MURID'] },
    { name: 'Asrama', icon: House, roles: ['SUPER_ADMIN', 'ADMIN'] },
    { name: 'Cabang', icon: Building2, roles: ['SUPER_ADMIN'] },
  ] },
  { label: 'SISTEM', items: [
    { name: 'Laporan Poin', icon: FileText, roles: ['SUPER_ADMIN', 'ADMIN', 'WALI_MURID'] },
    { name: 'Pengguna & Role', icon: UserCog, roles: ['SUPER_ADMIN'] },
    { name: 'Audit Log', icon: Activity, roles: ['SUPER_ADMIN'] },
    { name: 'Pengaturan', icon: Settings, roles: ['SUPER_ADMIN', 'ADMIN'] },
  ] },
]

function Brand({ compact = false, invert = false }) {
  return <div className="flex min-w-0 items-center gap-3">
    <BrandLogo variant="sidebar" />
    {!compact && <div className="min-w-0">
      <p className={`truncate font-display text-sm font-extrabold tracking-tight ${invert ? 'text-white' : 'text-leaf-900'}`}>E-Absensi</p>
      <p className={`mt-0.5 truncate text-[10px] font-bold uppercase tracking-[.19em] ${invert ? 'text-leaf-200' : 'text-leaf-500'}`}>Darun Nahdhah</p>
    </div>}
  </div>
}

function LoginPage({ onLogin, message, openForgotPassword }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = await api.post('/auth/login', { username, password })
      onLogin(result.user)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return <div className="min-h-screen bg-[#f5f8f3] lg:grid lg:grid-cols-[1.05fr_.95fr]">
    <div className="relative hidden overflow-hidden bg-leaf-800 p-12 text-white lg:flex lg:flex-col lg:justify-between">
      <div className="absolute inset-0 soft-grid opacity-20"/>
      <div className="absolute -right-20 top-24 h-96 w-96 rounded-full border border-white/10"/>
      <div className="absolute -right-2 top-44 h-64 w-64 rounded-full border border-white/10"/>
      <div className="relative z-10">
        <Brand invert/>
        <p className="mt-4 max-w-xs text-[10px] font-bold uppercase leading-5 tracking-[.16em] text-leaf-100/60">Pondok Pesantren Darun Nahdhah Al-Islamiyah</p>
        <p className="mt-16 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.18em]"><Sparkles size={12}/> Satu ruang untuk pembinaan santri</p>
        <h1 className="mt-6 max-w-xl font-display text-5xl font-extrabold leading-[1.12]">Menjaga disiplin.<br/><span className="text-[#a9c5a0]">Menumbuhkan</span><br/>generasi Qur’ani.</h1>
        <p className="mt-5 max-w-md text-sm leading-7 text-leaf-100/75">Pantau ibadah, kegiatan, hafalan, dan poin santri Darun Nahdhah dalam satu sistem terintegrasi.</p>
      </div>
      <div className="relative z-10 grid grid-cols-3 gap-3">
        {[['01', 'Terintegrasi'], ['02', 'Terpantau'], ['03', 'Terarah']].map(([number, title]) => <div key={number} className="border-t border-white/20 pt-3"><p className="text-xs font-bold text-[#a9c5a0]">{number}</p><p className="mt-1 text-xs text-white/75">{title}</p></div>)}
      </div>
    </div>
    <div className="flex min-h-screen items-center justify-center p-5 sm:p-10">
      <div className="w-full max-w-md">
        <div className="mb-8">
          <div className="flex items-center gap-4">
            <BrandLogo variant="login" />
            <div className="min-w-0">
              <p className="font-display text-sm font-extrabold leading-5 text-leaf-900">Pondok Pesantren<br/>Darun Nahdhah Al-Islamiyah</p>
              <p className="mt-1.5 text-[10px] font-bold uppercase tracking-[.16em] text-leaf-500">E-Absensi Darun Nahdhah</p>
            </div>
          </div>
          <p className="mt-7 text-xs font-bold uppercase tracking-[.16em] text-leaf-500">Selamat datang kembali</p>
          <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-leaf-900">Masuk ke akun Anda</h2>
          <p className="mt-2 text-sm leading-6 text-stone-500">Gunakan username dan kata sandi yang diberikan pengelola sistem.</p>
        </div>
        {message && <div className="mb-4 rounded-xl border border-leaf-200 bg-leaf-50 px-4 py-3 text-xs font-semibold text-leaf-800">{message}</div>}
        {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">{error}</div>}
        <form onSubmit={submit} className="space-y-4">
          <Field label="Username">
            <div className="relative">
              <UserRound className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" size={16}/>
              <input required autoFocus value={username} onChange={(event) => setUsername(event.target.value)} type="text" autoComplete="username" className="w-full rounded-xl border border-stone-200 bg-white py-3.5 pl-10 pr-4 text-sm outline-none transition focus:border-leaf-400 focus:ring-4 focus:ring-leaf-100" placeholder="Masukkan username"/>
            </div>
          </Field>
          <Field label="Kata sandi">
            <div className="relative">
              <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" size={16}/>
              <input required value={password} onChange={(event) => setPassword(event.target.value)} type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="w-full rounded-xl border border-stone-200 bg-white py-3.5 pl-10 pr-16 text-sm outline-none transition focus:border-leaf-400 focus:ring-4 focus:ring-leaf-100" placeholder="Masukkan kata sandi"/>
              <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-leaf-600">{showPassword ? 'Sembunyikan' : 'Lihat'}</button>
            </div>
          </Field>
          <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-leaf-800 disabled:opacity-60">
            {busy ? 'Memeriksa...' : 'Masuk ke Dashboard'}<ArrowRight size={16}/>
          </button>
        </form>
        <div className="mt-5 flex flex-wrap items-start gap-2 rounded-xl border border-[#e0e9de] bg-white px-4 py-3 text-[11px] leading-5 text-stone-500">
          <CircleHelp size={14} className="mt-0.5 shrink-0 text-leaf-600"/>
          <span className="flex-1">Akun belum aktif? Hubungi Super Admin.</span>
          <button type="button" onClick={openForgotPassword} className="font-bold text-leaf-700 hover:underline">Lupa kata sandi?</button>
        </div>
        <p className="mt-10 text-center text-[10px] text-stone-400">© 2026 Pondok Pesantren Darun Nahdhah Al-Islamiyah · E-Absensi</p>
      </div>
    </div>
  </div>
}

function ForgotPasswordModal({ onClose, notify }) {
  const [identifier, setIdentifier] = useState('')
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [requested, setRequested] = useState(false)
  const [busy, setBusy] = useState(false)

  const requestToken = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await api.post('/auth/forgot-password', { identifier })
      setMessage(result.message)
      setRequested(true)
      if (result.devToken) {
        setToken(result.devToken)
        notify('Token development tersedia; masukkan pada langkah berikutnya.', 'info')
      }
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const resetPassword = async (event) => {
    event.preventDefault()
    setError('')
    if (password !== confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak sama.')
      return
    }
    setBusy(true)
    try {
      const result = await api.post('/auth/reset-password', { token, password })
      notify(result.message || 'Kata sandi berhasil diatur ulang.')
      onClose()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return <Modal
    title="Pulihkan Kata Sandi"
    subtitle={requested ? 'Masukkan token dan kata sandi baru Anda.' : 'Masukkan username atau email akun Anda.'}
    icon={KeyRound}
    onClose={onClose}
    footer={<Button variant="outline" onClick={onClose} disabled={busy}>Tutup</Button>}
  >
    {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{error}</div>}
    {message && <div className="mt-4 rounded-xl border border-leaf-200 bg-leaf-50 px-3.5 py-3 text-[11px] font-semibold text-leaf-800">{message}</div>}
    {!requested ? <form onSubmit={requestToken} className="mt-5 space-y-4">
      <Field label="Username atau email" required>
        <input required autoFocus value={identifier} onChange={(event) => setIdentifier(event.target.value)} className={inputClass} placeholder="Masukkan username atau email"/>
      </Field>
      <Button type="submit" disabled={busy}>{busy ? 'Mengirim...' : 'Kirim Token'}</Button>
    </form> : <form onSubmit={resetPassword} className="mt-5 space-y-4">
      <Field label="Token pengaturan ulang" required>
        <input required value={token} onChange={(event) => setToken(event.target.value)} className={inputClass} placeholder="Tempel token dari email / mode development"/>
      </Field>
      <Field label="Kata sandi baru (minimal 8 karakter)" required>
        <input required minLength={8} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass}/>
      </Field>
      <Field label="Ulangi kata sandi baru" required>
        <input required minLength={8} type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className={inputClass}/>
      </Field>
      <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}</Button>
    </form>}
  </Modal>
}

function ChangePasswordModal({ onClose, onSuccess, notify }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (form.newPassword !== form.confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak sama.')
      return
    }
    setBusy(true)
    try {
      const result = await api.post('/auth/change-password', { currentPassword: form.currentPassword, newPassword: form.newPassword })
      notify(result.message || 'Kata sandi berhasil diubah.')
      onSuccess()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return <Modal title="Ganti Kata Sandi" subtitle="Setelah berhasil, sesi berakhir dan Anda perlu login kembali." icon={KeyRound} onClose={onClose} onSubmit={submit} footer={<>
    <Button variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
    <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Kata Sandi'}</Button>
  </>}>
    {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{error}</div>}
    <div className="mt-5 space-y-4">
      <Field label="Kata sandi saat ini" required>
        <input required type="password" autoComplete="current-password" value={form.currentPassword} onChange={(event) => setForm({ ...form, currentPassword: event.target.value })} className={inputClass}/>
      </Field>
      <Field label="Kata sandi baru (minimal 8 karakter)" required>
        <input required minLength={8} type="password" autoComplete="new-password" value={form.newPassword} onChange={(event) => setForm({ ...form, newPassword: event.target.value })} className={inputClass}/>
      </Field>
      <Field label="Ulangi kata sandi baru" required>
        <input required minLength={8} type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} className={inputClass}/>
      </Field>
    </div>
  </Modal>
}

// Login pertama dengan password sementara NIS: hanya halaman ganti password
// yang dirender. Backend juga memblokir endpoint lain selama flag ini aktif.
function ForcePasswordChangePage({ onSuccess, notify }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (form.newPassword.length < 8) {
      setError('Password baru minimal 8 karakter.')
      return
    }
    if (form.newPassword !== form.confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak sama.')
      return
    }
    setBusy(true)
    try {
      const result = await api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      })
      notify(result.message || 'Password berhasil diganti. Silakan login kembali.')
      onSuccess()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return <div className="flex min-h-screen items-center justify-center bg-[#f5f8f3] p-5">
    <div className="w-full max-w-md rounded-3xl border border-[#e0e9de] bg-white p-6 shadow-soft sm:p-8">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-leaf-100 text-leaf-700"><KeyRound size={20}/></div>
      <p className="mt-5 text-[10px] font-bold uppercase tracking-[.16em] text-leaf-500">Keamanan akun</p>
      <h2 className="mt-2 font-display text-2xl font-extrabold text-leaf-900">Ganti Password Pertama Kali</h2>
      <p className="mt-2 text-xs leading-6 text-stone-500">
        Akun Wali Murid menggunakan NIS sebagai password sementara. Buat password baru minimal 8 karakter sebelum membuka dashboard.
      </p>
      {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{error}</div>}
      <form onSubmit={submit} className="mt-5 space-y-4">
        <Field label="Password sementara (NIS)" required>
          <input required autoFocus type="password" autoComplete="current-password" value={form.currentPassword} onChange={(event) => setForm({ ...form, currentPassword: event.target.value })} className={inputClass}/>
        </Field>
        <Field label="Password baru (minimal 8 karakter)" required>
          <input required minLength={8} type="password" autoComplete="new-password" value={form.newPassword} onChange={(event) => setForm({ ...form, newPassword: event.target.value })} className={inputClass}/>
        </Field>
        <Field label="Ulangi password baru" required>
          <input required minLength={8} type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} className={inputClass}/>
        </Field>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Menyimpan...' : 'Simpan Password Baru'}</Button>
      </form>
    </div>
  </div>
}

export default function App() {
  const [session, setSession] = useState(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [authMessage, setAuthMessage] = useState('')
  const [meta, setMeta] = useState(null)
  const [students, setStudents] = useState([])
  const [activities, setActivities] = useState([])
  const [dataLoading, setDataLoading] = useState(false)
  const [dataError, setDataError] = useState('')
  const [page, setPage] = useState('Dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [expandedGenderMenus, setExpandedGenderMenus] = useState({})
  const [genderByModule, setGenderByModule] = useState({})
  const [notifications, setNotifications] = useState([])
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false)
  const [toast, setToast] = useState(null)
  const sessionRef = useRef(null)
  sessionRef.current = session

  const notify = useCallback((message, tone = 'success') => setToast({ message, tone, id: Date.now() }), [])
  const navigate = useCallback((nextPage) => { setPage(nextPage); setSidebarOpen(false) }, [])

  useEffect(() => {
    let active = true
    api.get('/auth/me')
      .then((result) => { if (active) setSession(result.user) })
      .catch(() => {})
      .finally(() => { if (active) setSessionLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const handler = () => {
      if (sessionRef.current) {
        setSession(null)
        setAuthMessage('Sesi Anda berakhir. Silakan login kembali.')
        setPage('Dashboard')
      }
    }
    window.addEventListener('auth:expired', handler)
    return () => window.removeEventListener('auth:expired', handler)
  }, [])

  const refreshMeta = useCallback(async () => {
    const result = await api.get('/meta')
    setMeta(result)
    return result
  }, [])

  const refreshStudents = useCallback(async () => {
    const result = await api.get('/students', { all: 1 })
    const items = Array.isArray(result.items) ? result.items : []
    setStudents(items)
    return items
  }, [])

  const refreshActivities = useCallback(async () => {
    const currentRole = sessionRef.current?.role
    if (currentRole === 'WALI_MURID') return []
    const result = await api.get('/activities', { all: 1 })
    const items = Array.isArray(result.items) ? result.items : []
    setActivities(items)
    return items
  }, [])

  const refreshNotifications = useCallback(async () => {
    try {
      const result = await api.get('/notifications')
      setNotifications(Array.isArray(result.items) ? result.items : [])
    } catch {
      setNotifications([])
    }
  }, [])

  const loadAppData = useCallback(async () => {
    setDataLoading(true)
    setDataError('')
    const jobs = [refreshMeta(), refreshStudents(), refreshNotifications()]
    const currentRole = sessionRef.current?.role
    if (currentRole !== 'WALI_MURID') jobs.push(refreshActivities())
    const results = await Promise.allSettled(jobs)
    const rejected = results.find((result) => result.status === 'rejected')
    if (rejected) setDataError(messageOf(rejected.reason))
    setDataLoading(false)
  }, [refreshMeta, refreshStudents, refreshActivities, refreshNotifications])

  useEffect(() => {
    const handler = (event) => {
      const detail = event.detail || {}
      if (detail.message) notify(detail.message, detail.tone || 'success')
      if (sessionRef.current) loadAppData()
    }
    window.addEventListener('resource:notify', handler)
    return () => window.removeEventListener('resource:notify', handler)
  }, [notify, loadAppData])

  useEffect(() => {
    if (!session) {
      setMeta(null)
      setStudents([])
      setActivities([])
      setNotifications([])
      return
    }
    loadAppData()
  }, [session, loadAppData])

  useEffect(() => {
    if (page !== 'Dashboard' && GENDER_MODULES.includes(page) && !genderByModule[page]) {
      setExpandedGenderMenus((current) => ({ ...current, [page]: true }))
    }
  }, [page, genderByModule])

  const role = session?.role
  const isSuper = role === 'SUPER_ADMIN'
  const isAdmin = role === 'ADMIN'
  const isWali = role === 'WALI_MURID'
  const permissions = session?.permissions || []
  const can = useCallback((permission) => permissions.includes('*') || permissions.includes(permission), [permissions])

  const navGroups = useMemo(() => NAV_GROUPS
    .map((group) => ({ ...group, items: group.items.filter((item) => item.roles.includes(role)) }))
    .filter((group) => group.items.length), [role])

  const allowedPages = useMemo(() => new Set(navGroups.flatMap((group) => group.items.map((item) => item.name))), [navGroups])
  const dashboardTitle = isSuper ? 'Dashboard Super Admin' : isAdmin ? 'Dashboard Admin' : 'Dashboard Wali'
  const pageTitle = page === 'Dashboard' ? dashboardTitle : page

  useEffect(() => {
    if (session && !allowedPages.has(page)) setPage('Dashboard')
  }, [session, page, allowedPages])

  const setGender = (module, value) => setGenderByModule((current) => ({ ...current, [module]: value }))
  const unreadCount = notifications.filter((item) => !item.readAt).length

  const markNotification = async (item) => {
    try {
      await api.post(`/notifications/${item.id}/read`)
      setNotifications((current) => current.map((entry) => entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry))
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }

  const markAllNotifications = async () => {
    try {
      await api.post('/notifications/read-all')
      setNotifications((current) => current.map((entry) => ({ ...entry, readAt: entry.readAt || new Date().toISOString() })))
      notify('Semua notifikasi ditandai sudah dibaca.')
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }

  const logout = async () => {
    try { await api.post('/auth/logout') } catch { /* sesi tetap dibersihkan di klien */ }
    setSession(null)
    setAuthMessage('Anda telah keluar dari sistem.')
    setPage('Dashboard')
    setProfileOpen(false)
  }

  if (sessionLoading) return <div className="flex min-h-screen items-center justify-center bg-[#f5f8f3]"><LoadingState label="Memeriksa sesi..."/></div>

  if (!session) return <>
    <>
      <LoginPage
        onLogin={(user) => { setAuthMessage(''); setSession(user); setPage('Dashboard') }}
        message={authMessage}
        openForgotPassword={() => setForgotPasswordOpen(true)}
      />
      {forgotPasswordOpen && <ForgotPasswordModal onClose={() => setForgotPasswordOpen(false)} notify={notify}/>}
    </>
    <Toast toast={toast} onClose={() => setToast(null)}/>
  </>

  if (session.mustChangePassword) return <>
    <ForcePasswordChangePage
      notify={notify}
      onSuccess={() => {
        setSession(null)
        setAuthMessage('Password sementara berhasil diganti. Silakan login dengan password baru Anda.')
        setPage('Dashboard')
      }}
    />
    <Toast toast={toast} onClose={() => setToast(null)}/>
  </>

  const contextValue = {
    session, user: session, role, isSuper, isAdmin, isWali, can, permissions,
    meta, students, activities, dataLoading, dataError,
    refreshMeta, refreshStudents, refreshActivities, refreshNotifications,
    notifications, unreadCount, markNotification, markAllNotifications,
    notify, navigate, page, genderByModule, setGender,
  }

  const renderPage = () => {
    if (dataLoading && !meta) return <LoadingState label="Memuat data master..."/>
    if (dataError && !meta) return <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-xs font-semibold text-rose-700">
      {dataError}
      <button type="button" onClick={loadAppData} className="ml-3 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-[11px] font-bold">Coba lagi</button>
    </div>
    switch (page) {
      case 'Dashboard': return <DashboardPage/>
      case 'Kelas Belajar': return <LearningPage/>
      case 'Progres Belajar': return <PortalPage/>
      case 'Data Santri': return <ApiSantriPage/>
      case 'Absensi Sholat': return <ApiSholatPage/>
      case 'Absensi Kegiatan': return <ApiKegiatanAbsensiPage/>
      case 'Kegiatan': return <ApiActivitiesPage/>
      case 'Tahfidz': return <ApiTahfidzPage/>
      case 'Riwayat Setoran': return <ApiRiwayatPage/>
      case 'Hukuman': return <PelanggaranPage/>
      case 'Reward': return <RewardPage/>
      case 'Asrama': return <AsramaPage/>
      case 'Cabang': return <CabangPage/>
      case 'Laporan Poin': return <LaporanPoinPage/>
      case 'Pengguna & Role': return <PenggunaPage/>
      case 'Audit Log': return <AuditPage/>
      case 'Pengaturan': return <PengaturanPage/>
      default: return <DashboardPage/>
    }
  }

  const identityName = safeText(session.displayName || session.name, 'Pengguna')
  const initials = identityName.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase()

  return <AppContext.Provider value={contextValue}>
    <div className="min-h-screen bg-[#f5f8f3] text-ink">
      {sidebarOpen && <button aria-label="Tutup menu" onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-30 bg-leaf-900/30 lg:hidden"/>}
      <aside className={`fixed inset-y-0 left-0 z-40 flex ${collapsed ? 'w-[88px]' : 'w-[260px]'} flex-col border-r border-[#dce6d8] bg-[#fafcf8] transition-all duration-200 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}>
        <div className={`flex h-[82px] items-center border-b border-[#e0e9de] ${collapsed ? 'justify-center px-3' : 'justify-between px-6'}`}>
          <Brand compact={collapsed}/>
          {!collapsed && <button onClick={() => setCollapsed(true)} aria-label="Perkecil sidebar" className="hidden rounded-lg p-2 text-stone-400 hover:bg-leaf-100 lg:block"><PanelLeftClose size={16}/></button>}
          {collapsed && <button onClick={() => setCollapsed(false)} aria-label="Perbesar sidebar" className="absolute -right-3 top-8 hidden rounded-full border border-leaf-200 bg-white p-1 text-leaf-600 shadow-sm lg:block"><ChevronRight size={12}/></button>}
        </div>
        <div className={`pt-5 ${collapsed ? 'px-3' : 'px-4'}`}>
          <div className={`flex w-full items-center gap-3 rounded-xl border border-leaf-200 bg-white p-3 ${collapsed ? 'justify-center' : ''}`}>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-leaf-100 text-leaf-700"><Building2 size={17}/></div>
            {!collapsed && <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-extrabold text-leaf-900">{identityName}</p>
              <p className="mt-1 truncate text-[10px] text-stone-400">{isSuper ? 'Super Admin · Semua Cabang' : isAdmin ? `Admin · ${safeText(session.branch, 'Cabang belum ditugaskan')}` : 'Wali Murid · Akses personal'}</p>
            </div>}
          </div>
        </div>
        <nav className="scrollbar-none mt-5 flex-1 overflow-y-auto px-4 pb-5">
          {!collapsed ? navGroups.map((group) => <div className="mb-5" key={group.label}>
            <p className="mb-2 px-3 text-[9px] font-extrabold tracking-[.18em] text-stone-400">{group.label}</p>
            <div className="space-y-1">
              {group.items.map(({ name, icon: Icon }) => {
                // Absensi Sholat memakai jadwal (Admin) atau data anak (Wali), bukan pilihan kategori manual.
                const hasGenderSubmenu = GENDER_MODULES.includes(name)
                  && !(name === 'Absensi Sholat' && role !== 'SUPER_ADMIN')

                const isExpanded = !!expandedGenderMenus[name]
                return <div key={name}>
                  <div className={`flex w-full items-center rounded-xl transition ${page === name ? 'bg-leaf-700 text-white shadow-sm' : 'text-stone-500 hover:bg-leaf-100 hover:text-leaf-800'}`}>
                    <button onClick={() => {
                      navigate(name)
                      if (hasGenderSubmenu) setExpandedGenderMenus((current) => ({ ...current, [name]: true }))
                    }} className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold">
                      <Icon size={16} strokeWidth={page === name ? 2.4 : 1.9}/><span className="flex-1">{name}</span>
                      {page === name && !hasGenderSubmenu && <span className="h-1.5 w-1.5 rounded-full bg-leaf-300"/>}
                    </button>
                    {hasGenderSubmenu && <button aria-label={`${isExpanded ? 'Tutup' : 'Buka'} pilihan ${name}`} aria-expanded={isExpanded} onClick={() => setExpandedGenderMenus((current) => ({ ...current, [name]: !current[name] }))} className={`mr-2 rounded-lg p-1.5 transition ${page === name ? 'text-leaf-100 hover:bg-white/10' : 'text-stone-400 hover:bg-white'}`}><ChevronDown size={14} className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`}/></button>}
                  </div>
                  {hasGenderSubmenu && isExpanded && <div className="ml-7 mt-1 space-y-1 border-l border-leaf-200 pl-3">
                    {(name === 'Absensi Sholat' ? ['Ikhwan', 'Akhwat'] : ['Ikhwan', 'Akhwat', 'Belum Ditentukan']).map((option) => {
                      const selected = page === name && genderByModule[name] === option
                      return <button key={option} onClick={() => { navigate(name); setGender(name, option) }} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${selected ? 'bg-leaf-100 text-leaf-800' : 'text-stone-500 hover:bg-leaf-50 hover:text-leaf-800'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${selected ? 'bg-leaf-700' : 'bg-leaf-300'}`}/>{option}
                        {selected && <Check size={12} className="ml-auto"/>}
                      </button>
                    })}
                  </div>}
                </div>
              })}
            </div>
          </div>) : navGroups.flatMap((group) => group.items).map(({ name, icon: Icon }) => <button key={name} title={name} onClick={() => navigate(name)} className={`mb-2 flex w-full items-center justify-center rounded-xl p-3 transition ${page === name ? 'bg-leaf-700 text-white' : 'text-stone-500 hover:bg-leaf-100'}`}><Icon size={18}/></button>)}
        </nav>
        <div className={`border-t border-[#e0e9de] p-4 ${collapsed ? 'px-3' : ''}`}>
          <div className={`rounded-2xl bg-leaf-100/70 p-3 ${collapsed ? 'flex justify-center' : ''}`}>
            <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-leaf-700"><ShieldCheck size={17}/></div>
              {!collapsed && <div><p className="text-[11px] font-extrabold text-leaf-900">Akses berbasis peran</p><p className="mt-1 text-[10px] text-stone-500">{safeText(roleLabel(role))}</p></div>}
            </div>
            {!collapsed && <button onClick={() => setChangePasswordOpen(true)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-leaf-200 bg-white py-2 text-[10px] font-bold text-leaf-700 hover:bg-leaf-50"><KeyRound size={12}/> Ganti kata sandi</button>}
          </div>
        </div>
      </aside>

      <div className={`app-shell min-h-screen transition-all ${collapsed ? 'lg:pl-[88px]' : 'lg:pl-[260px]'}`}>
        <header className="sticky top-0 z-20 flex h-[82px] items-center justify-between gap-4 border-b border-[#dce6d8] bg-[#f5f8f3]/90 px-4 backdrop-blur-xl sm:px-7 xl:px-9">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setSidebarOpen(true)} aria-label="Buka menu" className="rounded-xl border border-leaf-200 bg-white p-2.5 text-leaf-700 lg:hidden"><Menu size={17}/></button>
            <div className="min-w-0">
              <div className="hidden items-center gap-2 text-[10px] text-stone-400 sm:flex"><span>Darun Nahdhah</span><ChevronRight size={11}/><span className="font-bold text-leaf-700">{pageTitle}</span></div>
              <h1 className="mt-1 truncate font-display text-lg font-extrabold text-leaf-900 sm:text-xl">{pageTitle}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="relative">
              <button onClick={() => { setNotificationsOpen(!notificationsOpen); setProfileOpen(false); if (!notificationsOpen) refreshNotifications() }} aria-label="Notifikasi" className="relative rounded-xl border border-[#dce6d8] bg-white p-2.5 text-stone-500 hover:text-leaf-700">
                <Bell size={16}/>
                {unreadCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>}
              </button>
              {notificationsOpen && <div className="absolute right-0 top-12 z-30 w-80 rounded-2xl border border-leaf-100 bg-white p-4 shadow-xl">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-sm font-extrabold text-leaf-900">Notifikasi</p>
                  {unreadCount > 0 && <button onClick={markAllNotifications} className="text-[10px] font-bold text-leaf-700 hover:underline">Tandai semua dibaca</button>}
                </div>
                <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
                  {notifications.length === 0 && <p className="rounded-xl bg-leaf-50 px-3 py-4 text-center text-[11px] text-stone-500">Belum ada notifikasi.</p>}
                  {notifications.map((item) => <button key={item.id} onClick={() => markNotification(item)} className={`w-full rounded-xl border p-3 text-left transition hover:bg-leaf-50 ${item.readAt ? 'border-stone-100' : 'border-leaf-200 bg-leaf-50/60'}`}>
                    <div className="flex items-start justify-between gap-2"><p className="text-[11px] font-extrabold text-leaf-900">{safeText(item?.title)}</p>{!item.readAt && <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500"/>}</div>
                    <p className="mt-1 text-[11px] leading-5 text-stone-500">{safeText(item?.message)}</p>
                  </button>)}
                </div>
              </div>}
            </div>
            <div className="relative">
              <button onClick={() => { setProfileOpen(!profileOpen); setNotificationsOpen(false) }} className="flex items-center gap-2 rounded-xl border border-[#dce6d8] bg-white p-1.5 pr-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-leaf-700 text-[10px] font-extrabold text-white">{initials}</div>
                <div className="hidden text-left sm:block">
                  <p className="max-w-[130px] truncate text-[10px] font-extrabold text-leaf-900">{identityName}</p>
                  <p className="mt-0.5 text-[9px] text-stone-400">{safeText(roleLabel(role))}</p>
                </div>
                <ChevronDown size={13} className="text-stone-400"/>
              </button>
              {profileOpen && <div className="absolute right-0 top-12 z-30 w-64 rounded-2xl border border-leaf-100 bg-white p-3 shadow-xl">
                <div className="rounded-xl bg-leaf-50 px-3 py-3">
                  <p className="text-xs font-extrabold text-leaf-900">{identityName}</p>
                  <p className="mt-1 text-[10px] text-stone-500">@{safeText(session.username, '-')}</p>
                  <p className="mt-1 text-[10px] font-semibold text-leaf-700">{safeText(roleLabel(role))}{session.branch ? ` · ${safeText(session.branch)}` : ''}</p>
                  {isWali && session.student && <p className="mt-1 text-[10px] text-stone-500">Santri: {safeText(session.student?.fullName)} ({safeText(session.student?.nis)})</p>}
                </div>
                <div className="my-2 border-t border-stone-100"/>
                <button onClick={() => { setChangePasswordOpen(true); setProfileOpen(false) }} className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 text-xs font-bold text-stone-600 hover:bg-leaf-50"><KeyRound size={14}/> Ganti kata sandi</button>
                <button onClick={logout} className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-50"><LogOut size={14}/> Keluar</button>
              </div>}
            </div>
          </div>
        </header>
        <main className="app-main mx-auto max-w-[1600px] px-4 py-6 sm:px-7 sm:py-8 xl:px-9">
          {renderPage()}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[#dce6d8] pt-5 text-[10px] text-stone-400">
            <p>© 2026 E-Absensi Darun Nahdhah <span className="mx-1">·</span> v1.0.0</p>
            <p className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/> Terhubung database · {roleLabel(role)}</p>
          </footer>
        </main>
      </div>
      <Toast toast={toast} onClose={() => setToast(null)}/>
      {changePasswordOpen && <ChangePasswordModal
        notify={notify}
        onClose={() => setChangePasswordOpen(false)}
        onSuccess={() => { setChangePasswordOpen(false); setSession(null); setAuthMessage('Kata sandi berhasil diubah. Silakan login kembali.') }}
      />}
    </div>
  </AppContext.Provider>
}
