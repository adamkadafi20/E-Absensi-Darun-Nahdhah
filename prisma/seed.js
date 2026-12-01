/* eslint-disable no-console */
// Seed idempotent — sumber data:
// - docs/seed-source/DAFTAR NAMA santri.docx (53 nama, Kobong A/B/C, 12 kegiatan)
// - docs/seed-source/DRAFT SISTEM POIN.docx (37 pelanggaran, hukuman, poin, prestasi, reward)
// Data pribadi yang tidak tersedia (NIS asli, gender, tanggal lahir, alamat, cabang)
// TIDAK dikarang. NIS dibuat otomatis, gender null, cabang "Belum Ditentukan".
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import 'dotenv/config'
import { assertPrimaryDatabase, assertTestDatabase, databaseNameFromUrl } from '../server/lib/db-target.js'

const databaseName = databaseNameFromUrl(process.env.DATABASE_URL)
if (process.env.NODE_ENV === 'test') assertTestDatabase(process.env.DATABASE_URL)
else assertPrimaryDatabase(process.env.DATABASE_URL)
console.log(`[seed] Database target: ${databaseName}`)

const prisma = new PrismaClient()

const KOBONG = [
  { name: 'Kobong A', capacity: 22, names: ['Biyu', 'Adit', 'Afwan', 'Fatih', 'zadik', 'Azfa', 'Imam', 'Jumharia', 'Ihya', 'Ali', 'Arkan', 'asyfi', 'Devan', 'Qori', 'Sadad', 'Yuda', 'Jafar', 'Nurudin', 'Raihan', 'Numan', 'hafidz a', 'Fikri a'] },
  { name: 'Kobong B', capacity: 26, names: ['Dzakwan', 'Fawaz', 'Affan', 'Jibril', 'Ahdan', 'Alip', 'Azam', 'Husain', 'Fayyad', 'Hafidz H', 'Birru', 'Saad', 'Syahid', 'Zahid', 'Yasir', 'Abyan', 'Ahmad', 'Akbar', 'Bilal', 'Jamil', 'Alfi', 'Sunan', 'Khairul', 'Fadil', 'Ubadah', 'Afkar'] },
  { name: 'Kobong C', capacity: 5, names: ['ZEIN', 'HASBI', 'ZIDAN', 'FARIS', 'MUMTAZ'] },
]

const ACTIVITIES = [
  'TAHAJUD', 'ZIYADAH PAGI', 'ZIYADAH SORE', 'SETORAN PAGI', 'SETORAN MALAM',
  'MURAJAAH/TAHSIN', 'KAJIAN KITAB', 'PIKET', 'MUSYAWARAH', 'YASINAN',
  'MARHABAAN', 'MUHADHARAH/TAMRINAN',
]

