// Import/export Excel Data Santri. Template dan export diunduh dari backend,
// sedangkan file import dibaca di browser lalu dikirim sebagai baris JSON ke
// endpoint transaksional /students/import. Hanya SUPER_ADMIN yang melihat alat ini.
import { useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { Download, Upload } from 'lucide-react'
import { api, messageOf } from '../api/client'
import { useApp } from '../app-context'
import { Button, Field, Modal, inputClass } from '../ui'

const HEADER_ALIASES = {
  nis: ['nis'],
  fullName: ['nama lengkap', 'nama', 'fullname', 'full name'],
  gender: ['jenis kelamin', 'kategori', 'gender'],
  branch: ['cabang', 'branch'],
  dorm: ['asrama', 'dorm', 'dormitory'],
  birthDate: ['tanggal lahir', 'tanggal_lahir', 'birthdate'],
  address: ['alamat', 'address'],
}
const GENDERS = ['', 'IKHWAN', 'AKHWAT']

const normalizeRow = (raw) => {
  const result = {}
  Object.entries(raw).forEach(([key, value]) => {
    const header = String(key).trim().toLowerCase().replace(/\s+/g, ' ')
    Object.entries(HEADER_ALIASES).forEach(([field, aliases]) => {
      if (aliases.includes(header)) result[field] = value
    })
  })
  return result
}

const asGender = (value) => {
  const text = String(value ?? '').trim().toLowerCase()
  if (!text) return ''
  if (text === 'ikhwan') return 'IKHWAN'
  if (text === 'akhwat') return 'AKHWAT'
  return text.toUpperCase()
}

const asDateKey = (value) => {
  if (value === null || value === undefined || value === '') return ''
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  const text = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString().slice(0, 10)
}

const validateRows = (rows, branches, dormitories) => {
  const issues = []
  rows.forEach((row) => {
    const errors = []
    if (!row.fullName) errors.push('Nama lengkap wajib diisi.')
    if (!GENDERS.includes(row.gender)) errors.push('Jenis kelamin hanya Ikhwan/Akhwat atau dikosongkan.')
    let branchId = null
    if (row.branch) {
      const branch = branches.find((item) => item.name === row.branch)
      if (!branch) errors.push(`Cabang "${row.branch}" tidak sesuai master data.`)
      else branchId = branch.id
    }
    if (row.dorm) {
      const dorm = dormitories.find((item) => item.name === row.dorm)
      if (!dorm) errors.push(`Asrama "${row.dorm}" tidak ditemukan.`)
      else if (branchId && dorm.branchId !== branchId) errors.push(`Asrama "${dorm.name}" tidak berada di cabang "${row.branch}".`)
    }
    if (row.birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(row.birthDate)) errors.push('Tanggal lahir harus berformat YYYY-MM-DD.')
    if (errors.length) issues.push({ row: row.line, errors })
  })
  return issues
}

export default function SantriExcelTools({ query, selected }) {
  const { meta, isSuper, notify } = useApp()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState([])
  const [fileName, setFileName] = useState('')
  const [issues, setIssues] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  if (!isSuper) return null

  const branches = Array.isArray(meta?.branches) ? meta.branches : []
  const dormitories = Array.isArray(meta?.dormitories) ? meta.dormitories : []

  const readFile = async (file) => {
    if (!file) return
    setError('')
    setIssues([])
    setRows([])
    setFileName(file.name)
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const parsed = XLSX.utils.sheet_to_json(sheet, { defval: '' })
        .map((raw, index) => {
          const row = normalizeRow(raw)
          return {
            line: index + 2,
            nis: String(row.nis ?? '').trim(),
            fullName: String(row.fullName ?? '').trim(),
            gender: asGender(row.gender),
            branch: String(row.branch ?? '').trim(),
            dorm: String(row.dorm ?? '').trim(),
            birthDate: asDateKey(row.birthDate),
            address: String(row.address ?? '').trim(),
          }
        })
        .filter((row) => row.fullName || row.nis || row.gender || row.branch || row.dorm || row.birthDate || row.address)
      if (!parsed.length) {
        setError('File tidak berisi baris data. Gunakan template dari tombol "Unduh Template".')
        return
      }
      setRows(parsed)
      setIssues(validateRows(parsed, branches, dormitories))
    } catch {
      setError('File tidak dapat dibaca. Gunakan file .xlsx sesuai template.')
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!rows.length || issues.length) return
    setBusy(true)
    setError('')
    try {
      const payload = rows.map(({ nis, fullName, gender, branch, dorm, birthDate, address }) => ({
        nis, fullName, gender, branch, dorm, birthDate, address,
      }))
      const result = await api.post('/students/import', { rows: payload })
      setOpen(false)
      setRows([])
      setIssues([])
      setFileName('')
      if (fileRef.current) fileRef.current.value = ''
      window.dispatchEvent(new Event('resource:changed'))
      notify(`${result.createdCount} santri berhasil diimport dari ${result.total} baris secara transaksional.`)
    } catch (err) {
      const details = Array.isArray(err.details) ? err.details : []
      setError(details.length
        ? `${messageOf(err)} ${details.slice(0, 5).map((item) => `Baris ${item.row}: ${(item.errors || []).join(' ')}`).join(' | ')}`
        : messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const downloadTemplate = async () => {
    try {
      await api.download('/students/export/template.xlsx', undefined, 'Template_Import_Santri.xlsx')
      notify('Template import berhasil diunduh.')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const exportData = async () => {
    try {
      await api.download('/students/export.xlsx', query, `Data_Santri_${new Date().toISOString().slice(0, 10)}.xlsx`)
      notify('Data santri sesuai filter berhasil diekspor ke Excel.')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const closeModal = () => {
    setOpen(false)
    setRows([])
    setIssues([])
    setError('')
    setFileName('')
    if (fileRef.current) fileRef.current.value = ''
  }

  return <>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" icon={Upload} onClick={() => { setError(''); setOpen(true) }}>Import Excel</Button>
      <Button variant="outline" icon={Download} onClick={exportData}>Export Excel</Button>
    </div>
    {open && <Modal
      title="Import Data Santri (Excel)"
      subtitle="Gunakan template dari backend. Kolom utama: NIS, Nama Lengkap, Jenis Kelamin, Cabang, Asrama, Tanggal Lahir, Alamat."
      icon={Upload}
      onClose={closeModal}
      footer={<>
        <Button variant="outline" icon={Download} onClick={downloadTemplate}>Unduh Template</Button>
        <Button variant="outline" onClick={closeModal} disabled={busy}>Batal</Button>
        <Button onClick={submit} disabled={busy || !rows.length || issues.length > 0}>{busy ? 'Mengimpor...' : `Import ${rows.length} Baris`}</Button>
      </>}
    >
      {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{error}</div>}
      <div className="mt-5 space-y-4">
        <Field label="File .xlsx">
          <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={(event) => readFile(event.target.files?.[0])} className={inputClass}/>
        </Field>
        <p className="text-[11px] text-stone-500">
          Kategori saat ini: <span className="font-bold text-leaf-700">{selected || 'Belum Ditentukan'}</span>.
          {fileName && <> File terpilih: <span className="font-bold text-leaf-700">{fileName}</span>{rows.length ? ` · ${rows.length} baris terbaca` : ''}</>}
        </p>
        {issues.length > 0 && <div className="max-h-32 overflow-y-auto rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">
          <p className="mb-1">Perbaiki {issues.length} baris berikut sebelum mengimpor:</p>
          {issues.slice(0, 20).map((issue) => <p key={issue.row}>Baris {issue.row}: {issue.errors.join(' ')}</p>)}
          {issues.length > 20 && <p>Dan {issues.length - 20} baris lainnya.</p>}
        </div>}
        {rows.length > 0 && <div className="overflow-x-auto rounded-xl border border-stone-100">
          <table className="w-full min-w-[640px] text-left">
            <thead className="bg-leaf-50/70"><tr>{['Baris', 'NIS', 'Nama', 'Jenis Kelamin', 'Cabang', 'Asrama'].map((label) => <th key={label} className="px-3 py-2 text-[10px] font-bold uppercase text-stone-400">{label}</th>)}</tr></thead>
            <tbody>{rows.slice(0, 10).map((row) => <tr key={row.line} className="border-t border-stone-100 text-[11px] text-stone-600">
              <td className="px-3 py-2">{row.line}</td><td className="px-3 py-2">{row.nis || '-'}</td><td className="px-3 py-2 font-bold text-leaf-800">{row.fullName}</td>
              <td className="px-3 py-2">{row.gender || 'Belum Ditentukan'}</td><td className="px-3 py-2">{row.branch || '-'}</td><td className="px-3 py-2">{row.dorm || '-'}</td>
            </tr>)}</tbody>
          </table>
          {rows.length > 10 && <p className="border-t border-stone-100 px-3 py-2 text-[10px] text-stone-400">Menampilkan 10 baris pertama dari {rows.length} baris.</p>}
        </div>}
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-5 text-amber-800">
          Impor bersifat transaksional: bila satu baris gagal (misalnya NIS duplikat), seluruh baris dibatalkan. Kolom NIS boleh kosong untuk dibuat otomatis; kategori kosong berarti Belum Ditentukan.
        </p>
      </div>
    </Modal>}
  </>
}
