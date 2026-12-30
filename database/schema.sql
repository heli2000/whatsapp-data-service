-- MySQL schema for whatsapp-data-service user management, auth sessions & auto-forward configs
CREATE DATABASE IF NOT EXISTS `whatsapp_service`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `whatsapp_service`;

CREATE TABLE IF NOT EXISTS `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('admin', 'user') NOT NULL DEFAULT 'user',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_login_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_sessions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_user_sessions_token_hash` (`token_hash`),
  KEY `idx_user_sessions_user_id` (`user_id`),
  KEY `idx_user_sessions_expires_at` (`expires_at`),
  CONSTRAINT `fk_user_sessions_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `forward_configs` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `channel_input` VARCHAR(500) NOT NULL,
  `channel_jid` VARCHAR(190) NULL,
  `channel_name` VARCHAR(255) NULL,
  `group_names_json` TEXT NOT NULL,
  `current_brand_name` VARCHAR(500) NOT NULL DEFAULT '',
  `brand_title` VARCHAR(500) NOT NULL DEFAULT '',
  `brand_position` ENUM('top', 'bottom') NOT NULL DEFAULT 'top',
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `last_checked_at` DATETIME NULL,
  `last_forwarded_at` DATETIME NULL,
  `last_error` VARCHAR(500) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_forward_configs_user` (`user_id`),
  CONSTRAINT `fk_forward_configs_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `forwarded_channel_messages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `config_id` INT UNSIGNED NOT NULL,
  `message_id` VARCHAR(190) NOT NULL,
  `message_preview` VARCHAR(300) NULL,
  `sent_group_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `failed_groups_json` TEXT NULL,
  `is_baseline` TINYINT(1) NOT NULL DEFAULT 0,
  `forwarded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_forwarded_config_message` (`config_id`, `message_id`),
  KEY `idx_forwarded_config_time` (`config_id`, `forwarded_at`),
  CONSTRAINT `fk_forwarded_messages_config`
    FOREIGN KEY (`config_id`) REFERENCES `forward_configs` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
