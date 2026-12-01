// Aturan penugasan pengabsen dan waktu sholat. Dipakai bersama oleh route
// attendance (roster + bulk) dan route prayer (jadwal, Wali, waktu sholat).
import { prisma } from '../db.js'
import { HttpError } from './auth.js'
import { attendanceLabel, displayNameOf, ROLE_LABELS, GENDER_LABELS } from './serialize.js'
import { SHOLAT_PRAYERS, normalizePrayer } from './attendance.js'
import { dateKey, parseDate } from './validate.js'

export const JAKARTA_TIMEZONE = 'Asia/Jakarta'
export const PRAYER_FIELDS = {
  Subuh: 'subuh', Dzuhur: 'dzuhur', Ashar: 'ashar', Maghrib: 'maghrib', Isya: 'isya',
}
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export const prayerLabel = (prayer) => (prayer === 'Dzuhur' ? 'Dhuhur' : prayer)

export const jakartaNow = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date())
  const value = (type) => parts.find((part) => part.type === type)?.value || ''
  return { date: `${value('year')}-${value('month')}-${value('day')}`, time: `${value('hour')}:${value('minute')}` }
}

// Waktu sholat sudah tiba jika tanggalnya lampau, atau hari ini dan jamnya terlampaui.
export const hasTimeArrived = ({ date, time, now = jakartaNow() }) => {
  if (!time || !TIME_PATTERN.test(time)) return false
  if (date < now.date) return true
  if (date > now.date) return false
  return time <= now.time
}

export const assignmentDto = (assignment) => ({
  id: assignment.id,
  userId: assignment.userId,
  userName: displayNameOf(assignment.user),
  username: assignment.user?.username || '',
  role: assignment.user?.role?.name || assignment.roleSnapshot,
  roleSnapshot: assignment.roleSnapshot,
  // Label peran diambil dari tabel Role; snapshot hanya untuk audit historis.
  roleLabel: assignment.user?.role?.description || ROLE_LABELS[assignment.user?.role?.name || assignment.roleSnapshot] || assignment.roleSnapshot,
  gender: assignment.genderCategory,
  genderLabel: GENDER_LABELS[assignment.genderCategory] || assignment.genderCategory,
  branchId: assignment.branchId,
  branchName: assignment.branch?.name || '',
  date: dateKey(assignment.assignmentDate),
  status: assignment.status,
  createdBy: assignment.createdBy,
  createdAt: assignment.createdAt,
  updatedAt: assignment.updatedAt,
})

const assignmentInclude = {
  user: { include: { role: true } },
  creator: { select: { id: true, displayName: true, name: true, username: true } },
  branch: { select: { id: true, name: true } },
}

export const findAssignments = async ({
  userId = null, date = null, from = null, to = null,
  branchId = null, gender = null, status = null, activeOnly = true,
} = {}) => {
  const where = {
    ...(status ? { status } : (activeOnly ? { status: 'AKTIF' } : {})),
    ...(userId ? { userId } : {}),
    ...(branchId ? { branchId } : {}),
    ...(gender ? { genderCategory: gender } : {}),
    ...(date ? { assignmentDate: parseDate(date) } : {}),
    ...((from || to) ? {
      assignmentDate: {
        ...(from ? { gte: parseDate(from) } : {}),
        ...(to ? { lte: parseDate(to) } : {}),
      },
    } : {}),
  }
  const rows = await prisma.prayerAttendanceAssignment.findMany({
    where, include: assignmentInclude, orderBy: [{ assignmentDate: 'asc' }, { createdAt: 'asc' }],
  })
  return rows.map(assignmentDto)
}

// Backend adalah satu-satunya sumber kewenangan Admin: penugasan aktif milik
// akun yang login pada tanggal yang diminta. Query branch/gender tidak dipercaya.
export const resolveAdminAssignment = async (req, { date, gender = null, branchId = null, assignmentId = null }) => {
  const assignments = await findAssignments({ userId: req.user.id, date })
  const noAssignment = () => new HttpError(
    403,
    'Anda belum mendapatkan jadwal sebagai pengabsen pada tanggal ini. Silakan hubungi Super Admin untuk informasi penugasan.',
    'NO_ASSIGNMENT',
    { reason: 'NO_ASSIGNMENT', date },
  )
  if (!assignments.length) throw noAssignment()
  const chosen = assignmentId
    ? assignments.find((item) => item.id === assignmentId)
    : (gender
      ? assignments.find((item) => item.gender === gender && (!branchId || item.branchId === branchId))
      : (assignments.length === 1 ? assignments[0] : null))
  if (!chosen) {
    throw new HttpError(403, 'Penugasan yang dipilih tidak valid untuk akun dan tanggal ini.', 'ASSIGNMENT_FORBIDDEN')
  }
  return { assignments, assignment: chosen }
}

export const assertRecorderAllowed = (req) => {
  if (req.role !== 'SUPER_ADMIN') {
    throw new HttpError(403, 'Filter pengabsen hanya tersedia untuk Super Admin.', 'RECORDER_FILTER_FORBIDDEN')
  }
}

export const timeConfigDto = (row, branchName = '') => ({
  id: row?.id || null,
  branchId: row?.branchId || null,
  branchName,
  subuh: row?.subuh || null,
  dzuhur: row?.dzuhur || null,
  ashar: row?.ashar || null,
  maghrib: row?.maghrib || null,
  isya: row?.isya || null,
  configured: Boolean(row),
})

export const guardianPrayerRows = ({ date, prayers, recordMap, times, now }) => prayers.map((prayer) => {
  // `times` boleh berupa map bernama sholat atau nama kolom Prisma.
  const time = times ? (times[prayer] ?? times[PRAYER_FIELDS[prayer]] ?? null) : null
  const reached = time ? hasTimeArrived({ date, time, now }) : false
  const record = recordMap.get(prayer)
  let status = '-'
  let note = null
  if (!time) note = 'Waktu sholat belum dikonfigurasi untuk cabang ini.'
  else if (!reached) note = `Belum memasuki waktu ${prayerLabel(prayer)} (${time} WIB).`
  else status = record ? attendanceLabel(record.status) : 'Belum Diabsen'
  return {
    prayerName: prayer,
    prayerLabel: prayerLabel(prayer),
    time,
    timeReached: reached,
    status,
    statusRaw: record?.status || null,
    recordedAt: record?.updatedAt || null,
    note,
  }
})

export const normalizeGuardianPrayer = (value) => {
  if (value === undefined || value === null || value === '' || value === 'Semua Waktu') return null
  const prayer = normalizePrayer(value)
  if (!prayer) throw new HttpError(422, 'Jenis sholat tidak dikenal.', 'VALIDATION_ERROR')
  return prayer
}

export const resolveGuardianPrayers = (selected) => (selected ? SHOLAT_PRAYERS.filter((prayer) => prayer === selected) : SHOLAT_PRAYERS)
