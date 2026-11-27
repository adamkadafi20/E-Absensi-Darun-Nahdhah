import { Award } from 'lucide-react'
import ResourcePage from './ResourcePage'
import { useApp } from '../app-context'
import { api } from '../api/client'
import { Badge } from '../ui'
import { formatDateTimeID, statusTone } from '../lib/constants'

export default function RewardPage() {
  const { isSuper, students, meta, notify } = useApp()
  const rewards = meta?.rewards || []
  const review = (decision) => ({
    label: decision === 'APPROVE' ? 'Setujui' : 'Tolak',
    visible: (row) => isSuper && row.status === 'PENDING',
    call: (row) => api.post(`/redemptions/${row.id}/review`, { decision }),
    onSuccess: () => notify(`Penukaran reward berhasil ${decision === 'APPROVE' ? 'disetujui' : 'ditolak'}.`),
  })
  return <ResourcePage
    title="Reward"
    description={`Pengajuan penukaran reward santri. Katalog tersedia ${rewards.length} item dari dokumen sumber.`}
    icon={Award}
    endpoint="/redemptions"
    searchKeys={['studentName', 'nis', 'rewardName']}
    filters={[{ value: 'PENDING', keys: ['status'] }, { value: 'APPROVED', keys: ['status'] }, { value: 'REJECTED', keys: ['status'] }]}
    columns={[
      { key: 'studentName', label: 'Santri' },
      { key: 'rewardName', label: 'Reward' },
      { key: 'pointsUsed', label: 'Poin' },
      { key: 'statusLabel', label: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.statusLabel}</Badge> },
      { key: 'requestedAt', label: 'Diajukan', render: (row) => formatDateTimeID(row.requestedAt) },
      { key: 'reviewerName', label: 'Ditinjau Oleh' },
    ]}
    actions={isSuper ? [review('APPROVE'), review('REJECT')] : []}
    create={{
      endpoint: '/redemptions',
      label: 'Ajukan Reward',
      fields: [
        { key: 'studentId', label: 'Santri', type: 'select', required: true, options: students.map((student) => ({ value: student.id, label: `${student.nis} · ${student.fullName}` })) },
        { key: 'rewardId', label: 'Reward', type: 'select', required: true, options: rewards.map((reward) => ({ value: reward.id, label: `${reward.name} · ${reward.pointCost} poin` })) },
      ],
      onSuccess: () => notify('Pengajuan reward berhasil dikirim.'),
    }}
  />
}
