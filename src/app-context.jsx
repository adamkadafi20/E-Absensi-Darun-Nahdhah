import { createContext, useContext } from 'react'

// Konteks aplikasi: sesi, data master, daftar santri, dan aksi bersama.
export const AppContext = createContext(null)

export const useApp = () => {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp harus dipakai di dalam AppContext.')
  return value
}
