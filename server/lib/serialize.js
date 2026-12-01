import { dateKey } from './validate.js'

export const ROLE_LABELS = { SUPER_ADMIN: 'Super Admin', ADMIN: 'Admin (Ustadz/Ustadzah)', WALI_MURID: 'Wali Murid' }
export const GENDER_LABELS = { IKHWAN: 'Ikhwan', AKHWAT: 'Akhwat' }
export const STATUS_LABELS = { AKTIF: 'Aktif', PERLU_PERHATIAN: 'Perlu perhatian', NONAKTIF: 'Nonaktif' }
export const ATTENDANCE_LABELS = { HADIR: 'Hadir', IZIN: 'Izin', SAKIT: 'Sakit', TERLAMBAT: 'Telat', TIDAK_HADIR: 'Tidak Hadir', PULANG: 'Pulang' }
export const REPORT_STATUS_LABELS = {
  DRAFT: 'Draft', SUBMITTED: 'Diajukan', APPROVED: 'Disetujui', REJECTED: 'Ditolak', REVISION_REQUESTED: 'Perlu Revisi',
}
export const REPORT_TYPE_LABELS = { PELANGGARAN: 'Pelanggaran', PRESTASI: 'Prestasi' }
export const TRANSACTION_LABELS = {
  SALDO_AWAL: 'Saldo awal', PELANGGARAN: 'Pelanggaran', PRESTASI: 'Prestasi', BONUS_PELAPOR: 'Bonus pelapor',
  KOREKSI: 'Koreksi', PENUKARAN_REWARD: 'Penukaran reward', DENDA_LAPORAN_PALSU: 'Denda laporan palsu',
}
export const TAHFIDZ_CATEGORY_LABELS = { MURAJAAH: "Muraja'ah", ZIYADAH: 'Ziyadah' }
export const TAHFIDZ_METHOD_LABELS = { BINNADZAR: 'Binnadzar', BIL_GHAIB: 'Bil Ghaib' }
export const TAHFIDZ_ASSESSMENT_LABELS = { LANCAR: 'Lancar', KURANG_LANCAR: 'Kurang Lancar', TIDAK_LANCAR: 'Tidak Lancar' }

// Identitas tampilan diambil dari kolom baru, dengan fallback ke kolom lama
// agar data yang dibuat sebelum migrasi tetap terbaca.
export const displayNameOf = (user) => user?.displayName || user?.name || user?.username || ''

export const genderLabel = (gender) => GENDER_LABELS[gender] || 'Belum Ditentukan'
export const statusLabel = (status) => STATUS_LABELS[status] || status
export const attendanceLabel = (status) => ATTENDANCE_LABELS[status] || status
export const reportStatusLabel = (status) => REPORT_STATUS_LABELS[status] || status
export const reportTypeLabel = (type) => REPORT_TYPE_LABELS[type] || type

const toSurahLabel = (surah) => surah ? String(surah) : null

export const studentDto = (student, extras = {}) => ({
  id: student.id,
  nis: student.nis,
  name: student.fullName,
  fullName: student.fullName,
  gender: genderLabel(student.gender),
  genderRaw: student.gender || null,
  branchId: student.branchId || null,
  branch: student.branch?.name || 'Belum Ditentukan',
  dormitoryId: student.dormitoryId || null,
  dorm: student.dormitory?.name || '-',
  status: statusLabel(student.status),
  statusRaw: student.status,
  birthDate: dateKey(student.birthDate),
  address: student.address || '',
  initialPoints: student.initialPoints,
  currentPoints: student.currentPoints,
  points: student.currentPoints,
  attendance: extras.attendance ?? null,
  tahfidz: extras.tahfidz ?? null,
  tahfidzJuz: extras.tahfidzJuz ?? null,
  tahfidzPages: extras.tahfidzPages ?? null,
  guardianCount: student._count?.guardians ?? extras.guardianCount ?? undefined,
  createdAt: student.createdAt,
})

