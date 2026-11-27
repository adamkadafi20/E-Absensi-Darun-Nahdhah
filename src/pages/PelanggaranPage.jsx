import { ShieldCheck } from 'lucide-react'
import ResourcePage from './ResourcePage'
import { useApp } from '../app-context'
import { api } from '../api/client'
import { Badge } from '../ui'
import { formatDateTimeID, reportStatusLabelOf, reportStatusTone } from '../lib/constants'

export default function PelanggaranPage() {
  const { isSuper, students, meta, notify } = useApp()
  const violations = meta?.violations || []
  const achievements = meta?.achievements || []
  const levels = violations.flatMap((violation) => (violation.levels || []).map((level) => ({
    value: level.id,
    label: `${violation.name} · Tingkat ${level.level}`,
  })))
  const review = (decision) => ({
    label: decision === 'APPROVE' ? 'Setujui' : 'Tolak',
    visible: (row) => isSuper && row.status === 'SUBMITTED',
    call: (row) => api.post(`/reports/${row.id}/review`, { decision, notes: decision === 'APPROVE' ? 'Disetujui oleh Super Admin.' : 'Ditolak oleh Super Admin.' }),
    onSuccess: () => notify(`Laporan berhasil ${decision === 'APPROVE' ? 'disetujui' : 'ditolak'}.`),
  })
  return <ResourcePage
    title="Pelanggaran"
    description="Laporan pelanggaran dan tindak lanjutnya. Master hukuman berasal dari dokumen sumber."
    icon={ShieldCheck}
    endpoint="/reports"
    query={{ type: 'PELANGGARAN' }}
    searchKeys={['studentName', 'nis', 'violationName', 'description']}
    filters={[{ value: 'SUBMITTED', keys: ['status'] }, { value: 'APPROVED', keys: ['status'] }, { value: 'REJECTED', keys: ['status'] }, { value: 'REVISION_REQUESTED', keys: ['status'] }]}
    columns={[
      { key: 'studentName', label: 'Santri' },
      { key: 'violationName', label: 'Pelanggaran' },
      { key: 'violationLevel', label: 'Tingkat' },
      { key: 'punishment', label: 'Hukuman' },
      { key: 'statusLabel', label: 'Status', render: (row) => <Badge tone={reportStatusTone(row.status)}>{reportStatusLabelOf(row.status)}</Badge> },
      { key: 'approvedPoints', label: 'Poin' },
      { key: 'createdAt', label: 'Waktu', render: (row) => formatDateTimeID(row.createdAt) },
    ]}
    actions={isSuper ? [review('APPROVE'), review('REJECT')] : []}
    create={{
      endpoint: '/reports',
      label: 'Buat Laporan',
      fields: [
        { key: 'studentId', label: 'Santri', type: 'select', required: true, options: students.map((student) => ({ value: student.id, label: `${student.nis} · ${student.fullName}` })) },
        { key: 'reportType', label: 'Jenis', type: 'select', required: true, options: [{ value: 'PELANGGARAN', label: 'Pelanggaran' }, { value: 'PRESTASI', label: 'Prestasi' }] },
        { key: 'violationId', label: 'Pelanggaran', type: 'select', options: violations.map((violation) => ({ value: violation.id, label: violation.name })) },
        { key: 'violationLevelId', label: 'Tingkat hukuman', type: 'select', options: levels },
        { key: 'achievementId', label: 'Prestasi', type: 'select', options: achievements.map((item) => ({ value: item.id, label: `${item.name} · ${item.points} poin` })) },
        { key: 'description', label: 'Keterangan', required: true },
        { key: 'status', label: 'Status', type: 'select', options: [{ value: 'SUBMITTED', label: 'Diajukan' }, { value: 'DRAFT', label: 'Draft' }] },
      ],
      onSuccess: () => notify('Laporan berhasil dibuat.'),
    }}
  />
}