// 37 pelanggaran, nama & teks hukuman persis dokumen sumber.
// studentPointDeduction disimpan sebagai nilai absolut; pengurangan diterapkan saat transaksi.
const VIOLATIONS = [
  { no: 1, name: 'Berkata kasar', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['Teguran + istighfar lisan 33x', 'Push up 15 + istighfar lisan 33x', '-'] },
  { no: 2, name: 'Membuang sampah sembarangan', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['Denda 2rb/sampah', 'Denda 10rb/sampah', '-'] },
  { no: 3, name: 'Tidak menjalankan piket', severity: 'SEDANG', deduction: 25, reporter: 10, levels: ['-', 'Piket disektor yg ditentukan selama 3 hari', 'Piket disektor yg ditentukan selama 7 hari'] },
  { no: 4, name: 'Tidak serius dan tidak antusias dalam mengikuti kegiatan (tidur, ngobrol, bercanda, dll)', severity: 'RINGAN', deduction: 20, reporter: 5, levels: ['Berdiri selama kegiatan berlangsung dan denda min. Rp. 2000', 'Tadarus Al – Qur’an 1 juz berdiri', 'Dijemur di depan umum'] },
  { no: 5, name: 'Telat mengikuti kegiatan', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['-', 'Berdiri didepan pintu masjid (kelas) selama 30 menit', 'Berdiri didepan pintu masjid (kelas) selama kegiatan berlangsung'] },
  { no: 6, name: 'Tidak mengikuti kegiatan', severity: 'SEDANG', deduction: 35, reporter: 10, levels: ['-', 'Menulis ½ juz Alquran dan denda Rp. 2000', 'Menulis 1 juz Alquran + Tadarus 3 Juz Alquran + Denda Rp. 10000'] },
  { no: 7, name: 'Telat shalat berjamaah', severity: 'RINGAN', deduction: 20, reporter: 5, levels: ['Denda Min. Rp.5000', 'Berada di shaf pertama selama 3 hari berturut turut', '-'] },
  { no: 8, name: 'Tidak shalat berjamaah', severity: 'SEDANG', deduction: 40, reporter: 15, levels: ['Denda RP.5000 + piket di 1 sektor selama 1 minggu', 'Dijemur depan umum + piket di 1 sektor selama 1 minggu', '-'] },
  { no: 9, name: 'Tidur malam terlambat', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['Tadarus 1 juz Al – Qur’an berdiri', '-', '-'] },
  { no: 10, name: 'Keluar Pondok Tanpa Izin (keperluan pribadi/pondok)', severity: 'BERAT', deduction: 80, reporter: 25, levels: ['-', 'Pekerjaan sukarela (ditentukan oleh Rais ‘Aam)', 'Pencabutan izin keluar'] },
  { no: 11, name: 'Mencuri', severity: 'SANGAT_BERAT', deduction: 150, reporter: 50, levels: ['Sidang + botak', 'Sidang + jilid 17x', 'Pemanggilan orang tua'] },
  { no: 12, name: 'Ghosob', severity: 'SEDANG', deduction: 25, reporter: 10, levels: ['Teguran + istighfar lisan 33x', 'Istighfar lisan 50x (disaksikan pemilik barang)', '-'] },
  { no: 13, name: 'Merusak/menghilangkan fasilitas pondok', severity: 'SEDANG', deduction: 50, reporter: 15, levels: ['-', 'Ganti rugi sesuai harga barang yang dirusak/dihilangkan', 'Ganti rugi 5x lipat dari harga barang'] },
  { no: 14, name: 'Tidak mencuci dan merapihkan bekas makan/minum', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['Denda Rp. 5000 (seharga alat makan/minum)', 'Dijemur depan umum + Denda Rp. 5000', '-'] },
  { no: 15, name: "Interaksi dengan lawan jenis tanpa alasan syar'i", severity: 'SANGAT_BERAT', deduction: 120, reporter: 40, levels: ['-', 'Sidang + botak', 'Pemanggilan orang tua'] },
  { no: 16, name: 'Gaduh di malam hari dan waktu sholat', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['Teguran', 'Istighfar lisan 33x', '-'] },
  { no: 17, name: 'Melakukan perundungan (bullying) verbal/fisik', severity: 'SANGAT_BERAT', deduction: 150, reporter: 50, levels: ['Sidang + botak', 'Sanksi social', 'Pemanggilan orang tua'] },
  { no: 18, name: 'Mewarnai rambut', severity: 'BERAT', deduction: 60, reporter: 20, levels: ['-', 'Dipangkas dibagian rambut yg diwarnai', 'Botak'] },
  { no: 19, name: 'Membawa / Menggunakan barang berisi konten tidak Islami', severity: 'BERAT', deduction: 75, reporter: 25, levels: ['-', '-', 'Disita (tidak dikembalikan)'] },
  { no: 20, name: 'Membawa HP', severity: 'SANGAT_BERAT', deduction: 100, reporter: 35, levels: ['-', 'Disita (tidak dikembalikan dan jadi inventaris)', 'Dihancurkan'] },
  { no: 21, name: 'Berpakaian tidak syari', severity: 'SEDANG', deduction: 40, reporter: 15, levels: ['Istighfar lisan + push up (20x)', 'Jilid 17x', '-'] },
  { no: 22, name: 'Membiarkan barang pribadi/ pakaian/panduk selama 2 hari', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['-', 'Menjadi milik orang yg memungut', 'Dibuang atau dibakar'] },
  { no: 23, name: 'Bercanda di luar batas syari', severity: 'SEDANG', deduction: 25, reporter: 10, levels: ['Istighfar lisan + sit up (20x)', 'Sanksi social', '-'] },
  { no: 24, name: 'Membawa barang elektronik tanpa izin pengurus', severity: 'BERAT', deduction: 75, reporter: 25, levels: ['-', '-', 'Disita (tidak dikembalikan)'] },
  { no: 25, name: 'Tidak merapikan bekas tidur', severity: 'RINGAN', deduction: 10, reporter: 5, levels: ['Denda Rp. 5000', '-', '-'] },
  { no: 26, name: 'Keluar tidak memakai sandal', severity: 'RINGAN', deduction: 10, reporter: 5, levels: ['Membersihkan area yang ditentukan oleh muaddib', 'Denda Min. Rp. 5000', '-'] },
  { no: 27, name: 'Keluar pondok tidak pakai Peci/kopeah', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['Denda Min. Rp. 5000', 'Pencabutan izin keluar', '-'] },
  { no: 28, name: 'Tidak meletakan barang pribadi pada tempatnya', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['-', '-', 'Dibuang/dibakar/barang milik umum'] },
  { no: 29, name: 'Tidak meletakan barang pondok pada tempatnya', severity: 'RINGAN', deduction: 20, reporter: 5, levels: ['Merapikan kembali barang + istighfar lisan', 'Piket di 1 sektor selama 1 minggu', '-'] },
  { no: 30, name: 'Merokok (didalam maupun diluar pondok)', severity: 'SANGAT_BERAT', deduction: 150, reporter: 50, levels: ['Sidang + botak', 'Sidang + jilid 17x', 'Pemanggilan orang tua'] },
  { no: 31, name: 'Berkelahi', severity: 'SANGAT_BERAT', deduction: 100, reporter: 35, levels: ['-', 'Sidang + botak', '-'] },
  { no: 32, name: 'Menggunakan hp pondok untuk hal lain selain kontak ortu', severity: 'SEDANG', deduction: 30, reporter: 10, levels: ['Dijemur depan umum + Istighfar lisan', 'Hak penggunaan HP inventaris dicabut sementara', '-'] },
  { no: 33, name: 'Melebihi batas waktu nelpon yang ditentukan', severity: 'RINGAN', deduction: 15, reporter: 5, levels: ['Pengurangan durasi nelpon sesuai waktu korupsi', 'Hak penggunaan HP inventaris dicabut sementara', '-'] },
  { no: 34, name: 'Menyimpan buku bacaan (novel/cerpen/majalah, dll) di kobong', severity: 'SEDANG', deduction: 30, reporter: 10, levels: ['-', '-', 'Disita (tidak dikembalikan)'] },
  { no: 35, name: 'Membawa buku bacaan/kitab ke luar perpustakaan', severity: 'RINGAN', deduction: 20, reporter: 5, levels: ['Mengembalikan buku + Denda Min. Rp.5000', 'Pencabutan izin masuk perpustakaan', '-'] },
  { no: 36, name: 'Menyimpan uang pribadi (tidak dititipkan) > Rp 20.000', severity: 'SEDANG', deduction: 30, reporter: 10, levels: ['-', '50% uang ditemukan masuk kas/infaq', '100% uang ditemukan masuk kas/infaq'] },
  { no: 37, name: 'Masuk kobong lain tanpa izin/tidur di kobong lain', severity: 'RINGAN', deduction: 20, reporter: 5, levels: ['Teguran + lari keliling halaman pondok 5x', 'Denda min. Rp. 10.000', 'Denda min. Rp. 50.000'] },
]

