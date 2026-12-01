-- Indeks pendukung kueri rentang tanggal kalender.
-- Penambahan indeks bersifat backward-compatible: tidak ada kolom/tabel/baris yang dihapus.
CREATE INDEX `activities_activity_date_idx` ON `activities`(`activity_date`);
