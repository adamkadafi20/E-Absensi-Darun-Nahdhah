import { KeyRound, ToggleLeft, UserCog } from 'lucide-react'
import ResourcePage from './ResourcePage'
import { api } from '../api/client'
import { useApp } from '../app-context'
import { Badge } from '../ui'
import { formatDateTimeID, statusTone } from '../lib/constants'

export default function PenggunaPage() {
  const { students, meta, notify } = useApp()
  const branches = meta?.branches || []
  return <ResourcePage
    title="Pengguna & Role"
    description="Tiga role kanonik berasal dari database. Otorisasi sebenarnya diverifikasi server."
    icon={UserCog}
    endpoint="/users"
    query={{ all: 1 }}
    searchKeys={['name', 'username', 'email', 'roleLabel']}
    filters={[
      { value: 'SUPER_ADMIN', keys: ['role'] }, { value: 'ADMIN', keys: ['role'] },
      { value: 'WALI_MURID', keys: ['role'] },
    ]}
    columns={[
      { key: 'name', label: 'Pengguna' },
      { key: 'username', label: 'Username' },
      { key: 'roleLabel', label: 'Role', render: (row) => <Badge tone="neutral">{row.roleLabel}</Badge> },
      { key: 'branch', label: 'Cabang' },
      { key: 'studentName', label: 'Santri Terkait' },
      { key: 'statusLabel', label: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.statusLabel}</Badge> },
      { key: 'lastLoginAt', label: 'Login Terakhir', render: (row) => formatDateTimeID(row.lastLoginAt) },
    ]}
    create={{
      endpoint: '/users',
      label: 'Tambah Pengguna',
      fields: [
        { key: 'name', label: 'Nama', required: true },
        { key: 'username', label: 'Username', required: true },
        { key: 'email', label: 'Email', required: true },
        { key: 'password', label: 'Password awal', type: 'password', required: true },
        { key: 'role', label: 'Role', type: 'select', required: true, options: [
          { value: 'SUPER_ADMIN', label: 'Super Admin' },
          { value: 'ADMIN', label: 'Admin (Ustadz/Ustadzah)' },
          { value: 'WALI_MURID', label: 'Wali Murid' },
        ] },
        { key: 'branchId', label: 'Cabang (wajib untuk Admin)', type: 'select', options: branches.map((branch) => ({ value: branch.id, label: branch.name })) },
        { key: 'studentId', label: 'Santri terkait (wajib untuk Wali Murid)', type: 'select', options: students.map((student) => ({ value: student.id, label: `${student.nis} · ${student.fullName}` })) },
      ],
      onSuccess: () => notify('Pengguna berhasil dibuat. Sampaikan kredensial dengan aman.'),
    }}
    actions={[
      {
        label: 'Reset password',
        icon: KeyRound,
        call: async (row) => {
          const newPassword = window.prompt('Password baru untuk akun ini (minimal 8 karakter):')
          if (!newPassword) return
          if (newPassword.length < 8) throw new Error('Password baru minimal 8 karakter.')
          await api.post(`/users/${row.id}/reset-password`, { newPassword })
        },
        onSuccess: () => notify('Password akun berhasil direset. Sampaikan secara aman.'),
      },
      {
        label: 'Aktif / Nonaktif',
        icon: ToggleLeft,
        call: (row) => api.patch(`/users/${row.id}`, { status: row.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF' }),
        onSuccess: () => notify('Status akun berhasil diperbarui.'),
      },
    ]}
  />
}