const ACHIEVEMENTS = [
  { name: 'Konsisten setoran ziyadah 1 halaman per setoran selama 1 pekan (total 11 halaman)', points: 75 },
  { name: 'Konsisten shalat berjamaah 5 waktu selama 1 hari tanpa telat', points: 20 },
  { name: 'Membersihkan (menyapu/mengepel) wilayah yang kotor', points: 10 },
  { name: 'Merapikan barang yang berserakan/membuang sampah yang tercecer', points: 5 },
  { name: 'Menjaga kebersihan dan kerapihan kobong setiap waktu selama 1 pekan (masing-masing penghuni)', points: 25 },
]

const REWARDS = [
  { name: 'Mendapat izin belanja online', pointCost: 75 },
  { name: 'Mendapat izin mengakses internet via laptop selama 30 menit', pointCost: 125 },
  { name: 'Mendapat durasi tambahan 10 menit saat jadwal telpon ortu', pointCost: 25 },
  { name: 'Mendapat izin telpon diluar jadwal selama 10 menit', pointCost: 35 },
  { name: 'Mendapat pengurangan 1 hari durasi hukuman yang sedang dijalani', pointCost: 75 },
  { name: 'Mendapat pengurangan 3 hari durasi hukuman yang sedang dijalani', pointCost: 150 },
  { name: 'Mendapat pengurangan 7 hari durasi hukuman yang sedang dijalani', pointCost: 250 },
  { name: 'Mendapat izin keluar pondok di hari ahad selama 1 jam', pointCost: 150 },
  { name: 'Mendapat izin keluar pondok di hari ahad selama 3 jam', pointCost: 250 },
  { name: 'Mendapat izin keluar pondok di hari ahad selama 4 jam', pointCost: 300 },
]

