/* Pengirim email reset password. Token tidak pernah ditulis ke log. */
import nodemailer from 'nodemailer'
import { env } from '../env.js'

export const emailConfigured = () => Boolean(env.smtpUrl || env.smtpHost)

const createTransport = () => {
  if (env.smtpUrl) return nodemailer.createTransport(env.smtpUrl)
  return nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpSecure,
    auth: env.smtpUser ? { user: env.smtpUser, pass: env.smtpPassword } : undefined,
  })
}

export const passwordResetUrl = (token) => `${env.appOrigin}/reset-password?token=${encodeURIComponent(token)}`

export async function sendPasswordResetEmail(to, token) {
  if (!emailConfigured()) return false
  const resetUrl = passwordResetUrl(token)
  await createTransport().sendMail({
    from: env.mailFrom,
    to,
    subject: 'Atur ulang password E-Absensi Darun Nahdhah',
    text: `Gunakan tautan berikut untuk mengatur ulang password Anda (berlaku ${env.resetTokenTtlMinutes} menit):\n${resetUrl}\n\nAbaikan email ini jika Anda tidak meminta pengaturan ulang.`,
    html: `<p>Gunakan tautan berikut untuk mengatur ulang password Anda (berlaku ${env.resetTokenTtlMinutes} menit):</p><p><a href="${resetUrl}">Atur ulang password</a></p><p>Abaikan email ini jika Anda tidak meminta pengaturan ulang.</p>`,
  })
  return true
}
