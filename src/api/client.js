// Klien API tunggal. Semua request memakai cookie sesi httpOnly.
export const API_BASE_PATH = '/api'

// Caller boleh memakai endpoint relatif (/auth/login) atau yang sudah ber-awalan /api.
// Helper ini idempoten supaya tidak pernah menghasilkan /api/api.
export const withApiBase = (path) => {
  const raw = String(path ?? '').trim()
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`
  const normalized = withSlash.replace(/^\/api(?:\/api)+(?=\/|$)/, API_BASE_PATH)
  if (normalized === API_BASE_PATH || normalized.startsWith(`${API_BASE_PATH}/`)) return normalized
  return normalized === '/' ? API_BASE_PATH : `${API_BASE_PATH}${normalized}`
}

export class ApiError extends Error {
  constructor(message, status, code, details, requestId = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.requestId = requestId
  }
}

const notifyExpired = (path, status) => {
  if (status === 401 && !path.startsWith(`${API_BASE_PATH}/auth/login`)) {
    window.dispatchEvent(new CustomEvent('auth:expired'))
  }
}

const readBody = async (response) => {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return { __nonJson: text }
  }
}

const errorFromBody = (response, body, path) => {
  const code = body?.error?.code || `HTTP_${response.status}`
  const requestId = body?.error?.requestId || response.headers.get('x-request-id') || null
  const serverMessage = typeof body?.error?.message === 'string' ? body.error.message : ''
  let message = serverMessage
  if (!message && body?.__nonJson) message = `Server mengembalikan respons bukan JSON (HTTP ${response.status}).`
  if (!message && response.status === 404) message = `Endpoint API tidak ditemukan (${path}).`
  if (!message) message = `Permintaan ditolak server (HTTP ${response.status}).`
  return new ApiError(message, response.status, code, body?.error?.details ?? null, requestId)
}

const parseResponse = async (response, path) => {
  const body = await readBody(response)
  if (!response.ok) {
    notifyExpired(path, response.status)
    throw errorFromBody(response, body, path)
  }
  return body
}

const request = async (path, { method = 'GET', body, query, raw = false } = {}) => {
  const apiPath = withApiBase(path)
  const url = new URL(apiPath, window.location.origin)
  if (query) {
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '' && value !== 'Semua') url.searchParams.set(key, value)
    })
  }
  const options = { method, credentials: 'include', headers: {} }
  if (body instanceof FormData) {
    options.body = body
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json'
    options.body = JSON.stringify(body)
  }
  let response
  try {
    response = await fetch(url.pathname + url.search, options)
  } catch (error) {
    throw new ApiError(`Tidak dapat terhubung ke server. Periksa koneksi API. (${error?.name || 'FetchError'})`, 0, 'NETWORK_ERROR')
  }
  if (raw) {
    if (!response.ok) {
      notifyExpired(apiPath, response.status)
      throw errorFromBody(response, await readBody(response), apiPath)
    }
    return response
  }
  return parseResponse(response, apiPath)
}

export const api = {
  get: (path, query) => request(path, { query }),
  post: (path, body) => request(path, { method: 'POST', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  upload: (path, formData) => request(path, { method: 'POST', body: formData }),
  raw: (path, query) => request(path, { raw: true, query }),
  download: async (path, query, filename) => {
    const response = await request(path, { raw: true, query })
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename || 'unduhan.pdf'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  },
}

export const messageOf = (error) => {
  if (error instanceof ApiError) {
    const reference = error.requestId ? ` (Ref: ${error.requestId})` : ''
    return `${error.message}${reference}`
  }
  if (error instanceof TypeError) return 'Tidak dapat terhubung ke server. Periksa koneksi API.'
  return error?.message || 'Terjadi kesalahan yang tidak diketahui. Coba lagi.'
}

// Path evidence disimpan di server; URL publik memakai nama file saja.
export const evidenceUrl = (storedPath) => {
  if (!storedPath) return null
  const filename = String(storedPath).split(/[\\/]/).filter(Boolean).pop()
  return filename ? withApiBase(`/evidence/${encodeURIComponent(filename)}`) : null
}
