// Pemeriksaan nama database sebelum operasi apa pun.
// Mencegah migrasi/seed/test tidak sengaja menyasar database yang salah.

export const databaseNameFromUrl = (url) => {
  if (!url || typeof url !== 'string') return ''
  try {
    const withoutQuery = url.split('?')[0]
    const name = withoutQuery.substring(withoutQuery.lastIndexOf('/') + 1)
    return decodeURIComponent(name).trim()
  } catch {
    return ''
  }
}

export const assertPrimaryDatabase = (url) => {
  const name = databaseNameFromUrl(url)
  if (!name) throw new Error('DATABASE_URL harus menyertakan nama database.')
  if (name.toLowerCase().endsWith('_test')) {
    throw new Error('DATABASE_URL tidak boleh mengarah ke database pengujian. Perbaiki .env ke database utama.')
  }
  return name
}

export const assertTestDatabase = (url) => {
  const name = databaseNameFromUrl(url)
  if (!name) throw new Error('DATABASE_URL_TEST harus menyertakan nama database.')
  if (!name.toLowerCase().endsWith('_test')) {
    throw new Error(`DATABASE_URL_TEST harus berakhiran _test (diterima: ${name}).`)
  }
  return name
}
