import { Download, FileText } from 'lucide-react'
import ResourcePage from './ResourcePage'
import { useApp } from '../app-context'
import { api, messageOf } from '../api/client'
import { Button, Badge } from '../ui'
import { formatDateTimeID, reportStatusLabelOf, reportStatusTone } from '../lib/constants'

export default function LaporanPoinPage() {
  const { notify } = useApp()
  const downloadPdf = async () => {
    try {
      await api.download('/reports/export.pdf', {}, `laporan-poin-${new Date().toISOString().slice(0, 10)}.pdf`)
      notify('Laporan PDF berhasil diunduh.')
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }
  return <ResourcePage
    title="Laporan Poin"
    description="Rekap laporan pelanggaran dan prestasi dari database, lengkap dengan unduhan PDF."
    icon={FileText}
    endpoint="/reports"
    query={{ all: 1 }}
    searchKeys={['studentName', 'nis', 'violationName', 'achievementName', 'description']}
    filters={[{ value: 'APPROVED', keys: ['status'] }, { value: 'SUBMITTED', keys: ['status'] }, { value: 'REJECTED', keys: ['status'] }]}
    toolbar={<Button variant="outline" icon={Download} onClick={downloadPdf}>Unduh PDF</Button>}
    columns={[
      { key: 'studentName', label: 'Santri' },
      { key: 'type', label: 'Jenis' },
      { key: 'violationName', label: 'Pelanggaran / Prestasi', render: (row) => row.violationName || row.achievementName || '-' },
      { key: 'statusLabel', label: 'Status', render: (row) => <Badge tone={reportStatusTone(row.status)}>{reportStatusLabelOf(row.status)}</Badge> },
      { key: 'approvedPoints', label: 'Poin Disetujui' },
      { key: 'reporterName', label: 'Pelapor' },
      { key: 'createdAt', label: 'Waktu', render: (row) => formatDateTimeID(row.createdAt) },
    ]}
  />
}
