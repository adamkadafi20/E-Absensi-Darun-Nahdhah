/* Memastikan klien API selalu memakai prefix /api tanpa penggandaan. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { API_BASE_PATH, api, evidenceUrl, withApiBase } from '../../src/api/client.js'

test('base path API adalah /api', () => {
  assert.equal(API_BASE_PATH, '/api')
})

test('withApiBase menambahkan prefix /api pada endpoint relatif', () => {
  assert.equal(withApiBase('/auth/login'), '/api/auth/login')
  assert.equal(withApiBase('/auth/logout'), '/api/auth/logout')
  assert.equal(withApiBase('/auth/me'), '/api/auth/me')
  assert.equal(withApiBase('auth/login'), '/api/auth/login')
})

test('withApiBase idempoten dan tidak menghasilkan /api/api ganda', () => {
  assert.equal(withApiBase('/api/auth/login'), '/api/auth/login')
  assert.equal(withApiBase('/api/auth/logout'), '/api/auth/logout')
  assert.equal(withApiBase('/api/auth/me'), '/api/auth/me')
  assert.equal(withApiBase('/api/api/auth/login'), '/api/auth/login')
  assert.equal(withApiBase('/api/evidence/bukti.jpg'), '/api/evidence/bukti.jpg')
})

test('evidenceUrl tetap memakai satu prefix /api', () => {
  assert.equal(evidenceUrl('uploads/bukti utama.jpg'), '/api/evidence/bukti%20utama.jpg')
  assert.equal(evidenceUrl('/api/evidence/bukti.jpg'), '/api/evidence/bukti.jpg')
  assert.equal(evidenceUrl(null), null)
})

test('api.post mengirim /api/auth/login dengan credentials include', async (t) => {
  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  let captured = null

  globalThis.window = { location: { origin: 'http://localhost:5173' }, dispatchEvent() {} }
  globalThis.fetch = async (url, options) => {
    captured = { url, options }
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify({ ok: true }),
    }
  }
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  })

  await api.post('/auth/login', { username: 'superadmin', password: 'dummy' })

  assert.equal(captured.url, '/api/auth/login')
  assert.equal(captured.options.method, 'POST')
  assert.equal(captured.options.credentials, 'include')
  assert.equal(captured.options.headers['Content-Type'], 'application/json')
})
