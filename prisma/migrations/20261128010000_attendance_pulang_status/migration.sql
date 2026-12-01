-- Menambah status PULANG tanpa mengubah atau menghapus record lama.
-- TIDAK_HADIR dan TERLAMBAT tetap dipertahankan untuk data historis.
ALTER TABLE `attendance`
  MODIFY `status` ENUM('HADIR', 'IZIN', 'SAKIT', 'TERLAMBAT', 'TIDAK_HADIR', 'PULANG') NOT NULL;
