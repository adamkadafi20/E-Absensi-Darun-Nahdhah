// Import/export Excel Data Santri melalui API. File dibaca di browser dengan
// SheetJS, lalu dikirim sebagai baris JSON ke endpoint transaksional backend.
import { useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { Download, Upload } from 'lucide-react'
import { api, messageOf } from '../api/client'
import { Button, Field, Modal, inputClass } from '../ui'

const COLUMNS = ['fullName', 'nis', 'gender', 'branch', 'dorm', 'birthDate', 'address']

const downloadWorkbook = (rows, filename) => {
  const sheet = XLSX.utils.json_to_sheet(rows, { header: COLUMNS })
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'Santri')
  XLSX.writeFile(workbook, filename)
}

const notify = (message, tone = 'success') => {
  window.dispatchEvent(new CustomEvent('resource:notify', { detail: { message, tone } }))
  if (message.includes('diimport')) window.dispatchEvent(new Event('resource:changed'))
}

export default function SantriExcelTools() {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  const readFile = async (file) => {
    if (!file) return
    setError('')
    setRows(null)
    setFileName(file.name)
    try {
      const buffer = await file.arrayBuffer()
      const workbook = XLSX.read(buffer, { type: 'array' })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const parsed = XLSX.utils.sheet_to_json(sheet, { defval: '' })
        .map((row) => Object.fromEntries(COLUMNS.map((key) => [key, String(row[key] ?? '').trim()])))
        .filter((row) => row.fullName)
      if (!parsed.length) {
        setError('File tidak berisi baris data dengan kolom fullName.')
        return
      }
      setRows(parsed)
    } catch {
      setError('File tidak dapat dibaca. Gunakan file .xlsx sesuai template.')
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!rows?.length) return
    setBusy(true)
    setError('')
    try {
      const result = await api.post('/students/import', { rows })
      setOpen(false)
      setRows(null)
      notify(`${result.createdCount} santri berhasil diimport. ${result.total} baris diproses secara transaksional.`)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const exportData = async () => {
    try {
      const result = await api.get('/students', { all: 'true' })
      const exportRows = result.items.map((item) => ({
        fullName: item.fullName,
        nis: item.nis,
        gender: item.genderRaw || '',
        branch: item.branch === 'Belum Ditentukan' ? '' : item.branch,
        dorm: item.dorm === '-' ? '' : item.dorm,
        birthDate: item.birthDate || '',
        address: item.address || '',
      }))
      downloadWorkbook(exportRows, `Data_Santri_Darun_Nahdhah_${new Date().toISOString().slice(0, 10)}.xlsx`)
      notify(`${exportRows.length} baris data diekspor ke Excel.`)
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const downloadTemplate = () => {
    downloadWorkbook([{
      fullName: 'Contoh Santri', nis: '', gender: 'Ikhwan', branch: '', dorm: '', birthDate: '2012-01-01', address: '',
    }], 'Template_Import_Santri_Darun_Nahdhah.xlsx')
  }

  return <>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" icon={Upload} onClick={() => { setError(''); setOpen(true) }}>Import Excel</Button>
      <Button variant="outline" icon={Download} onClick={exportData}>Export Excel</Button>
    </div>
    {open && <Modal
      title="Import Data Santri (Excel)"
      subtitle="Kolom: fullName, nis, gender, branch, dorm, birthDate, address. NIS boleh dikosongkan."
      icon={Upload}
      onClose={() => setOpen(false)}
      footer={<>
        <Button variant="outline" onClick={downloadTemplate}>Unduh Template</Button>
        <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Batal</Button>
        <Button onClick={submit} disabled={busy || !rows?.length}>{busy ? 'Mengimpor...' : `Import ${rows?.length || 0} Baris`}</Button>
      </>}
    >
      {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{error}</div>}
      <div className="mt-5 space-y-4">
        <Field label="File .xlsx">
          <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={(event) => readFile(event.target.files?.[0])} className={inputClass}/>
        </Field>
        {fileName && <p className="text-[11px] text-stone-500">File terpilih: <span className="font-bold text-leaf-700">{fileName}</span>{rows ? ` · ${rows.length} baris siap diimport` : ''}</p>}
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-5 text-amber-800">
          Impor bersifat transaksional: jika satu baris gagal (misalnya NIS duplikat), seluruh baris dibatalkan dan tidak ada data yang tersimpan.
        </p>
      </div>
    </Modal>}
  </>
}
