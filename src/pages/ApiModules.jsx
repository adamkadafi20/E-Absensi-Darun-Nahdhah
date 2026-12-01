// Modul operasional berbasis API. Menggantikan halaman demo lama yang memakai
// state lokal. Semua baris dan aksi berasal dari backend; kategori Ikhwan/Akhwat
// dipilih lebih dulu agar data tidak pernah tercampur.
import {
  BookOpen, CalendarCheck, CalendarDays, ClipboardCheck, History,
} from 'lucide-react'
import { api } from '../api/client'
import { useApp } from '../app-context'
import { GenderGate } from '../ui'
import ResourcePage from './ResourcePage'
import SantriDataPage from '../santri/SantriDataPage'
import SholatAttendancePage from '../absensi/SholatAttendancePage'

const GENDER_OF = { Ikhwan: 'IKHWAN', Akhwat: 'AKHWAT' }

function GenderModule({ module, title, description, children, allowUnknown = true }) {
  const { genderByModule, setGender } = useApp()
  const raw = genderByModule[module]
  // Absensi Sholat tidak mengenal "Belum Ditentukan" — pilihan lama dianggap belum memilih.
  const selected = allowUnknown ? raw : (raw === 'Belum Ditentukan' ? null : raw)
  const setGenderFilter = (value) => setGender(module, value)
  if (!selected) return <GenderGate title={title} description={description} setGenderFilter={setGenderFilter} allowUnknown={allowUnknown}/>
  const gender = GENDER_OF[selected] || null
  const unknown = selected === 'Belum Ditentukan'
  const rowFilter = (row) => unknown ? !row.genderRaw : row.genderRaw === gender
  return children({ selected, gender, unknown, rowFilter, setGenderFilter })
}

const labelOptions = (items) => (items || []).map((item) => ({ value: item.id, label: item.name }))

export function ApiSantriPage() {
  return <GenderModule
    module="Data Santri"
    title="Data Santri"
    description="Kelola profil, penempatan cabang/asrama, dan status santri. Pilih kategori terlebih dahulu."
  >
    {({ selected, setGenderFilter }) => <SantriDataPage selected={selected} setGenderFilter={setGenderFilter}/>}
  </GenderModule>
}

function AttendanceModule({ module, type, title, description, activityOptions = [] }) {
  const { students, meta, notify } = useApp()
  const isSholat = type === 'SHOLAT'
  return <GenderModule module={module} title={title} description={description}>
    {({ rowFilter }) => <ResourcePage
      title={title}
      description={`Catatan absensi ${isSholat ? 'sholat' : 'kegiatan'} dari database. Input ulang untuk tanggal dan sesi yang sama akan memperbarui data.`}
      icon={isSholat ? ClipboardCheck : CalendarCheck}
      endpoint="/attendance"
      query={{ all: 'true', type }}
      rowFilter={rowFilter}
      searchKeys={['name', 'nis', 'title', 'sholat']}
      filters={[
        { value: 'Hadir', keys: ['status'] },
        { value: 'Terlambat', keys: ['status'] },
        { value: 'Izin', keys: ['status'] },
        { value: 'Sakit', keys: ['status'] },
        { value: 'Tidak Hadir', keys: ['status'] },
      ]}
      columns={[
        { key: 'nis', label: 'NIS' },
        { key: 'name', label: 'Nama Santri' },
        { key: 'date', label: 'Tanggal' },
        ...(isSholat ? [{ key: 'sholat', label: 'Sholat' }] : [{ key: 'title', label: 'Kegiatan' }]),
        { key: 'status', label: 'Status', type: 'badge' },
        { key: 'notes', label: 'Catatan' },
      ]}
      create={{
        endpoint: '/attendance/bulk',
        fields: [
          { key: 'studentId', label: 'Santri', type: 'select', required: true, options: labelOptions(students) },
          { key: 'date', label: 'Tanggal', type: 'date', required: true },
          ...(isSholat
            ? [{ key: 'prayerName', label: 'Sholat', type: 'select', required: true, options: (meta?.options?.prayers || []).map((value) => ({ value, label: value })) }]
            : [{ key: 'activityId', label: 'Kegiatan', type: 'select', required: true, options: labelOptions(activityOptions) }]),
          { key: 'status', label: 'Status', type: 'select', required: true, options: (meta?.options?.attendanceStatuses || []).map((value) => ({ value, label: value })) },
          { key: 'notes', label: 'Catatan', type: 'textarea' },
        ],
        toPayload: ({ studentId, date, status, notes, prayerName, activityId }) => ({
          records: [{
            studentId, date, status, notes: notes || null, type,
            ...(isSholat ? { prayerName } : { activityId }),
          }],
        }),
        onSuccess: () => notify('Absensi berhasil disimpan melalui API.'),
      }}
    />}
  </GenderModule>
}

