import multer from 'multer'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { env } from '../env.js'
import { HttpError } from './auth.js'

const uploadRoot = path.resolve(env.uploadDir)
fs.mkdirSync(uploadRoot, { recursive: true })

const allowedMime = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
const allowedExt = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf'])

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadRoot),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`)
  },
})

export const evidenceUpload = multer({
  storage,
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    if (!allowedMime.has(file.mimetype) || !allowedExt.has(ext)) {
      return cb(new HttpError(422, 'Bukti harus berupa JPG, PNG, WEBP, atau PDF.', 'INVALID_FILE_TYPE'))
    }
    return cb(null, true)
  },
})

const learningRoot = path.resolve(path.dirname(uploadRoot), 'learning')
fs.mkdirSync(learningRoot, { recursive: true })

const learningAllowedMime = new Set([
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'video/mp4', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
])
const learningAllowedExt = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.mp4', '.doc', '.docx'])

const learningStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, learningRoot),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`)
  },
})

export const learningUpload = multer({
  storage: learningStorage,
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    if (!learningAllowedMime.has(file.mimetype) || !learningAllowedExt.has(ext)) {
      return cb(new HttpError(422, 'Berkas pembelajaran harus PDF, gambar, video MP4, DOC, atau DOCX.', 'INVALID_FILE_TYPE'))
    }
    return cb(null, true)
  },
})

export const learningPathFor = (filename) => {
  if (!filename) return null
  const safeName = path.basename(String(filename))
  const resolved = path.resolve(learningRoot, safeName)
  if (!resolved.startsWith(learningRoot)) throw new HttpError(400, 'Nama berkas tidak valid.', 'INVALID_FILE_NAME')
  return resolved
}

export const uploadPathFor = (file) => (file ? path.posix.join(env.uploadDir.replace(/\\/g, '/'), file.filename) : null)

export const removeUploadedFile = (file) => {
  if (!file?.path) return
  fs.promises.unlink(file.path).catch(() => {})
}
