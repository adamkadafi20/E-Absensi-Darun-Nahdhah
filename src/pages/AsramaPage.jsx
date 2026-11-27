import { House } from 'lucide-react'
import ResourcePage from './ResourcePage'
import { useApp } from '../app-context'
import { Badge } from '../ui'
import { genderTone, statusTone } from '../lib/constants'

export default function AsramaPage() {
  const { meta, refreshMeta, notify } = useApp()
  const branches = meta?.branches || []
  return <ResourcePage
    title="Asrama"
    description="Unit asrama, kategori gender, kapasitas, dan jumlah penghuni dari database."
    icon={House}
    endpoint="/dormitories"
    searchKeys={['name', 'branch', 'supervisor']}
    filters={[{ value: 'AKTIF', keys: ['status'] }, { value: 'NONAKTIF', keys: ['status'] }]}
    columns={[
      { key: 'name', label: 'Nama Asrama' },
      { key: 'gender', label: 'Kategori', render: (row) => <Badge tone={genderTone(row.gender)}>{row.gender}</Badge> },
      { key: 'branch', label: 'Cabang' },
      { key: 'occupantCount', label: 'Penghuni' },
      { key: 'capacity', label: 'Kapasitas' },
      { key: 'status', label: 'Status', type: 'badge' },
    ]}
    create={{
      endpoint: '/dormitories',
      label: 'Tambah Asrama',
      fields: [
        { key: 'name', label: 'Nama asrama', required: true },
        { key: 'branchId', label: 'Cabang', type: 'select', required: true, options: branches.map((branch) => ({ value: branch.id, label: branch.name })) },
        { key: 'gender', label: 'Kategori', type: 'select', options: [{ value: 'IKHWAN', label: 'Ikhwan' }, { value: 'AKHWAT', label: 'Akhwat' }] },
        { key: 'capacity', label: 'Kapasitas', type: 'number' },
      ],
      onSuccess: () => { notify('Asrama berhasil ditambahkan.'); refreshMeta() },
    }}
  />
}
