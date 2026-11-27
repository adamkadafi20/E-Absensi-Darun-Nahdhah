import { z } from 'zod'
import { HttpError } from './auth.js'

export const parseBody = (schema, body) => {
  const result = schema.safeParse(body)
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
    throw new HttpError(422, details[0]?.message || 'Data tidak valid.', 'VALIDATION_ERROR', details)
  }
  return result.data
}

export const parseQuery = (schema, query) => {
  const result = schema.safeParse(query)
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
    throw new HttpError(422, details[0]?.message || 'Parameter tidak valid.', 'VALIDATION_ERROR', details)
  }
  return result.data
}

export const idSchema = z.string().min(1, 'ID wajib diisi.')
export const optionalId = z.union([z.string().min(1), z.literal(''), z.null()]).optional().transform((value) => value || null)
export const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus berformat YYYY-MM-DD.')
export const optionalDateOnly = z.union([dateOnly, z.literal(''), z.null()]).optional().transform((value) => value || null)
export const timeOnly = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Jam harus berformat HH:MM.')
export const optionalTimeOnly = z.union([timeOnly, z.literal(''), z.null()]).optional().transform((value) => value || null)
export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
})

export const parseDate = (value) => (value ? new Date(`${value}T00:00:00.000Z`) : null)

export const dateKey = (date) => {
  if (!date) return null
  return new Date(date).toISOString().slice(0, 10)
}

export const toInt = (value, fallback = 0) => {
  const num = Number(value)
  return Number.isFinite(num) ? Math.trunc(num) : fallback
}
