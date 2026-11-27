import { Activity } from 'lucide-react'
import ResourcePage from './ResourcePage'
import { Badge } from '../ui'
import { formatDateTimeID } from '../lib/constants'

export default function AuditPage() {
  return <ResourcePage
    title="Audit Log"
    description="Riwayat aksi penting yang dicatat server, bukan data simulasi."
    icon={Activity}
    endpoint="/audit-logs"
    query={{ all: 1 }}
    searchKeys={['action', 'tableName', 'username', 'reason']}
    filters={[{ value: 'LOGIN', keys: ['action'] }, { value: 'CREATE', keys: ['action'] }, { value: 'UPDATE', keys: ['action'] }]}
    columns={[
      { key: 'createdAt', label: 'Waktu', render: (row) => formatDateTimeID(row.createdAt) },
      { key: 'userName', label: 'Pengguna' },
      { key: 'action', label: 'Aksi', render: (row) => <Badge tone="neutral">{row.action}</Badge> },
      { key: 'tableName', label: 'Modul' },
      { key: 'recordId', label: 'ID Catatan' },
      { key: 'ipAddress', label: 'Alamat IP' },
      { key: 'reason', label: 'Keterangan' },
    ]}
    emptyTitle="Belum ada aktivitas"
    emptyDescription="Aktivitas login dan perubahan data akan tampil di sini."
  />
}