export const activityDto = (activity) => ({
  id: activity.id,
  title: activity.name,
  name: activity.name,
  category: activity.participantCategory?.name || '-',
  categoryGender: activity.participantCategory?.gender || null,
  participantCategoryId: activity.participantCategoryId || null,
  participants: activity.participantCategory?.name || '-',
  date: dateKey(activity.activityDate),
  activityDate: dateKey(activity.activityDate),
  time: activity.startTime || '-',
  startTime: activity.startTime || '',
  endTime: activity.endTime || '',
  branchId: activity.branchId || null,
  branch: activity.branch?.name || 'Semua Cabang',
  dormitoryId: activity.dormitoryId || null,
  dorm: activity.dormitory?.name || 'Semua Asrama',
  location: activity.location || '',
  notes: activity.notes || '',
  description: activity.description || '',
  schedule: activity.schedule || '',
  status: activity.status === 'AKTIF' ? 'Aktif' : 'Nonaktif',
  participantNis: activity.students?.map((item) => item.student?.nis).filter(Boolean) || [],
  participantIds: activity.students?.map((item) => item.studentId) || [],
  attendanceCount: activity._count?.attendances ?? undefined,
})

export const attendanceDto = (record) => ({
  id: record.id,
  studentId: record.studentId,
  nis: record.student?.nis || '',
  name: record.student?.fullName || '',
  genderRaw: record.student?.gender || null,
  date: dateKey(record.attendanceDate),
  type: record.attendanceType,
  sholat: record.prayerName || null,
  prayerName: record.prayerName || null,
  activityId: record.activityId,
  title: record.activity?.name || null,
  eventId: record.activityId,
  status: attendanceLabel(record.status),
  statusRaw: record.status,
  notes: record.notes || '',
  recordedBy: record.recordedBy || null,
  recorderName: displayNameOf(record.recorder),
  recorderUsername: record.recorder?.username || '',
  updatedAt: record.updatedAt || null,
})

export const scheduleDto = (schedule) => ({
  id: schedule.id,
  muhafidzId: schedule.teacherId,
  teacherId: schedule.teacherId,
  muhafidzName: displayNameOf(schedule.teacher),
  branchId: schedule.branchId,
  branch: schedule.branch?.name || 'Semua Cabang',
  dormitoryId: schedule.dormitoryId,
  dorm: schedule.dormitory?.name || 'Semua Asrama',
  date: dateKey(schedule.scheduleDate),
  startTime: schedule.startTime,
  endTime: schedule.endTime,
  santriNis: schedule.students?.map((item) => item.student?.nis).filter(Boolean) || [],
  studentIds: schedule.students?.map((item) => item.studentId) || [],
  studentNames: schedule.students?.map((item) => item.student?.fullName).filter(Boolean) || [],
  createdBy: schedule.createdBy,
})

export const tahfidzRecordDto = (record) => ({
  id: record.id,
  jadwalId: record.scheduleId,
  scheduleId: record.scheduleId,
  studentId: record.studentId,
  santriNis: record.student?.nis || '',
  studentName: record.student?.fullName || '',
  genderRaw: record.student?.gender || null,
  muhafidzId: record.teacherId,
  teacherName: displayNameOf(record.teacher),
  kategori: TAHFIDZ_CATEGORY_LABELS[record.category] || record.category,
  category: record.category,
  halaman: record.pages,
  pages: record.pages,
  juz: record.juz,
  surah: record.surah,
  surahLabel: toSurahLabel(record.surah),
  noHalaman: record.pageNumber,
  pageNumber: record.pageNumber,
  keterangan: TAHFIDZ_METHOD_LABELS[record.method] || record.method,
  method: record.method,
  penilaian: TAHFIDZ_ASSESSMENT_LABELS[record.assessment] || record.assessment,
  assessment: record.assessment,
  tanggal: dateKey(record.recordDate),
  date: dateKey(record.recordDate),
  catatan: record.notes || '',
  notes: record.notes || '',
  createdAt: record.createdAt,
})

export const pointTransactionDto = (transaction) => ({
  id: transaction.id,
  studentId: transaction.studentId,
  nis: transaction.student?.nis || '',
  studentName: transaction.student?.fullName || '',
  reportId: transaction.reportId,
  type: transaction.transactionType,
  typeLabel: TRANSACTION_LABELS[transaction.transactionType] || transaction.transactionType,
  points: transaction.points,
  balanceBefore: transaction.balanceBefore,
  balanceAfter: transaction.balanceAfter,
  description: transaction.description,
  createdBy: displayNameOf(transaction.creator),
  verifiedBy: displayNameOf(transaction.verifier),
  createdAt: transaction.createdAt,
})

