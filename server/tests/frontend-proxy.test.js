/* Smoke login yang benar-benar lewat konfigurasi Vite (proxy /api), bukan Supertest. */
import './env-setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createApp } from '../app.js'
import { createServer as createViteServer } from 'vite'
import viteConfig from '../../vite.config.js'
import { withApiBase } from '../../src/api/client.js'

const accounts = [
  ['SUPER_ADMIN', process.env.SEED_SUPERADMIN_USERNAME || 'superadmin', process.env.SEED_SUPERADMIN_PASSWORD || 'SuperAdmin#2026'],
  ['ADMIN', process.env.SEED_ADMIN_USERNAME || 'admin.cabang', process.env.SEED_ADMIN_PASSWORD || 'AdminCabang#2026'],
  ['WALI_MURID', process.env.SEED_WALI_USERNAME || 'wali.santri', process.env.SEED_WALI_PASSWORD || 'WaliSantri#2026'],
]

const listen = (server, host) => new Promise((resolve) => server.listen(0, host, () => resolve(server.address().port)))
const close = (server) => new Promise((resolve) => server.close(resolve))

test('login tiga role berhasil melalui frontend Vite proxy dan cookie session', async (t) => {
  // Path diproduksi oleh helper yang sama dengan src/api/client.js.
  const loginPath = withApiBase('/auth/login')
  const mePath = withApiBase('/api/auth/me')
  const logoutPath = withApiBase('/auth/logout')
  assert.equal(loginPath, '/api/auth/login')
  assert.equal(mePath, '/api/auth/me')
  assert.equal(logoutPath, '/api/auth/logout')

  const backend = createServer(createApp())
  const backendPort = await listen(backend, '127.0.0.1')
  const vite = await createViteServer({
    root: process.cwd(),
    logLevel: 'silent',
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      proxy: {
        '/api': {
          ...viteConfig.server.proxy['/api'],
          target: `http://127.0.0.1:${backendPort}`,
        },
      },
    },
  })
  await vite.listen()
  const frontendPort = vite.httpServer.address().port
  const origin = `http://127.0.0.1:${frontendPort}`
  t.after(async () => {
    await vite.close()
    await close(backend)
  })

  // A. Body kosong harus dijawab backend (422), bukan 404 dari Vite.
  const emptyBody = await fetch(`${origin}${loginPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: '',
  })
  assert.equal(emptyBody.status, 422, 'POST /api/auth/login body kosong harus 422 dari backend')
  assert.ok(emptyBody.headers.get('x-request-id'), 'Respons harus berasal dari Express (bukan Vite)')
  const emptyPayload = await emptyBody.json()
  assert.equal(emptyPayload.error.code, 'VALIDATION_ERROR')

  const page = await fetch(`${origin}/`)
  assert.equal(page.status, 200, 'Halaman frontend harus tersedia')
  assert.match(await page.text(), /<div id="root">/)

  for (const [expectedRole, username, password] of accounts) {
    const response = await fetch(`${origin}${loginPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ username, password }),
    })
    assert.equal(response.status, 200, `Login ${username} lewat Vite gagal`)
    assert.match(response.headers.get('content-type') || '', /application\/json/)
    const setCookie = response.headers.get('set-cookie') || ''
    assert.match(setCookie, /HttpOnly/i, `Cookie sesi ${username} harus httpOnly`)
    const cookie = setCookie.split(';')[0]
    assert.ok(cookie, `Cookie sesi ${username} tidak dikirim`)

    const me = await fetch(`${origin}${mePath}`, { headers: { Cookie: cookie, Origin: origin } })
    assert.equal(me.status, 200, `Sesi ${username} tidak persisten`)
    const body = await me.json()
    assert.equal(body.user.role, expectedRole)

    // C. Simulasi refresh browser: halaman diminta ulang, cookie tetap dipakai.
    const refreshedPage = await fetch(`${origin}/`, { headers: { Cookie: cookie, Origin: origin } })
    assert.equal(refreshedPage.status, 200, 'Halaman setelah refresh harus tersedia')
    const meAfterRefresh = await fetch(`${origin}${mePath}`, { headers: { Cookie: cookie, Origin: origin } })
    assert.equal(meAfterRefresh.status, 200, `Sesi ${username} hilang setelah refresh`)
    assert.equal((await meAfterRefresh.json()).user.role, expectedRole)

    const logout = await fetch(`${origin}${logoutPath}`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: origin },
    })
    assert.equal(logout.status, 200, `Logout ${username} lewat Vite gagal`)
    assert.match(logout.headers.get('set-cookie') || '', /HttpOnly/i, 'Cookie logout harus httpOnly')

    const afterLogout = await fetch(`${origin}${mePath}`, { headers: { Origin: origin } })
    assert.equal(afterLogout.status, 401, `Sesi ${username} masih aktif setelah logout`)
  }

  const failed = await fetch(`${origin}${loginPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ username: accounts[0][1], password: 'password-salah' }),
  })
  assert.equal(failed.status, 401)
  const failedBody = await failed.json()
  assert.equal(failedBody.error.code, 'INVALID_CREDENTIALS')
})
