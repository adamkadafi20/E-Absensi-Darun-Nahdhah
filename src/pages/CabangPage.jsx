import { Building2 } from 'lucide-react'
import ResourcePage from './ResourcePage'
import { useApp } from '../app-context'
import { Badge } from '../ui'
import { statusTone } from '../lib/constants'

export default function CabangPage() {
  const { isSuper, notify, refreshMeta } = useApp()
  return <ResourcePage
    title="Cabang"
    description="Unit cabang dan jumlah santri, asrama, serta pengguna yang terhubung."
    icon={Building2}
    endpoint="/branches"
    searchKeys={['name', 'responsiblePerson', 'address']}
    filters={[{ value: 'AKTIF', keys: ['status'] }, { value: 'BELUM_DITENTUKAN', keys: ['status'] }, { value: 'NONAKTIF', keys: ['status'] }]}
    columns={[
      { key: 'name', label: 'Nama Cabang' },
      { key: 'responsiblePerson', label: 'Penanggung Jawab' },
      { key: 'studentCount', label: 'Santri' },
      { key: 'dormitoryCount', label: 'Asrama' },
      { key: 'userCount', label: 'Pengguna' },
      { key: 'statusLabel', label: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.statusLabel}</Badge> },
    ]}
    create={isSuper ? {
      endpoint: '/branches',
      label: 'Tambah Cabang',
      fields: [
        { key: 'name', label: 'Nama cabang', required: true },
        { key: 'responsiblePerson', label: 'Penanggung jawab' },
        { key: 'address', label: 'Alamat' },
        { key: 'status', label: 'Status', type: 'select', options: [{ value: 'AKTIF', label: 'Aktif' }, { value: 'BELUM_DITENTUKAN', label: 'Belum Ditentukan' }] },
      ],
      onSuccess: () => { notify('Cabang berhasil ditambahkan.'); refreshMeta() },
    } : undefined}
  />
}
