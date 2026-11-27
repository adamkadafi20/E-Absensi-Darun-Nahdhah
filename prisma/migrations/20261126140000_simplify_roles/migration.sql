-- Penyederhanaan role autentikasi menjadi tepat tiga role.
-- AMAN: tidak ada DROP TABLE, tidak ada reset, tidak ada penghapusan Student,
-- absensi, tahfidz, nilai, progres, atau relasi guardian_students.

-- 1. Perlebar enum dulu agar nilai baru valid sebelum UPDATE. MySQL pada mode non-strict
--    menyimpan nilai enum yang belum dikenal sebagai string kosong.
ALTER TABLE `Role` MODIFY `name` ENUM('SUPER_ADMIN', 'ADMIN_CABANG', 'WALI_SANTRI', 'SANTRI', 'ADMIN', 'WALI_MURID') NOT NULL;

-- 2. Pulihkan kemungkinan nilai kosong dari percobaan sebelumnya (idempotent).
UPDATE `Role` SET `name` = 'ADMIN_CABANG' WHERE `name` = '';

-- 3. Petakan role lama ke role kanonik baru.
UPDATE `Role` SET `name` = 'ADMIN' WHERE `name` = 'ADMIN_CABANG';
UPDATE `Role` SET `name` = 'WALI_MURID' WHERE `name` = 'WALI_SANTRI';

-- 4. Nonaktifkan akun login Santri lama. Data Student tetap utuh.
--    portal_student_id dilepaskan hanya dari akun login tersebut; relasi
--    guardian_students tidak disentuh. Akun dipindah ke WALI_MURID agar FK role
--    tetap valid, tetapi statusnya NONAKTIF sehingga tidak bisa login.
UPDATE `users` u
SET u.`status` = 'NONAKTIF',
    u.`portal_student_id` = NULL,
    u.`role_id` = (SELECT r.`id` FROM `Role` r WHERE r.`name` = 'WALI_MURID')
WHERE u.`role_id` = (SELECT s.`id` FROM `Role` s WHERE s.`name` = 'SANTRI');

-- 5. Hapus hanya baris role SANTRI setelah tidak ada akun yang memakainya.
DELETE FROM `Role` WHERE `name` = 'SANTRI';

-- 6. Sesuaikan enum database dengan schema Prisma akhir (dari prisma migrate diff).
ALTER TABLE `Role` MODIFY `name` ENUM('SUPER_ADMIN', 'ADMIN', 'WALI_MURID') NOT NULL;
