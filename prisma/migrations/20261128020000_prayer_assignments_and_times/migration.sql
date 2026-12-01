-- Penugasan pengabsen dan waktu sholat per cabang.
-- Migrasi ADDITIVE: hanya membuat tabel baru dan indeks; tidak menghapus/mengubah data lama.

CREATE TABLE `prayer_attendance_assignments` (
    `id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `role_snapshot` ENUM('SUPER_ADMIN', 'ADMIN', 'WALI_MURID') NOT NULL,
    `branch_id` VARCHAR(191) NOT NULL,
    `gender_category` ENUM('IKHWAN', 'AKHWAT') NOT NULL,
    `assignment_date` DATE NOT NULL,
    `status` ENUM('AKTIF', 'NONAKTIF') NOT NULL DEFAULT 'AKTIF',
    `created_by` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `assignment_identity`(`user_id`, `assignment_date`, `branch_id`, `gender_category`, `status`),
    INDEX `prayer_attendance_assignments_assignment_date_status_idx`(`assignment_date`, `status`),
    INDEX `prayer_attendance_assignments_branch_id_assignment_date_idx`(`branch_id`, `assignment_date`),
    INDEX `prayer_attendance_assignments_user_id_idx`(`user_id`),
    INDEX `prayer_attendance_assignments_created_by_idx`(`created_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `prayer_times` (
    `id` VARCHAR(191) NOT NULL,
    `branch_id` VARCHAR(191) NOT NULL,
    `subuh` VARCHAR(5) NOT NULL,
    `dzuhur` VARCHAR(5) NOT NULL,
    `ashar` VARCHAR(5) NOT NULL,
    `maghrib` VARCHAR(5) NOT NULL,
    `isya` VARCHAR(5) NOT NULL,
    `updated_by` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `prayer_times_branch_id_key`(`branch_id`),
    INDEX `prayer_times_updated_by_idx`(`updated_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `prayer_attendance_assignments`
    ADD CONSTRAINT `PrayerAttendanceAssignment_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `PrayerAttendanceAssignment_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `PrayerAttendanceAssignment_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `prayer_times`
    ADD CONSTRAINT `PrayerTime_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT `PrayerTime_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `attendance`
    ADD INDEX `attendance_recorded_by_attendance_date_idx`(`recorded_by`, `attendance_date`);
