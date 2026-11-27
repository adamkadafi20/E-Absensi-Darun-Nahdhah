import { useEffect, useState } from 'react'
import { Settings } from 'lucide-react'
import { api, messageOf } from '../api/client'
import { useApiData } from '../api/hooks'
import { useApp } from '../app-context'
import { Badge, Button, ErrorNotice, Field, LoadingState, PageHeader, inputClass } from '../ui'

export default function PengaturanPage() {
  const { isSuper, notify } = useApp()
  const { data, loading, error, reload } = useApiData(() => api.get('/settings'), [])
  const [values, setValues] = useState({})
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    if (data?.items) setValues(Object.fromEntries(data.items.map((item) => [item.key, item.value])))
  }, [data])

  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    setFormError('')
    try {
      const items = Object.entries(values).map(([key, value]) => ({ key, value }))
      await api.put('/settings', { items })
      notify('Pengaturan berhasil disimpan.')
      await reload()
    } catch (err) {
      setFormError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  if (loading && !data) return <LoadingState label="Memuat pengaturan..."/>
  if (error && !data) return <ErrorNotice message={error} onRetry={reload}/>

  const items = data?.items || []
  return <div className="space-y-5">
    <PageHeader
      title="Pengaturan"
      description="Nilai konfigurasi dibaca dan disimpan melalui API. Perubahan dicatat pada audit log."
      icon={Settings}
      badge={<Badge tone={isSuper ? 'green' : 'neutral'}>{isSuper ? 'Dapat diubah' : 'Hanya lihat'}</Badge>}
    />
    <form onSubmit={save} className="overflow-hidden rounded-2xl border border-[#e0e9de] bg-white shadow-soft">
      <div className="grid gap-5 p-5 sm:grid-cols-2">
        {items.map((item) => <Field key={item.key} label={item.description || item.key}>
          <input
            type={item.valueType === 'number' ? 'number' : 'text'}
            disabled={!isSuper}
            value={values[item.key] ?? ''}
            onChange={(event) => setValues({ ...values, [item.key]: event.target.value })}
            className={`${inputClass} disabled:bg-stone-50 disabled:text-stone-500`}
          />
        </Field>)}
      </div>
      {formError && <div className="mx-5 mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] font-semibold text-rose-700">{formError}</div>}
      {isSuper && <div className="flex justify-end border-t border-stone-100 px-5 py-4">
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Pengaturan'}</Button>
      </div>}
    </form>
    {items.length === 0 && <div className="rounded-2xl border border-[#e0e9de] bg-white p-8 text-center text-xs text-stone-500">Belum ada pengaturan pada database.</div>}
  </div>
}