export const reportDto = (report) => ({
  id: report.id,
  studentId: report.studentId,
  nis: report.student?.nis || '',
  studentName: report.student?.fullName || '',
  branchId: report.branchId,
  branch: report.branch?.name || 'Belum Ditentukan',
  reporterId: report.reporterId,
  reporterName: displayNameOf(report.reporter),
  reportType: report.reportType,
  type: reportTypeLabel(report.reportType),
  violationId: report.violationId,
  violationName: report.violation?.name || null,
  violationLevelId: report.violationLevelId,
  violationLevel: report.violationLevel?.level || null,
  punishment: report.violationLevel?.punishmentDescription || null,
  achievementId: report.achievementId,
  achievementName: report.achievement?.name || null,
  reporterStudentId: report.reporterStudentId,
  reporterStudentName: report.reporterStudent?.fullName || null,
  description: report.description,
  evidencePath: report.evidencePath,
  incidentDate: dateKey(report.incidentDate),
  status: report.status,
  statusLabel: reportStatusLabel(report.status),
  submittedAt: report.submittedAt,
  reviewedBy: report.reviewedBy,
  reviewerName: report.reviewer ? displayNameOf(report.reviewer) : null,
  reviewedAt: report.reviewedAt,
  reviewNotes: report.reviewNotes || '',
  approvedPoints: report.approvedPoints,
  correctedPoints: report.correctedPoints,
  effectivePoints: report.correctedPoints ?? report.approvedPoints,
  correctionReason: report.correctionReason || '',
  correctionCount: report.correctionCount,
  createdAt: report.createdAt,
  revisions: (report.revisions || []).map((revision) => ({
    id: revision.id, reason: revision.reason, status: revision.status, createdAt: revision.createdAt,
    requestedBy: displayNameOf(revision.requester),
  })),
})

export const redemptionDto = (redemption) => ({
  id: redemption.id,
  studentId: redemption.studentId,
  nis: redemption.student?.nis || '',
  studentName: redemption.student?.fullName || '',
  rewardId: redemption.rewardId,
  rewardName: redemption.reward?.name || '',
  pointsUsed: redemption.pointsUsed,
  pointCost: redemption.reward?.pointCost,
  status: redemption.status,
  statusLabel: { PENDING: 'Menunggu', APPROVED: 'Disetujui', REJECTED: 'Ditolak' }[redemption.status] || redemption.status,
  requestedAt: redemption.requestedAt,
  reviewedBy: redemption.reviewedBy,
  reviewerName: redemption.reviewer ? displayNameOf(redemption.reviewer) : null,
  reviewedAt: redemption.reviewedAt,
  reviewNotes: redemption.reviewNotes || '',
})

export const userDto = (user) => {
  const linkedStudent = user.portalStudent || user.guardianStudents?.[0]?.student || null
  return {
    id: user.id,
    displayName: displayNameOf(user),
    // Alias untuk klien lama; selalu identik dengan displayName.
    name: displayNameOf(user),
    username: user.username,
    email: user.email ?? null,
    role: user.role?.name || user.role,
    roleLabel: ROLE_LABELS[user.role?.name] || user.role?.name,
    branchId: user.branchId,
    branch: user.branch?.name || null,
    status: user.status,
    statusLabel: user.status === 'AKTIF' ? 'Aktif' : 'Nonaktif',
    mustChangePassword: user.mustChangePassword ?? false,
    canTeach: user.canTeach,
    lastLoginAt: user.lastLoginAt,
    studentId: linkedStudent?.id || null,
    studentName: linkedStudent?.fullName || null,
    studentNis: linkedStudent?.nis || null,
    studentBranch: linkedStudent?.branch?.name || null,
    studentDormitory: linkedStudent?.dormitory?.name || null,
    studentGender: linkedStudent?.gender || null,
    studentGenderLabel: linkedStudent?.gender === 'IKHWAN' ? 'Ikhwan'
      : linkedStudent?.gender === 'AKHWAT' ? 'Akhwat' : 'Belum Ditentukan',
    portalStudentId: user.portalStudentId || user.portalStudent?.id || null,
    portalStudentName: user.portalStudent?.fullName || null,
    student: linkedStudent ? {
      id: linkedStudent.id,
      nis: linkedStudent.nis,
      fullName: linkedStudent.fullName,
      currentPoints: linkedStudent.currentPoints,
      branch: linkedStudent.branch?.name || null,
      dormitory: linkedStudent.dormitory?.name || null,
      gender: linkedStudent.gender || null,
    } : null,
    createdAt: user.createdAt,
  }
}
