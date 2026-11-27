import { prisma } from '../db.js'

// Menentukan santri peserta kegiatan berdasarkan kategori gender, cabang, asrama,
// dan penugasan eksplisit pada activity_students.
export const resolveParticipants = async (activity) => {
  const explicit = await prisma.activityStudent.findMany({ where: { activityId: activity.id }, include: { student: true } })
  if (explicit.length) return explicit.map((item) => item.student)
  const gender = activity.participantCategory?.gender || null
  return prisma.student.findMany({
    where: {
      status: 'AKTIF',
      ...(gender ? { gender } : {}),
      ...(activity.branchId ? { branchId: activity.branchId } : {}),
      ...(activity.dormitoryId ? { dormitoryId: activity.dormitoryId } : {}),
    },
    orderBy: { fullName: 'asc' },
  })
}

export const syncActivityStudents = async (tx, activity) => {
  const rows = await tx.student.findMany({
    where: {
      status: 'AKTIF',
      ...(activity.participantCategory?.gender ? { gender: activity.participantCategory.gender } : {}),
      ...(activity.branchId ? { branchId: activity.branchId } : {}),
      ...(activity.dormitoryId ? { dormitoryId: activity.dormitoryId } : {}),
    },
    select: { id: true },
  })
  await tx.activityStudent.deleteMany({ where: { activityId: activity.id } })
  if (rows.length) {
    await tx.activityStudent.createMany({ data: rows.map((row) => ({ activityId: activity.id, studentId: row.id })) })
  }
}
