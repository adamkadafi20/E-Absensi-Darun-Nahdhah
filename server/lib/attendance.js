// Nilai kanonik absensi. Satu sumber untuk route absensi, meta, dan roster sholat.
// "Dzuhur" adalah nilai yang dipakai database/data historis; UI menampilkannya sebagai "Dhuhur".
export const SHOLAT_PRAYERS = ['Subuh', 'Dzuhur', 'Ashar', 'Maghrib', 'Isya']

const PRAYER_ALIASES = {
  dhuhur: 'Dzuhur',
  dhuhr: 'Dzuhur',
  subuh: 'Subuh',
  ashar: 'Ashar',
  asr: 'Ashar',
  maghrib: 'Maghrib',
  isya: 'Isya',
  isyaa: 'Isya',
}

export const normalizePrayer = (value) => {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  if (SHOLAT_PRAYERS.includes(text)) return text
  return PRAYER_ALIASES[text.toLowerCase()] || null
}

// Lima pilihan pencatatan baru. TIDAK_HADIR sengaja tidak termasuk:
// status lama tetap dibaca/ditampilkan dari data historis, tetapi tidak ditawarkan lagi.
export const SHOLAT_INPUT_STATUSES = ['HADIR', 'TERLAMBAT', 'IZIN', 'SAKIT', 'PULANG']

const STATUS_ALIASES = {
  HADIR: 'HADIR',
  IZIN: 'IZIN',
  IJIN: 'IZIN',
  SAKIT: 'SAKIT',
  TERLAMBAT: 'TERLAMBAT',
  TELAT: 'TERLAMBAT',
  PULANG: 'PULANG',
  TIDAK_HADIR: 'TIDAK_HADIR',
  'TIDAK HADIR': 'TIDAK_HADIR',
}

export const normalizeAttendanceStatus = (value, { sholatOnly = false } = {}) => {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  const status = STATUS_ALIASES[text] || STATUS_ALIASES[text.toUpperCase()] || null
  if (!status) return null
  if (sholatOnly && status === 'TIDAK_HADIR') return null
  return status
}
