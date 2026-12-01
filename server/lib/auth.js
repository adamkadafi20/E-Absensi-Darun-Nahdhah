import jwt from 'jsonwebtoken'
import { env } from '../env.js'
import { prisma } from '../db.js'
import { displayNameOf } from './serialize.js'

// Role autentikasi kanonik. Role SANTRI sudah dihapus; data Student tetap ada.
export const ROLE_NAMES = ['SUPER_ADMIN', 'ADMIN', 'WALI_MURID']

export const publicUser = (user) => ({
  id: user.id,
  displayName: displayNameOf(user),
  // Alias kompatibilitas; identitas utama adalah displayName.
  name: displayNameOf(user),
  username: user.username,
  email: user.email,
  status: user.status,
  mustChangePassword: user.mustChangePassword ?? false,
  canTeach: user.canTeach,
  role: user.role?.name || user.role,
  roleLabel: user.role?.description || user.role,
  branch: user.branch ? { id: user.branch.id, name: user.branch.name, status: user.branch.status } : null,
  branchId: user.branchId,
})

export const signSession = (user) => jwt.sign({ sub: user.id }, env.jwtSecret, { expiresIn: `${env.sessionTtlHours}h` })

export const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: env.nodeEnv === 'production',
  maxAge: env.sessionTtlHours * 60 * 60 * 1000,
  path: '/',
})

export const clearCookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: env.nodeEnv === 'production',
  path: '/',
})

export class HttpError extends Error {
  constructor(status, message, code = 'ERROR', details = null) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)

const loadUser = async (id) => prisma.user.findUnique({
  where: { id },
  include: {
    role: true,
    branch: true,
    guardianStudents: {
      include: { student: { select: { id: true, nis: true, fullName: true, currentPoints: true } } },
    },
    portalStudent: { select: { id: true, nis: true, fullName: true, currentPoints: true } },
  },
})

export const authenticate = asyncHandler(async (req, _res, next) => {
  const token = req.cookies?.[env.cookieName]
  if (!token) throw new HttpError(401, 'Sesi tidak ditemukan. Silakan login.', 'UNAUTHENTICATED')
  let payload
  try {
    payload = jwt.verify(token, env.jwtSecret)
  } catch {
    throw new HttpError(401, 'Sesi sudah kedaluwarsa. Silakan login kembali.', 'SESSION_EXPIRED')
  }
  const user = await loadUser(payload.sub)
  if (!user || user.status !== 'AKTIF' || !ROLE_NAMES.includes(user.role.name)) {
    throw new HttpError(401, 'Akun tidak aktif atau tidak ditemukan.', 'ACCOUNT_INACTIVE')
  }
  // Kata sandi sementara (NIS) hanya boleh dipakai untuk mengganti password.
  // Guard ini dijalankan server, bukan sekadar menyembunyikan menu di frontend.
  if (user.mustChangePassword) {
    const path = String(req.originalUrl || req.url || '').split('?')[0]
    const allowed = [
      '/api/auth/me', '/auth/me',
      '/api/auth/change-password', '/auth/change-password',
      '/api/auth/logout', '/auth/logout',
    ]
    if (!allowed.includes(path)) {
      throw new HttpError(403, 'Kata sandi sementara harus diganti sebelum mengakses aplikasi.', 'PASSWORD_CHANGE_REQUIRED')
    }
  }
  req.user = user
  req.role = user.role.name
  req.studentId = req.role === 'WALI_MURID' ? user.guardianStudents?.[0]?.studentId || null : null
  if (req.role === 'WALI_MURID' && !req.studentId) {
    throw new HttpError(403, 'Akun wali murid belum terhubung ke santri. Hubungi Super Admin.', 'GUARDIAN_NOT_LINKED')
  }
  next()
})

export const requireRoles = (...roles) => (req, _res, next) => {
  if (!req.user) return next(new HttpError(401, 'Silakan login.', 'UNAUTHENTICATED'))
  if (!roles.includes(req.role)) return next(new HttpError(403, 'Anda tidak memiliki hak akses untuk aksi ini.', 'FORBIDDEN'))
  return next()
}

export const requireBranch = (req) => {
  if (req.role === 'SUPER_ADMIN') return null
  if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
  return req.user.branchId
}

export const assertBranchAccess = (req, branchId) => {
  if (req.role === 'SUPER_ADMIN') return
  if (!branchId || branchId !== req.user.branchId) {
    throw new HttpError(403, 'Anda hanya boleh mengakses data cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  }
}

export const studentScopeWhere = (req) => {
  if (req.role === 'SUPER_ADMIN') return {}
  if (req.role === 'ADMIN') {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    return { branchId: req.user.branchId }
  }
  return { id: req.studentId }
}

export const reportScopeWhere = (req) => {
  if (req.role === 'SUPER_ADMIN') return {}
  if (req.role === 'ADMIN') {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    return { branchId: req.user.branchId }
  }
  return { studentId: req.studentId, status: 'APPROVED' }
}

export const attendanceScopeWhere = (req) => {
  if (req.role === 'SUPER_ADMIN') return {}
  if (req.role === 'ADMIN') {
    if (!req.user.branchId) throw new HttpError(403, 'Akun admin belum ditugaskan ke cabang.', 'BRANCH_NOT_ASSIGNED')
    return { student: { branchId: req.user.branchId } }
  }
  return { studentId: req.studentId }
}

export const assertStudentQueryAccess = async (req, studentId) => {
  if (req.role === 'SUPER_ADMIN') return
  if (req.role === 'WALI_MURID') {
    if (studentId !== req.studentId) {
      throw new HttpError(403, 'Anda hanya boleh mengakses data santri yang terhubung dengan akun Anda.', 'STUDENT_FORBIDDEN')
    }
    return
  }
  await assertStudentAccess(req, studentId)
}

export const assertStudentAccess = async (req, studentId) => {
  const student = await prisma.student.findUnique({ where: { id: studentId }, include: { dormitory: true, branch: true } })
  if (!student) throw new HttpError(404, 'Santri tidak ditemukan.', 'STUDENT_NOT_FOUND')
  if (req.role === 'ADMIN' && student.branchId !== req.user.branchId) {
    throw new HttpError(403, 'Santri berada di luar cabang yang ditugaskan.', 'BRANCH_FORBIDDEN')
  }
  if (req.role === 'WALI_MURID' && student.id !== req.studentId) {
    throw new HttpError(403, 'Anda hanya boleh mengakses data santri yang terhubung dengan akun Anda.', 'STUDENT_FORBIDDEN')
  }
  return student
}

export const auditLog = async (client, req, { action, tableName, recordId = null, oldValues = null, newValues = null, reason = null }) => client.auditLog.create({
  data: {
    userId: req.user?.id || null,
    action,
    tableName,
    recordId,
    oldValues: oldValues ? JSON.stringify(oldValues) : null,
    newValues: newValues ? JSON.stringify(newValues) : null,
    reason,
    ipAddress: req.ip || null,
  },
})