const SETTINGS = [
  ['point.initial', '500', 'number', 'Poin awal setiap santri sesuai dokumen sumber.'],
  ['point.threshold.sp1', '300', 'number', 'Peringatan SP 1 jika poin di bawah nilai ini.'],
  ['point.threshold.sp2', '150', 'number', 'Peringatan SP 2 + pemanggilan orang tua.'],
  ['point.threshold.relocation', '100', 'number', 'Pemindahan ke Pondok Cabang Pabuaran.'],
  ['point.threshold.pleno', '0', 'number', 'Sidang pleno pengurus/pemulangan jika poin 0 atau minus.'],
  ['point.fake_report_penalty', '50', 'number', 'Pengurangan poin pelapor jika laporan palsu terbukti.'],
  ['point.reporter_reward_after_verification_only', 'true', 'boolean', 'Poin pelapor hanya diberikan setelah laporan diverifikasi.'],
  ['reward.min_points_first', '600', 'number', 'Syarat pertama kali mengajukan penukaran reward.'],
  ['reward.max_redemptions_per_month', '2', 'number', 'Batas jumlah penukaran reward per bulan.'],
  ['reward.max_points_per_month', '300', 'number', 'Batas total poin penukaran per bulan.'],
  ['reward.allowed_day', 'AHAD', 'string', 'Hari penukaran reward sesuai dokumen sumber.'],
  ['app.timezone', 'Asia/Jakarta', 'string', 'Zona waktu aplikasi.'],
  ['app.name', 'E-Absensi Darun Nahdhah', 'string', 'Nama aplikasi.'],
]

const seedKey = (value) => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

async function upsertUser({ name, displayName = name, username, email, password, roleId, branchId = null, canTeach = false, portalStudentId = null }) {
  const existing = await prisma.user.findUnique({ where: { username } })
  if (existing) {
    const matches = await bcrypt.compare(password, existing.passwordHash)
    // Selaraskan hanya bila hash tidak cocok dengan nilai SEED_*_PASSWORD di .env.
    // Tidak ada password acak; nilai selalu berasal dari konfigurasi eksplisit.
    const shouldSync = !matches && process.env.SEED_SYNC_PASSWORDS !== 'false'
    return prisma.user.update({
      where: { id: existing.id },
      data: {
        name, displayName, email, roleId, branchId, canTeach, portalStudentId,
        ...(shouldSync ? { passwordHash: await bcrypt.hash(password, 12) } : {}),
      },
    })
  }
  return prisma.user.create({
    data: { name, displayName, username, email, passwordHash: await bcrypt.hash(password, 12), roleId, branchId, canTeach, portalStudentId },
  })
}

