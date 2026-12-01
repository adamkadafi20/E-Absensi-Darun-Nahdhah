// Konstanta referensi dan helper tampilan yang dipakai lintas modul.

export const SURAH_LIST = [
  'Al-Fatihah', 'Al-Baqarah', 'Ali Imran', 'An-Nisa', "Al-Ma'idah", "Al-An'am", "Al-A'raf", 'Al-Anfal',
  'At-Taubah', 'Yunus', 'Hud', 'Yusuf', "Ar-Ra'd", 'Ibrahim', 'Al-Hijr', 'An-Nahl', 'Al-Isra', 'Al-Kahf',
  'Maryam', 'Taha', 'Al-Anbiya', 'Al-Hajj', "Al-Mu'minun", 'An-Nur', 'Al-Furqan', "Asy-Syu'ara", 'An-Naml',
  'Al-Qashash', 'Al-Ankabut', 'Ar-Rum', 'Luqman', 'As-Sajdah', 'Al-Ahzab', 'Saba', 'Fathir', 'Yasin',
  'Ash-Shaffat', 'Shad', 'Az-Zumar', 'Ghafir', 'Fushshilat', 'Asy-Syura', 'Az-Zukhruf', 'Ad-Dukhan',
  'Al-Jasiyah', 'Al-Ahqaf', 'Muhammad', 'Al-Fath', 'Al-Hujurat', 'Qaf', 'Adz-Dzariyat', 'Ath-Thur',
  'An-Najm', 'Al-Qamar', 'Ar-Rahman', "Al-Waqi'ah", 'Al-Hadid', 'Al-Mujadilah', 'Al-Hasyr', 'Al-Mumtahanah',
  'Ash-Shaff', "Al-Jumu'ah", 'Al-Munafiqun', 'At-Taghabun', 'Ath-Thalaq', 'At-Tahrim', 'Al-Mulk', 'Al-Qalam',
  'Al-Haqqah', "Al-Ma'arij", 'Nuh', 'Al-Jinn', 'Al-Muzzammil', 'Al-Muddaththir', 'Al-Qiyamah', 'Al-Insan',
  'Al-Mursalat', 'An-Naba', "An-Nazi'at", 'Abasa', 'At-Takwir', 'Al-Infithar', 'Al-Muthaffifin', 'Al-Insyiqaq',
  'Al-Buruj', 'Ath-Thariq', "Al-A'la", 'Al-Ghasyiyah', 'Al-Fajr', 'Al-Balad', 'Asy-Syams', 'Al-Lail',
  'Adh-Dhuha', 'Al-Insyirah', 'At-Tin', 'Al-Alaq', 'Al-Qadr', 'Al-Bayyinah', 'Az-Zalzalah', 'Al-Adiyat',
  "Al-Qari'ah", 'At-Takatsur', 'Al-Ashr', 'Al-Humazah', 'Al-Fil', 'Quraisy', 'Al-Maun', 'Al-Kautsar',
  'Al-Kafirun', 'An-Nasr', 'Al-Lahab', 'Al-Ikhlas', 'Al-Falaq', 'An-Nas',
]

export const surahLabel = (number) => number ? `${number} · ${SURAH_LIST[number - 1] || '-'}` : '-'

