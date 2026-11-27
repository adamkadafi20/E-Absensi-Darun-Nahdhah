import { createApp } from './app.js'
import { env } from './env.js'
import { prisma } from './db.js'

const app = createApp()

const server = app.listen(env.port, () => {
  console.log(`[E-Absensi] Server berjalan di http://localhost:${env.port}`)
  console.log(`[E-Absensi] Environment: ${env.nodeEnv}`)
})

const shutdown = async (signal) => {
  console.log(`[E-Absensi] ${signal} diterima, menutup server...`)
  server.close(async () => {
    await prisma.$disconnect()
    process.exit(0)
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
