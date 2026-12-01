-- Pemisahan identitas tampilan dan username login.
-- AMAN: backward-compatible, tanpa DROP/reset, tanpa mengubah username/NIS/relasi.

ALTER TABLE `users` ADD COLUMN `display_name` VARCHAR(100) NULL;

-- Data lama tetap terbaca: nama tampilan mengikuti nilai `name` yang sudah ada.
UPDATE `users` SET `display_name` = `name` WHERE `display_name` IS NULL;
UPDATE `users` SET `display_name` = `username` WHERE `display_name` IS NULL OR `display_name` = '';

ALTER TABLE `users` MODIFY COLUMN `display_name` VARCHAR(100) NOT NULL;

-- Jaga agar alias lama selalu mengikuti nama tampilan.
UPDATE `users` SET `name` = `display_name` WHERE `name` <> `display_name`;