// Nilai Dzuhur adalah nilai kanonik di database; label UI memakai "Dhuhur".
export const PRAYERS = ['Subuh', 'Dzuhur', 'Ashar', 'Maghrib', 'Isya']
export const SHOLAT_OPTIONS = PRAYERS.map((value) => ({ value, label: value === 'Dzuhur' ? 'Dhuhur' : value }))
export const SHOLAT_INPUT_STATUSES = [
  { value: 'HADIR', label: 'Hadir', tone: 'green' },
  { value: 'TERLAMBAT', label: 'Telat', tone: 'amber' },
  { value: 'IZIN', label: 'Izin', tone: 'amber' },
  { value: 'SAKIT', label: 'Sakit', tone: 'blue' },
  { value: 'PULANG', label: 'Pulang', tone: 'neutral' },
]
export const ATTENDANCE_OPTIONS = [
  ...SHOLAT_INPUT_STATUSES,
  { value: 'TIDAK_HADIR', label: 'Tidak Hadir (historis)', tone: 'red' },
]
export const TAHFIDZ_CATEGORIES = [
  { value: 'MURAJAAH', label: "Muraja'ah" },
  { value: 'ZIYADAH', label: 'Ziyadah' },
]
export const TAHFIDZ_METHODS = [
  { value: 'BINNADZAR', label: 'Binnadzar' },
  { value: 'BIL_GHAIB', label: 'Bil Ghaib' },
]
export const TAHFIDZ_ASSESSMENTS = [
  { value: 'LANCAR', label: 'Lancar', tone: 'green' },
  { value: 'KURANG_LANCAR', label: 'Kurang Lancar', tone: 'amber' },
  { value: 'TIDAK_LANCAR', label: 'Tidak Lancar', tone: 'red' },
]
export const REPORT_STATUSES = [
  { value: 'DRAFT', label: 'Draft', tone: 'neutral' },
  { value: 'SUBMITTED', label: 'Diajukan', tone: 'amber' },
  { value: 'APPROVED', label: 'Disetujui', tone: 'green' },
  { value: 'REJECTED', label: 'Ditolak', tone: 'red' },
  { value: 'REVISION_REQUESTED', label: 'Perlu Revisi', tone: 'blue' },
]

export const statusTone = (status) => {
  const normalized = String(status || '').toUpperCase()
  if (['HADIR', 'APPROVED', 'AKTIF', 'LANCAR', 'DISETUJUI'].includes(normalized)) return 'green'
  if (['IZIN', 'TERLAMBAT', 'SUBMITTED', 'PENDING', 'MENUNGGU', 'PERLU_PERHATIAN', 'KURANG_LANCAR', 'REVISION_REQUESTED'].includes(normalized)) return 'amber'
  if (['SAKIT', 'DRAFT', 'REVISION', 'BELUM_DITENTUKAN'].includes(normalized)) return 'blue'
  if (['TIDAK_HADIR', 'REJECTED', 'NONAKTIF', 'TIDAK_LANCAR', 'DITOLAK'].includes(normalized)) return 'red'
  return 'neutral'
}

export const genderTone = (gender) => gender === 'Ikhwan' ? 'leaf' : gender === 'Akhwat' ? 'blue' : 'neutral'
export const pointTone = (points) => Number(points) > 0 ? 'green' : Number(points) < 0 ? 'red' : 'neutral'
export const attendanceLabelOf = (value) => ATTENDANCE_OPTIONS.find((item) => item.value === value)?.label || value
export const reportStatusLabelOf = (value) => REPORT_STATUSES.find((item) => item.value === value)?.label || value
export const reportStatusTone = (value) => REPORT_STATUSES.find((item) => item.value === value)?.tone || 'neutral'

export const roleLabel = (role) => ({
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Admin (Ustadz/Ustadzah)',
  WALI_MURID: 'Wali Murid',
}[role] || role)

// Nilai API bisa berupa string, objek relasi ({ id, name, status }), array,
// atau null. Helper ini menjamin hasilnya selalu child React yang valid.
export const safeText = (value, fallback = '-') => {
  if (value === null || value === undefined || value === '') return fallback
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    const items = value.map((item) => safeText(item, '')).filter(Boolean)
    return items.length ? items.join(', ') : fallback
  }
  if (typeof value === 'object') {
    return safeText(value.name ?? value.fullName ?? value.title ?? value.label ?? value.username ?? value.nis, fallback)
  }
  return fallback
}

export const formatDateTimeID = (value) => {
  if (!value) return '-'
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta',
  }).format(new Date(value))
}

export const fileExtension = (name = '') => String(name).split('.').pop()?.toLowerCase() || ''

export const isImageFile = (name = '') => ['jpg', 'jpeg', 'png', 'webp'].includes(fileExtension(name))
export const isPdfFile = (name = '') => fileExtension(name) === 'pdf'
