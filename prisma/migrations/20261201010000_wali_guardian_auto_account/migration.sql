-- Akun Wali Murid otomatis dari NIS santri.
-- AMAN: backward-compatible, tanpa DROP/reset, tanpa mengubah NIS/relasi lama.

-- Email tidak lagi diwajibkan untuk autentikasi. MySQL mengizinkan banyak NULL
-- pada kolom dengan unique index, sehingga akun baru tidak perlu email palsu.
ALTER TABLE `users` MODIFY COLUMN `email` VARCHAR(191) NULL;

-- Penanda kata sandi sementara (NIS) wajib diganti pada login pertama.
ALTER TABLE `users` ADD COLUMN `must_change_password` BOOLEAN NOT NULL DEFAULT false;

-- Identitas tampilan diambil dari username bila nama lama kosong.
UPDATE `users` SET `name` = `username` WHERE `name` IS NULL OR `name` = '';
