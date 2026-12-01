// Provisioning akun Wali Murid: satu akun untuk tepat satu santri.
// Username dan kata sandi awal memakai NIS; kata sandi selalu di-hash bcrypt.
import bcrypt from 'bcryptjs'
import { HttpError } from './auth.js'

export const WALI_ROLE = 'WALI_MURID'

export const guardianRole = async (tx) => {
  const role = await tx.role.findUnique({ where: { name: WALI_ROLE } })
  if (!role) throw new HttpError(500, 'Role WALI_MURID tidak ditemukan pada database.', 'ROLE_MISSING')
  return role
}

export const hashInitialPassword = (nis) => bcrypt.hash(String(nis), 12)

const findLinkedGuardian = async (tx, studentId) => tx.guardianStudent.findUnique({
  where: { studentId },
  include: { user: { include: { role: true } } },
})

const guardUsernameClash = async (tx, nis, expectedUserId = null) => {
  const clash = await tx.user.findUnique({
    where: { username: nis },
    include: { role: true, guardianStudents: { select: { studentId: true } } },
  })
  if (!clash || clash.id === expectedUserId) return null
  if (clash.role.name !== WALI_ROLE) {
    throw new HttpError(409, `NIS ${nis} sudah dipakai akun ${clash.role.name}. Konflik tidak dihapus otomatis.`, 'USERNAME_CONFLICT', { nis })
  }
  // Saat memigrasi akun lama, NIS tidak boleh menimpa akun Wali lain.
  // Akun bentrok dibiarkan utuh dan dilaporkan, bukan dihapus/dinonaktifkan.
  if (expectedUserId) {
    throw new HttpError(409, `NIS ${nis} sudah dipakai akun Wali lain. Konflik tidak dihapus otomatis.`, 'GUARDIAN_CONFLICT', { nis })
  }
  const linkedStudentId = clash.guardianStudents?.[0]?.studentId
  if (linkedStudentId) {
    throw new HttpError(409, `NIS ${nis} sudah terhubung ke santri lain.`, 'GUARDIAN_CONFLICT', { nis })
  }
  return clash
}

/**
 * Buat akun Wali Murid untuk santri yang baru dibuat. Dipanggil di dalam
 * transaksi yang sama dengan pembuatan Student.
 */
export const createGuardianForStudent = async (tx, student) => {
  if (!student?.nis || !student?.id) throw new HttpError(422, 'Data santri tidak lengkap untuk provisioning.', 'VALIDATION_ERROR')
  const linked = await findLinkedGuardian(tx, student.id)
  if (linked) throw new HttpError(409, 'Santri ini sudah memiliki akun Wali Murid.', 'GUARDIAN_DUPLICATE', { nis: student.nis })
  await guardUsernameClash(tx, student.nis)
  const role = await guardianRole(tx)
  const user = await tx.user.create({
    data: {
      // Akun Wali otomatis tetap berbasis NIS; nama tampilan mengikuti santri.
      name: student.fullName,
      displayName: student.fullName,
      username: student.nis,
      email: null,
      passwordHash: await hashInitialPassword(student.nis),
      roleId: role.id,
      branchId: null,
      portalStudentId: null,
      status: 'AKTIF',
      mustChangePassword: true,
      canTeach: false,
    },
  })
  await tx.guardianStudent.create({
    data: { userId: user.id, studentId: student.id, relationship: 'Wali Murid' },
  })
  return { id: user.id, username: user.username, displayName: user.displayName, studentId: student.id, status: 'created' }
}

/**
 * Provisioning santri lama. Bersifat idempoten: akun yang sudah benar tidak
 * diubah. Konflik dilempar agar diproses per santri dan dilaporkan, bukan
 * diselesaikan dengan menghapus akun lain.
 */
export const provisionExistingStudent = async (tx, studentId, { migrateLegacyUsernames = false } = {}) => {
  const student = await tx.student.findUnique({ where: { id: studentId } })
  if (!student) throw new HttpError(404, 'Santri tidak ditemukan.', 'STUDENT_NOT_FOUND')
  const linked = await findLinkedGuardian(tx, student.id)

  if (linked) {
    if (linked.user.role.name !== WALI_ROLE) {
      throw new HttpError(409, `Rel guardian santri ${student.nis} bukan WALI_MURID.`, 'GUARDIAN_ROLE_CONFLICT', { nis: student.nis })
    }
    if (linked.user.username === student.nis) {
      return { status: 'already', id: linked.user.id, username: linked.user.username, studentId: student.id }
    }
    if (!migrateLegacyUsernames) {
      return { status: 'migration_pending', id: linked.user.id, username: linked.user.username, studentId: student.id }
    }
    await guardUsernameClash(tx, student.nis, linked.user.id)
    const before = { username: linked.user.username, status: linked.user.status }
    const user = await tx.user.update({
      where: { id: linked.user.id },
      data: {
        username: student.nis,
        name: student.fullName,
        displayName: student.fullName,
        passwordHash: await hashInitialPassword(student.nis),
        mustChangePassword: true,
        status: 'AKTIF',
      },
    })
    return {
      status: 'migrated', id: user.id, username: user.username, studentId: student.id,
      before, after: { username: user.username, mustChangePassword: true, status: user.status },
    }
  }

  const unlinked = await guardUsernameClash(tx, student.nis)
  if (unlinked) {
    const before = { username: unlinked.username, status: unlinked.status }
    const role = await guardianRole(tx)
    const user = await tx.user.update({
      where: { id: unlinked.id },
      data: {
        roleId: role.id, status: 'AKTIF', mustChangePassword: true,
        passwordHash: await hashInitialPassword(student.nis), name: student.fullName, displayName: student.fullName,
      },
    })
    await tx.guardianStudent.create({
      data: { userId: user.id, studentId: student.id, relationship: 'Wali Murid' },
    })
    return {
      status: 'linked', id: user.id, username: user.username, studentId: student.id,
      before, after: { username: user.username, mustChangePassword: true, status: user.status },
    }
  }
  return createGuardianForStudent(tx, student)
}

/** Santri nonaktif → akun Wali ikut nonaktif; tidak menghapus data/relasi. */
export const syncGuardianStatus = async (tx, studentId, studentStatus) => {
  const linked = await findLinkedGuardian(tx, studentId)
  if (!linked) return null
  const next = studentStatus === 'AKTIF' ? 'AKTIF' : 'NONAKTIF'
  if (linked.user.status === next) return null
  await tx.user.update({ where: { id: linked.user.id }, data: { status: next } })
  return { id: linked.user.id, before: linked.user.status, after: next }
}
