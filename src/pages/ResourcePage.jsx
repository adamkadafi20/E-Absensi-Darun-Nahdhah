// Halaman daftar berbasis API. Dipakai modul Pembinaan & Sistem agar tidak ada
// lagi statistik/baris dummy: semua baris berasal dari endpoint backend.
import { useEffect, useMemo, useState } from 'react'
import {
  Badge, Button, EmptyState, ErrorNotice, Field, FilterSelect, LoadingState,
  Modal, PageHeader, SearchInput, inputClass,
} from '../ui'
import { formatDateTimeID, safeText, statusTone } from '../lib/constants'
import { api, messageOf } from '../api/client'
import { useApiData } from '../api/hooks'

const defaultValue = (type) => (type === 'boolean' ? false : type === 'multi' ? [] : '')

export default function ResourcePage({
  title, description, icon: Icon, endpoint, query, columns, searchKeys = [],
  filters = [], create, actions = [], toolbar, rowFilter, emptyTitle = 'Belum ada data',
  emptyDescription = 'Data akan muncul setelah dicatat pada sistem.',
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('Semua')
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState({})
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const queryKey = JSON.stringify(query || {})
  const { data, loading, error, reload } = useApiData(() => api.get(endpoint, query), [endpoint, queryKey])

  // Import Excel mengubah data dari luar form modul, sehingga daftar perlu dimuat ulang.
  useEffect(() => {
    window.addEventListener('resource:changed', reload)
    return () => window.removeEventListener('resource:changed', reload)
  }, [reload])

  const allColumns = [...columns, ...(actions.length ? [{ key: '__actions', label: 'Aksi' }] : [])]
  const items = useMemo(() => {
    const rows = Array.isArray(data?.items) ? data.items : []
    return rowFilter ? rows.filter(rowFilter) : rows
  }, [data, rowFilter])
  const filtered = useMemo(() => items.filter((item) => {
    const haystack = searchKeys.length
      ? searchKeys.map((key) => String(item[key] ?? '')).join(' ').toLowerCase()
      : Object.values(item).join(' ').toLowerCase()
    const matchesSearch = !search || haystack.includes(search.toLowerCase())
    const matchesFilter = filter === 'Semua' || filters.some((option) => {
      if (option.value !== filter) return false
      const keys = option.keys || ['status', 'statusLabel', 'role', 'roleLabel']
      return keys.some((key) => String(item[key] ?? '') === filter)
    })
    return matchesSearch && matchesFilter
  }), [items, search, searchKeys, filter, filters])

  const openCreate = () => {
    setForm(Object.fromEntries((create?.fields || []).map((field) => [field.key, defaultValue(field.type)])))
    setFormError('')
    setModalOpen(true)
  }

  const submitCreate = async (event) => {
    event.preventDefault()
    setFormError('')
    setBusy(true)
    try {
      const values = {}
      for (const field of create.fields) {
        const value = form[field.key]
        if (field.required && (value === '' || value === null || (Array.isArray(value) && !value.length))) continue
        if (value !== '' && value !== null) values[field.key] = field.type === 'number' ? Number(value) : value
      }
      const payload = create.toPayload ? create.toPayload(values) : values
      await api.post(create.endpoint, payload)
      setModalOpen(false)
      await reload()
      create.onSuccess?.(payload)
    } catch (err) {
      setFormError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const runAction = async (action, row) => {
    try {
      await action.call(row)
      await reload()
      action.onSuccess?.()
    } catch (err) {
      const message = messageOf(err)
      if (action.onError) action.onError(message)
      else actionNotify(message, 'error')
    }
  }

  if (loading && !data) return <LoadingState label={`Memuat ${title.toLowerCase()}...`}/>
  if (error && !data) return <ErrorNotice message={error} onRetry={reload}/>

  const renderValue = (value, column, row) => {
    if (column.render) return column.render(row, { reload, notify: actionNotify })
    if (column.tone) return <Badge tone={typeof column.tone === 'function' ? column.tone(row) : column.tone}>{safeText(value)}</Badge>
    if (column.type === 'datetime') return formatDateTimeID(value)
    if (column.type === 'badge') return <Badge tone={statusTone(value)}>{safeText(value)}</Badge>
    return safeText(value)
  }

  const actionNotify = (message, tone) => {
    window.dispatchEvent(new CustomEvent('resource:notify', { detail: { message, tone } }))
  }

  return <div className="space-y-5">
    <PageHeader
      title={title}
      description={description}
      icon={Icon}
      badge={`${items.length} data`}
      actions={<>
        {toolbar}
        {create && <Button icon={create.icon} onClick={openCreate}>{create.label || 'Tambah'}</Button>}
      </>}
    />

    <section className="overflow-hidden rounded-2xl border border-[#e0e9de] bg-white shadow-soft">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-stone-100 p-4">
        {searchKeys.length > 0 && <SearchInput value={search} onChange={setSearch} placeholder={`Cari ${title.toLowerCase()}...`}/>}
        {filters.length > 0 && <FilterSelect label="Filter" value={filter} onChange={setFilter} options={['Semua', ...filters.map((item) => item.value)]}/>}
        {(search || filter !== 'Semua') && <Button variant="ghost" onClick={() => { setSearch(''); setFilter('Semua') }}>Reset filter</Button>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left">
          <thead className="bg-leaf-50/70">
            <tr>{allColumns.map((column) => <th key={column.key} className="px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-stone-400">{column.label}</th>)}</tr>
          </thead>
          <tbody>
            {filtered.map((row, index) => <tr key={row.id || index} className="border-t border-stone-100 transition hover:bg-leaf-50/40">
              {allColumns.map((column) => <td key={column.key} className="px-5 py-4 text-xs text-stone-600">
                {column.key === '__actions'
                  ? <div className="flex flex-wrap gap-2">{actions.filter((action) => !action.visible || action.visible(row)).map((action) => <button
                      key={action.label}
                      onClick={() => runAction(action, row)}
                      className="rounded-lg border border-leaf-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-leaf-700 hover:bg-leaf-50"
                    >{action.label}</button>)}</div>
                  : renderValue(row[column.key], column, row)}
              </td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
      {filtered.length === 0 && <EmptyState title={emptyTitle} desc={emptyDescription}/>}
      <div className="border-t border-stone-100 px-5 py-3 text-[11px] text-stone-400">
        Menampilkan {filtered.length} dari {items.length} data · Sumber: API backend
      </div>
    </section>

    {create && modalOpen && <Modal
      title={create.title || `Tambah ${title}`}
      subtitle={create.description || 'Data akan langsung tersimpan melalui API.'}
      icon={Icon}
      onClose={() => setModalOpen(false)}
      onSubmit={submitCreate}
      footer={<>
        <Button variant="outline" onClick={() => setModalOpen(false)} disabled={busy}>Batal</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</Button>
      </>}
    >
      {formError && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{formError}</div>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {create.fields.map((field) => <Field key={field.key} label={field.label} required={field.required}>
          {field.type === 'select' ? <select required={field.required} value={form[field.key] ?? ''} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} className={inputClass}>
            <option value="">Pilih {field.label.toLowerCase()}</option>
            {(field.options || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select> : field.type === 'multi' ? <select
            required={field.required}
            multiple
            value={form[field.key] || []}
            onChange={(event) => setForm({ ...form, [field.key]: Array.from(event.target.selectedOptions).map((option) => option.value) })}
            className={`${inputClass} h-44`}
          >
            {(field.options || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select> : field.type === 'textarea' ? <textarea
            required={field.required}
            rows={4}
            value={form[field.key] ?? ''}
            onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}
            className={inputClass}
            placeholder={field.placeholder}
          /> : <input
            required={field.required}
            type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'time' ? 'time' : 'text'}
            value={form[field.key] ?? ''}
            onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}
            className={inputClass}
            placeholder={field.placeholder}
          />}
        </Field>)}
      </div>
    </Modal>}
  </div>
}