async function main() {
  console.log('Seeding E-Absensi Darun Nahdhah...')

  const roleDefs = [
    ['SUPER_ADMIN', 'Super Admin', 'Akses seluruh cabang, verifikasi laporan, koreksi, dan audit.'],
    ['ADMIN', 'Admin (Ustadz/Ustadzah)', 'Mengelola data operasional cabang yang ditugaskan.'],
    ['WALI_MURID', 'Wali Murid', 'Hanya membaca data satu santri yang terhubung.'],
  ]
  const roles = {}
  for (const [name, label, description] of roleDefs) {
    roles[name] = await prisma.role.upsert({ where: { name }, update: { description }, create: { name, description } })
  }
  const roleLabel = Object.fromEntries(roleDefs.map(([name, label]) => [name, label]))
  for (const [name, label] of Object.entries(roleLabel)) {
    await prisma.role.update({ where: { name }, data: { description: roles[name].description || label } })
  }

  // Cabang tidak dikarang: seluruh santri awal ditandai "Belum Ditentukan".
  const branch = await prisma.branch.upsert({
    where: { name: 'Belum Ditentukan' },
    update: { status: 'BELUM_DITENTUKAN' },
    create: { name: 'Belum Ditentukan', status: 'BELUM_DITENTUKAN', address: null, responsiblePerson: null },
  })

  const superadmin = await upsertUser({
    name: 'Super Administrator', username: process.env.SEED_SUPERADMIN_USERNAME || 'superadmin',
    email: process.env.SEED_SUPERADMIN_EMAIL || 'superadmin@darunnahdhah.id',
    password: process.env.SEED_SUPERADMIN_PASSWORD || 'SuperAdmin#2026',
    roleId: roles.SUPER_ADMIN.id,
  })
  const admin = await upsertUser({
    name: 'Admin Demo (Ustadz/Ustadzah)', username: process.env.SEED_ADMIN_USERNAME || 'admin.cabang',
    email: process.env.SEED_ADMIN_EMAIL || 'admin.cabang@darunnahdhah.id',
    password: process.env.SEED_ADMIN_PASSWORD || 'AdminCabang#2026',
    roleId: roles.ADMIN.id, branchId: branch.id, canTeach: true,
  })
  const wali = await upsertUser({
    name: 'Wali Murid Demo', username: process.env.SEED_WALI_USERNAME || 'wali.santri',
    email: process.env.SEED_WALI_EMAIL || 'wali.santri@darunnahdhah.id',
    password: process.env.SEED_WALI_PASSWORD || 'WaliSantri#2026',
    roleId: roles.WALI_MURID.id,
  })

  const dormByName = {}
  for (const kobong of KOBONG) {
    dormByName[kobong.name] = await prisma.dormitory.upsert({
      where: { branchId_name: { branchId: branch.id, name: kobong.name } },
      update: { capacity: kobong.capacity, genderCategory: null, status: 'AKTIF' },
      create: { branchId: branch.id, name: kobong.name, capacity: kobong.capacity, genderCategory: null, status: 'AKTIF' },
    })
  }

  let studentNo = 0
  let firstStudent = null
  for (const kobong of KOBONG) {
    for (const fullName of kobong.names) {
      studentNo += 1
      const nis = `DN-${String(24000 + studentNo).padStart(5, '0')}`
      const student = await prisma.student.upsert({
        where: { nis },
        update: {
          fullName,
          branchId: branch.id,
          dormitoryId: dormByName[kobong.name].id,
          status: 'AKTIF',
        },
        create: {
          nis,
          fullName,
          gender: null,
          branchId: branch.id,
          dormitoryId: dormByName[kobong.name].id,
          status: 'AKTIF',
          initialPoints: 500,
          currentPoints: 500,
        },
      })
      if (!firstStudent) firstStudent = student
    }
  }
  // Tidak ada role login SANTRI. Jika akun lama masih ada, nonaktifkan dan
  // pindahkan ke WALI_MURID agar foreign key tetap valid; Student tidak dihapus.
  const legacySantriUsername = process.env.SEED_SANTRI_USERNAME || firstStudent.nis.toLowerCase()
  const legacySantri = await prisma.user.findUnique({ where: { username: legacySantriUsername } })
  if (legacySantri) {
    await prisma.user.update({
      where: { id: legacySantri.id },
      data: { status: 'NONAKTIF', roleId: roles.WALI_MURID.id, portalStudentId: null },
    })
  }

  await prisma.guardianStudent.upsert({
    where: { userId: wali.id },
    update: { studentId: firstStudent.id, relationship: 'Wali' },
    create: { userId: wali.id, studentId: firstStudent.id, relationship: 'Wali' },
  })

  const categories = {}
  for (const [name, gender] of [['Seluruh Santri', null], ['Seluruh Ikhwan', 'IKHWAN'], ['Seluruh Akhwat', 'AKHWAT']]) {
    categories[name] = await prisma.activityCategory.upsert({
      where: { name },
      update: { genderCategory: gender },
      create: { name, genderCategory: gender },
    })
  }

  for (const name of ACTIVITIES) {
    await prisma.activity.upsert({
      where: { sourceKey: `master:${seedKey(name)}` },
      update: { name, branchId: null, participantCategoryId: categories['Seluruh Santri'].id },
      create: {
        sourceKey: `master:${seedKey(name)}`,
        name,
        branchId: null,
        participantCategoryId: categories['Seluruh Santri'].id,
        description: 'Master kegiatan awal dari dokumen sumber. Jadwal belum ditetapkan.',
      },
    })
  }

  for (const item of VIOLATIONS) {
    let violation = await prisma.violation.findUnique({ where: { name: item.name } })
    if (!violation) {
      violation = await prisma.violation.create({ data: { name: item.name, severity: item.severity, description: `Pelanggaran nomor ${item.no} pada dokumen sumber.` } })
    }
    for (let level = 1; level <= 3; level += 1) {
      await prisma.violationLevel.upsert({
        where: { violationId_level: { violationId: violation.id, level } },
        update: {
          punishmentDescription: item.levels[level - 1],
          studentPointDeduction: item.deduction,
          reporterPointReward: item.reporter,
        },
        create: {
          violationId: violation.id,
          level,
          punishmentDescription: item.levels[level - 1],
          studentPointDeduction: item.deduction,
          reporterPointReward: item.reporter,
        },
      })
    }
  }

  for (const item of ACHIEVEMENTS) {
    await prisma.achievement.upsert({
      where: { name: item.name },
      update: { points: item.points },
      create: { name: item.name, points: item.points, description: 'Prestasi/kebaikan dari dokumen sumber.' },
    })
  }

  for (const item of REWARDS) {
    await prisma.reward.upsert({
      where: { name: item.name },
      update: { pointCost: item.pointCost },
      create: { name: item.name, pointCost: item.pointCost, description: 'Reward dari dokumen sumber.' },
    })
  }

  for (const [settingKey, settingValue, valueType, description] of SETTINGS) {
    await prisma.appSetting.upsert({
      where: { settingKey },
      update: { settingValue, valueType, description },
      create: { settingKey, settingValue, valueType, description },
    })
  }

  const counts = {
    roles: await prisma.role.count(),
    branches: await prisma.branch.count(),
    dormitories: await prisma.dormitory.count(),
    students: await prisma.student.count(),
    activities: await prisma.activity.count(),
    violations: await prisma.violation.count(),
    violationLevels: await prisma.violationLevel.count(),
    achievements: await prisma.achievement.count(),
    rewards: await prisma.reward.count(),
    users: await prisma.user.count(),
  }
  console.log('Seed selesai:', counts)
  console.log('Akun development (password diambil dari variabel SEED_*_PASSWORD pada .env):')
  console.log(`- Super Admin : ${superadmin.username}`)
  console.log(`- Admin (Ustadz/Ustadzah): ${admin.username}`)
  console.log(`- Wali Murid : ${wali.username} (terhubung ke ${firstStudent.fullName})`)
  if (legacySantri) console.log(`- Akun Santri lama: ${legacySantri.username} (NONAKTIF, tidak dapat login)`)
  console.log('Password sengaja tidak dicetak. WAJIB ganti sebelum dipakai untuk data nyata.')
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1 })
  .finally(async () => { await prisma.$disconnect() })