export function ApiSholatPage() {
  const { isSuper } = useApp()
  // Admin mengikuti penugasan dari backend; Wali hanya membaca data anaknya.
  // Keduanya tidak memakai pilihan Ikhwan/Akhwat tersendiri.
  if (!isSuper) return <SholatAttendancePage gender="IKHWAN" genderLabel="Ikhwan" onGenderChange={() => {}}/>
  return <GenderModule
    module="Absensi Sholat"
    title="Absensi Sholat"
    description="Catat kehadiran sholat santri. Pilih Ikhwan atau Akhwat terlebih dahulu."
    allowUnknown={false}
  >
    {({ selected, gender, setGenderFilter }) => <SholatAttendancePage
      gender={gender}
      genderLabel={selected}
      onGenderChange={setGenderFilter}
    />}
  </GenderModule>
}

export function ApiKegiatanAbsensiPage() {
  const { meta } = useApp()
  return <AttendanceModule
    module="Absensi Kegiatan"
    type="KEGIATAN"
    title="Absensi Kegiatan"
    description="Catatan kehadiran kegiatan santri. Pilih Ikhwan atau Akhwat terlebih dahulu."
    activityOptions={meta?.activities || []}
  />
}

export function ApiActivitiesPage() {
  const { meta, isSuper, isAdmin, notify } = useApp()
  return <ResourcePage
    title="Kegiatan"
    description="Kegiatan pondok yang tercatat di database beserta peserta dan kategori."
    icon={CalendarDays}
    endpoint="/activities"
    query={{ all: 'true' }}
    searchKeys={['name', 'category', 'branch', 'location']}
    filters={[{ value: 'Aktif', keys: ['status'] }, { value: 'Nonaktif', keys: ['status'] }]}
    columns={[
      { key: 'name', label: 'Nama Kegiatan' },
      { key: 'category', label: 'Kategori Peserta' },
      { key: 'date', label: 'Tanggal' },
      { key: 'time', label: 'Jam' },
      { key: 'branch', label: 'Cabang' },
      { key: 'location', label: 'Lokasi' },
      { key: 'status', label: 'Status', type: 'badge' },
    ]}
    create={{
      endpoint: '/activities',
      fields: [
        { key: 'name', label: 'Nama kegiatan', required: true },
        { key: 'activityDate', label: 'Tanggal', type: 'date' },
        { key: 'startTime', label: 'Jam mulai', type: 'time' },
        { key: 'endTime', label: 'Jam selesai', type: 'time' },
        { key: 'participantCategoryId', label: 'Kategori peserta', type: 'select', options: labelOptions(meta?.activityCategories) },
        { key: 'branchId', label: 'Cabang', type: 'select', options: labelOptions(meta?.branches) },
        { key: 'dormitoryId', label: 'Asrama', type: 'select', options: labelOptions(meta?.dormitories) },
        { key: 'location', label: 'Lokasi' },
        { key: 'notes', label: 'Catatan', type: 'textarea' },
      ],
      onSuccess: () => notify('Kegiatan berhasil dibuat melalui API.'),
    }}
    actions={[{
      label: 'Nonaktifkan',
      visible: (row) => (isSuper || isAdmin) && row.status === 'Aktif',
      call: (row) => api.del(`/activities/${row.id}`),
      onSuccess: () => notify('Kegiatan dinonaktifkan.'),
    }]}
  />
}

