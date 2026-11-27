/* Reset password lokal interaktif. Password tidak pernah dicetak atau disimpan selain hash bcrypt. */
import 'dotenv/config'
import bcrypt from 'bcryptjs'
import readline from 'node:readline/promises'
import { PrismaClient } from '@prisma/client'
import { stdin as input, stdout as output } from 'node:process'
import { assertPrimaryDatabase, databaseNameFromUrl } from '../lib/db-target.js'

const prisma = new PrismaClient()
const rl = readline.createInterface({ input, output })

const askHidden = (prompt) => new Promise((resolve, reject) => {
  if (!input.isTTY) {
    resolve(rl.question(prompt))
    return
  }
  output.write(prompt)
  let value = ''
  const cleanup = () => {
    input.removeListener('data', onData)
    input.setRawMode(false)
    input.pause()
    rl.close()
  }
  const onData = (chunk) => {
    const key = String(chunk)
    if (key === '\r' || key === '\n') {
      cleanup()
      output.write('\n')
      resolve(value)
    } else if (key === '\u0003') {
      cleanup()
      output.write('\n')
      reject(new Error('Dibatalkan oleh pengguna.'))
    } else if (key === '\u007f' || key === '\b') {
      value = value.slice(0, -1)
      output.write('\b \b')
    } else if (key >= ' ') {
      value += key
      output.write('*')
    }
  }
  input.setRawMode(true)
  input.resume()
  input.on('data', onData)
})

const main = async () => {
  const database = assertPrimaryDatabase(process.env.DATABASE_URL)
  console.log(`[reset] Database target: ${databaseNameFromUrl(process.env.DATABASE_URL)} (${database})`)
  const username = process.argv[2] || (await rl.question('Username akun: ')).trim()
  if (!username) throw new Error('Username wajib diisi.')

  const user = await prisma.user.findUnique({
    where: { username },
    select: { id: true, username: true, status: true, role: { select: { name: true } } },
  })
  if (!user) throw new Error(`Akun dengan username "${username}" tidak ditemukan.`)

  const password = await askHidden('Password baru (minimal 8 karakter): ')
  if (password.length < 8) throw new Error('Password baru minimal 8 karakter.')
  if (!input.isTTY) rl.close()

  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, 12) } })
  console.log(`[reset] Password akun ${user.username} (${user.role.name}, ${user.status}) berhasil diperbarui.`)
  console.log('[reset] Password tidak ditampilkan. Akun lain tidak diubah.')
}

try {
  await main()
} catch (error) {
  console.error(`[reset] Gagal: ${error.message}`)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
