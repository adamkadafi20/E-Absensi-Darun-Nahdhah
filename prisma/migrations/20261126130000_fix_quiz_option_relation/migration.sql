-- Perbaikan relasi opsi kuis: question_id harus merujuk ke pertanyaan kuis,
-- bukan ke tabel kuis. Tidak ada tabel/data yang dihapus.

-- DropForeignKey
ALTER TABLE `learning_quiz_options` DROP FOREIGN KEY `learning_quiz_options_question_id_fkey`;

-- DropForeignKey
ALTER TABLE `learning_quiz_options` DROP FOREIGN KEY `learning_quiz_options_quizQuestionId_fkey`;

-- AlterTable
ALTER TABLE `learning_quiz_options` DROP COLUMN `quizQuestionId`;

-- AddForeignKey
ALTER TABLE `learning_quiz_options` ADD CONSTRAINT `learning_quiz_options_question_id_fkey` FOREIGN KEY (`question_id`) REFERENCES `learning_quiz_questions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