export function ApiTahfidzPage() {
  const { students, meta, notify } = useApp()
  const teacherOptions = labelOptions(meta?.teachers)
  const studentOptions = labelOptions(students)
  return <GenderModule
    module="Tahfidz"
    title="Tahfidz"
    description="Jadwal dan setoran hafalan santri. Pilih Ikhwan atau Akhwat terlebih dahulu."
  >
    {({ gender, unknown, rowFilter }) => {
      const scheduleFilter = unknown
        ? (row) => (row.studentIds || []).some((id) => students.some((student) => student.id === id && !student.genderRaw))
        : (row) => (row.studentIds || []).some((id) => students.some((student) => student.id === id && student.genderRaw === gender))
      return <div className="space-y-6">
        <ResourcePage
          title="Jadwal Setoran"
          description="Jadwal muhafidz dan santri yang tersimpan di database."
          icon={CalendarDays}
          endpoint="/tahfidz/schedules"
          query={{ all: 'true' }}
          rowFilter={scheduleFilter}
          columns={[
            { key: 'date', label: 'Tanggal' },
            { key: 'startTime', label: 'Mulai' },
            { key: 'endTime', label: 'Selesai' },
            { key: 'muhafidzName', label: 'Muhafidz' },
            { key: 'branch', label: 'Cabang' },
            { key: 'studentNames', label: 'Santri', render: (row) => (row.studentNames || []).join(', ') || '-' },
          ]}
          create={{
            endpoint: '/tahfidz/schedules',
            fields: [
              { key: 'teacherId', label: 'Muhafidz', type: 'select', required: true, options: teacherOptions },
              { key: 'date', label: 'Tanggal', type: 'date', required: true },
              { key: 'startTime', label: 'Jam mulai', type: 'time', required: true },
              { key: 'endTime', label: 'Jam selesai', type: 'time', required: true },
              { key: 'studentIds', label: 'Santri', type: 'multi', options: studentOptions },
            ],
            onSuccess: () => notify('Jadwal setoran berhasil dibuat melalui API.'),
          }}
        />
        <ResourcePage
          title="Setoran Hafalan"
          description="Catatan setoran hafalan yang diverifikasi muhafidz."
          icon={BookOpen}
          endpoint="/tahfidz/records"
          query={{ all: 'true' }}
          rowFilter={rowFilter}
          searchKeys={['studentName', 'santriNis']}
          columns={[
            { key: 'tanggal', label: 'Tanggal' },
            { key: 'santriNis', label: 'NIS' },
            { key: 'studentName', label: 'Santri' },
            { key: 'teacherName', label: 'Muhafidz' },
            { key: 'kategori', label: 'Kategori' },
            { key: 'halaman', label: 'Halaman' },
            { key: 'juz', label: 'Juz' },
            { key: 'penilaian', label: 'Penilaian', type: 'badge' },
          ]}
          create={{
            endpoint: '/tahfidz/records',
            fields: [
              { key: 'studentId', label: 'Santri', type: 'select', required: true, options: studentOptions },
              { key: 'date', label: 'Tanggal', type: 'date', required: true },
              { key: 'category', label: 'Kategori', type: 'select', required: true, options: [{ value: 'MURAJAAH', label: 'Muraja’ah' }, { value: 'ZIYADAH', label: 'Ziyadah' }] },
              { key: 'pages', label: 'Jumlah halaman', type: 'number', required: true },
              { key: 'juz', label: 'Juz', type: 'number' },
              { key: 'surah', label: 'Surah (nomor)', type: 'number' },
              { key: 'pageNumber', label: 'Nomor halaman', type: 'number' },
              { key: 'method', label: 'Metode', type: 'select', required: true, options: [{ value: 'BINNADZAR', label: 'Binnadzar' }, { value: 'BIL_GHAIB', label: 'Bil ghaib' }] },
              { key: 'assessment', label: 'Penilaian', type: 'select', required: true, options: [{ value: 'LANCAR', label: 'Lancar' }, { value: 'KURANG_LANCAR', label: 'Kurang lancar' }, { value: 'TIDAK_LANCAR', label: 'Tidak lancar' }] },
              { key: 'notes', label: 'Catatan', type: 'textarea' },
            ],
            onSuccess: () => notify('Setoran hafalan berhasil dicatat melalui API.'),
          }}
        />
      </div>
    }}
  </GenderModule>
}

export function ApiRiwayatPage() {
  return <GenderModule
    module="Riwayat Setoran"
    title="Riwayat Setoran"
    description="Riwayat setoran hafalan santri. Pilih Ikhwan atau Akhwat terlebih dahulu."
  >
    {({ rowFilter }) => <ResourcePage
      title="Riwayat Setoran"
      description="Seluruh setoran hafalan yang tersimpan di database."
      icon={History}
      endpoint="/tahfidz/records"
      query={{ all: 'true' }}
      rowFilter={rowFilter}
      searchKeys={['studentName', 'santriNis']}
      columns={[
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'santriNis', label: 'NIS' },
        { key: 'studentName', label: 'Santri' },
        { key: 'teacherName', label: 'Muhafidz' },
        { key: 'kategori', label: 'Kategori' },
        { key: 'halaman', label: 'Halaman' },
        { key: 'surahLabel', label: 'Surah' },
        { key: 'penilaian', label: 'Penilaian', type: 'badge' },
      ]}
    />}
  </GenderModule>
}
