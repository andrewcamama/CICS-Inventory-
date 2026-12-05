-- ============================================================================
-- CICS Inventory and Asset Tracking Management System with QR Code
-- College of Information and Computing Sciences (CICS)
-- Mindanao State University - Main Campus, Marawi City
-- Compatible with MySQL 8.0+ / MariaDB 10.4+ (XAMPP)
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `cics_inventory`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `cics_inventory`;

SET FOREIGN_KEY_CHECKS = 0;

DROP VIEW IF EXISTS `v_active_borrowings`;
DROP VIEW IF EXISTS `v_inventory_summary`;
DROP TABLE IF EXISTS `inventory_reports`;
DROP TABLE IF EXISTS `audit_logs`;
DROP TABLE IF EXISTS `scan_logs`;
DROP TABLE IF EXISTS `borrow_transactions`;
DROP TABLE IF EXISTS `borrowers`;
DROP TABLE IF EXISTS `property_updates`;
DROP TABLE IF EXISTS `qr_codes`;
DROP TABLE IF EXISTS `properties`;
DROP TABLE IF EXISTS `locations`;
DROP TABLE IF EXISTS `categories`;
DROP TABLE IF EXISTS `users`;

SET FOREIGN_KEY_CHECKS = 1;

-- ----------------------------------------------------------------------------
-- 1. Users
-- ----------------------------------------------------------------------------
CREATE TABLE `users` (
  `user_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(60) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(150) NULL,
  `role` ENUM('admin', 'property_custodian', 'staff') NOT NULL DEFAULT 'staff',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `failed_logins` INT UNSIGNED NOT NULL DEFAULT 0,
  `locked_until` DATETIME NULL,
  `last_login_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `uq_users_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Categories
-- ----------------------------------------------------------------------------
CREATE TABLE `categories` (
  `category_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category_name` VARCHAR(100) NOT NULL,
  `description` VARCHAR(255) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`category_id`),
  UNIQUE KEY `uq_categories_name` (`category_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Locations
-- ----------------------------------------------------------------------------
CREATE TABLE `locations` (
  `location_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `location_name` VARCHAR(120) NOT NULL,
  `building` VARCHAR(100) NOT NULL DEFAULT 'CICS Building',
  `room_number` VARCHAR(40) NULL,
  `description` VARCHAR(255) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`location_id`),
  UNIQUE KEY `uq_locations_name` (`location_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. Properties
-- ----------------------------------------------------------------------------
CREATE TABLE `properties` (
  `property_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `property_code` VARCHAR(40) NOT NULL,
  `property_name` VARCHAR(160) NOT NULL,
  `description` TEXT NULL,
  `category_id` INT UNSIGNED NOT NULL,
  `brand` VARCHAR(100) NULL,
  `model` VARCHAR(100) NULL,
  `serial_number` VARCHAR(120) NULL,
  `acquisition_date` DATE NULL,
  `acquisition_cost` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `location_id` INT UNSIGNED NOT NULL,
  `assigned_personnel` VARCHAR(150) NULL,
  `property_condition` ENUM('Good', 'Fair', 'Needs Repair', 'Damaged', 'Condemned') NOT NULL DEFAULT 'Good',
  `property_status` ENUM('Available', 'Borrowed', 'Under Maintenance', 'Missing', 'Disposed') NOT NULL DEFAULT 'Available',
  `created_by` INT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`property_id`),
  UNIQUE KEY `uq_properties_code` (`property_code`),
  KEY `idx_properties_serial` (`serial_number`),
  KEY `idx_properties_status` (`property_status`),
  KEY `idx_properties_condition` (`property_condition`),
  CONSTRAINT `fk_properties_category` FOREIGN KEY (`category_id`) REFERENCES `categories` (`category_id`),
  CONSTRAINT `fk_properties_location` FOREIGN KEY (`location_id`) REFERENCES `locations` (`location_id`),
  CONSTRAINT `fk_properties_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. QR Codes
-- ----------------------------------------------------------------------------
CREATE TABLE `qr_codes` (
  `qr_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `property_id` INT UNSIGNED NOT NULL,
  `qr_value` VARCHAR(120) NOT NULL,
  `barcode_value` VARCHAR(120) NULL,
  `qr_image_data` LONGTEXT NULL,
  `generated_by` INT UNSIGNED NULL,
  `generated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`qr_id`),
  UNIQUE KEY `uq_qr_property` (`property_id`),
  UNIQUE KEY `uq_qr_value` (`qr_value`),
  KEY `idx_qr_barcode` (`barcode_value`),
  CONSTRAINT `fk_qr_property` FOREIGN KEY (`property_id`) REFERENCES `properties` (`property_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_qr_user` FOREIGN KEY (`generated_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Property Updates History
-- ----------------------------------------------------------------------------
CREATE TABLE `property_updates` (
  `update_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `property_id` INT UNSIGNED NOT NULL,
  `field_name` VARCHAR(80) NOT NULL,
  `old_value` TEXT NULL,
  `new_value` TEXT NULL,
  `remarks` VARCHAR(255) NULL,
  `updated_by` INT UNSIGNED NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`update_id`),
  KEY `idx_pu_property` (`property_id`),
  KEY `idx_pu_updated_at` (`updated_at`),
  CONSTRAINT `fk_pu_property` FOREIGN KEY (`property_id`) REFERENCES `properties` (`property_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pu_user` FOREIGN KEY (`updated_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. Borrowers
-- ----------------------------------------------------------------------------
CREATE TABLE `borrowers` (
  `borrower_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `borrower_name` VARCHAR(150) NOT NULL,
  `id_number` VARCHAR(60) NOT NULL,
  `borrower_type` ENUM('Faculty', 'Staff', 'Student', 'Guest') NOT NULL DEFAULT 'Faculty',
  `department` VARCHAR(120) NOT NULL DEFAULT 'CICS',
  `contact_number` VARCHAR(40) NULL,
  `email` VARCHAR(150) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`borrower_id`),
  KEY `idx_borrower_id_number` (`id_number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. Borrow Transactions
-- ----------------------------------------------------------------------------
CREATE TABLE `borrow_transactions` (
  `transaction_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `transaction_code` VARCHAR(40) NOT NULL,
  `property_id` INT UNSIGNED NOT NULL,
  `borrower_id` INT UNSIGNED NOT NULL,
  `purpose` VARCHAR(255) NOT NULL,
  `expected_return_date` DATE NOT NULL,
  `transaction_status` ENUM('Pending', 'Rejected', 'Released', 'Returned') NOT NULL DEFAULT 'Pending',
  `rejection_reason` TEXT NULL,
  `requested_by` INT UNSIGNED NULL,
  `requested_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `reviewed_by` INT UNSIGNED NULL,
  `reviewed_at` DATETIME NULL,
  `released_by` INT UNSIGNED NULL,
  `released_at` DATETIME NULL,
  `condition_on_release` VARCHAR(50) NULL,
  `received_by` INT UNSIGNED NULL,
  `returned_at` DATETIME NULL,
  `condition_on_return` VARCHAR(50) NULL,
  `is_complete_on_return` TINYINT(1) NULL,
  `return_remarks` TEXT NULL,
  PRIMARY KEY (`transaction_id`),
  UNIQUE KEY `uq_bt_code` (`transaction_code`),
  KEY `idx_bt_property_status` (`property_id`, `transaction_status`),
  KEY `idx_bt_expected_return` (`expected_return_date`),
  CONSTRAINT `fk_bt_property` FOREIGN KEY (`property_id`) REFERENCES `properties` (`property_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_bt_borrower` FOREIGN KEY (`borrower_id`) REFERENCES `borrowers` (`borrower_id`),
  CONSTRAINT `fk_bt_requested_by` FOREIGN KEY (`requested_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_bt_reviewed_by` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_bt_released_by` FOREIGN KEY (`released_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_bt_received_by` FOREIGN KEY (`received_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. Scan Logs
-- ----------------------------------------------------------------------------
CREATE TABLE `scan_logs` (
  `scan_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `scanned_code` VARCHAR(160) NOT NULL,
  `scan_method` ENUM('QR', 'Barcode', 'Manual') NOT NULL DEFAULT 'QR',
  `module` VARCHAR(80) NOT NULL,
  `property_id` INT UNSIGNED NULL,
  `scanned_by` INT UNSIGNED NULL,
  `is_successful` TINYINT(1) NOT NULL DEFAULT 0,
  `scanned_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`scan_id`),
  KEY `idx_sl_scanned_at` (`scanned_at`),
  CONSTRAINT `fk_sl_property` FOREIGN KEY (`property_id`) REFERENCES `properties` (`property_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_sl_user` FOREIGN KEY (`scanned_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 10. Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE `audit_logs` (
  `audit_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NULL,
  `username` VARCHAR(100) NULL,
  `action` VARCHAR(80) NOT NULL,
  `entity_type` VARCHAR(80) NULL,
  `entity_id` INT UNSIGNED NULL,
  `details` TEXT NULL,
  `ip_address` VARCHAR(64) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`audit_id`),
  KEY `idx_al_created_at` (`created_at`),
  KEY `idx_al_action` (`action`),
  CONSTRAINT `fk_al_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 11. Inventory Reports
-- ----------------------------------------------------------------------------
CREATE TABLE `inventory_reports` (
  `report_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `report_title` VARCHAR(160) NOT NULL,
  `period_type` ENUM('Monthly', 'Quarterly', 'Annual', 'Custom') NOT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `total_properties` INT UNSIGNED NOT NULL DEFAULT 0,
  `total_available` INT UNSIGNED NOT NULL DEFAULT 0,
  `total_borrowed` INT UNSIGNED NOT NULL DEFAULT 0,
  `total_maintenance` INT UNSIGNED NOT NULL DEFAULT 0,
  `total_missing` INT UNSIGNED NOT NULL DEFAULT 0,
  `total_overdue` INT UNSIGNED NOT NULL DEFAULT 0,
  `export_format` ENUM('Screen', 'PDF', 'Excel') NOT NULL DEFAULT 'Screen',
  `generated_by` INT UNSIGNED NULL,
  `generated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`report_id`),
  CONSTRAINT `fk_ir_user` FOREIGN KEY (`generated_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Views
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW `v_inventory_summary` AS
SELECT
  c.category_id,
  c.category_name,
  COUNT(p.property_id) AS total_count,
  SUM(CASE WHEN p.property_status = 'Available' THEN 1 ELSE 0 END) AS available_count,
  SUM(CASE WHEN p.property_status = 'Borrowed' THEN 1 ELSE 0 END) AS borrowed_count,
  SUM(CASE WHEN p.property_status = 'Under Maintenance' THEN 1 ELSE 0 END) AS maintenance_count,
  SUM(CASE WHEN p.property_status = 'Missing' THEN 1 ELSE 0 END) AS missing_count,
  SUM(CASE WHEN p.property_status = 'Disposed' THEN 1 ELSE 0 END) AS disposed_count,
  COALESCE(SUM(p.acquisition_cost), 0) AS total_value
FROM categories c
LEFT JOIN properties p ON p.category_id = c.category_id
GROUP BY c.category_id, c.category_name
ORDER BY total_count DESC, c.category_name ASC;

CREATE OR REPLACE VIEW `v_active_borrowings` AS
SELECT
  bt.transaction_id,
  bt.transaction_code,
  bt.property_id,
  p.property_code,
  p.property_name,
  c.category_name,
  l.location_name,
  bt.borrower_id,
  b.borrower_name,
  b.id_number,
  b.borrower_type,
  b.department,
  b.contact_number,
  bt.purpose,
  bt.expected_return_date,
  bt.released_at,
  bt.condition_on_release,
  CASE WHEN bt.expected_return_date < CURDATE() THEN 1 ELSE 0 END AS is_overdue,
  CASE WHEN bt.expected_return_date < CURDATE() THEN DATEDIFF(CURDATE(), bt.expected_return_date) ELSE 0 END AS days_overdue
FROM borrow_transactions bt
INNER JOIN properties p ON p.property_id = bt.property_id
INNER JOIN categories c ON c.category_id = p.category_id
INNER JOIN locations l ON l.location_id = p.location_id
INNER JOIN borrowers b ON b.borrower_id = bt.borrower_id
WHERE bt.transaction_status = 'Released'
ORDER BY is_overdue DESC, bt.expected_return_date ASC;

-- ----------------------------------------------------------------------------
-- Seed Data (10 Users, 8 Categories, 15 Locations — Clean Start with 0 Items)
-- Default test accounts:
--   admin / Admin@123 | asstdean / AsstDean@123 | custodian / Custodian@123 | staff1 / Staff@123
-- Note: For optional capstone sample data, import cics_seed_data.sql separately.
-- ----------------------------------------------------------------------------
INSERT INTO `users` (`username`, `password_hash`, `full_name`, `email`, `role`, `is_active`) VALUES
('admin', 'scrypt$16384$8$1$3b3c5cc084fb536abb06523154cffe93$770d06c4a0a5c1c00fdd62047120a274ee32ecea3a8389440b1cf46840ae05f1929ffb7e8e9cd6a2940f7fe497c14b2e1872ed10c07b8135c34520529a8e23e0', 'Dr. Amirah Macapagal (College Dean)', 'dean.cics@msumain.edu.ph', 'admin', 1),
('asstdean', 'scrypt$16384$8$1$507664d3e3537010963890bff3552f48$610a33be3704b774afbde29c94189cf542a373b4b38db8eaf987b23a05e4811a0f98e634d053df407e75d75c740838eb0dab5420179f3619f54544e712abb3bb', 'Prof. Nasrudin Marohombsar (Assistant Dean)', 'asstdean.cics@msumain.edu.ph', 'admin', 1),
('custodian', 'scrypt$16384$8$1$02a72ed722c6ee9eb283d3c0674b2195$31c5ad15e9123c381e3458f00d09b54099decd45d12e725d06b0d9d649f9d786f57a9c0a581cab8b05461adb974ac4e186fbd739be8ccd392c85a264b37267ac', 'Engr. Hakim Pangandaman (Property Custodian)', 'custodian@cics.msumain.edu.ph', 'property_custodian', 1),
('adminstaff1', 'scrypt$16384$8$1$aae3af0958056ee321dae0027900853a$8a5d111ce6073e374fb6a0f0a4dd2c973aef6d93e2658bc7ae9ff69d324c976c5394d0f44462cfe61d2620838e90f2099e67df62d201af41473bf5b485a77dbe', 'Johairah Dimaporo (Authorized Admin Staff)', 'johairah.d@cics.msumain.edu.ph', 'property_custodian', 1),
('laboic_it1', 'scrypt$16384$8$1$4b5257c7b6f5bce270666711d10b0df5$6f2421d1005df68492bdd3dab2b047c0b9d7d054b99b92d3da2f17c8d2a8b5079255944a70c86ddf50018c8049b20697434c6e85431e8f532780b26253f452e5', 'Yusoph Ampuan (IT Lab 1-2 In-Charge)', 'yusoph.a@cics.msumain.edu.ph', 'staff', 1),
('laboic_net', 'scrypt$16384$8$1$5a4ad520516292528828b1ec37e0e70c$2fefe6483a94964cfe330e40b359836df27e3237a28018a4a0df17f6ac7d65cecb7e450a1c9b5bbe098633763268af73f825422f816dd423938f008778fce736', 'Khalid Bansuan (Network Lab In-Charge)', 'khalid.b@cics.msumain.edu.ph', 'staff', 1),
('staff1', 'scrypt$16384$8$1$566e33fbdc49b7541758c292c4353f55$6ec92719d6f2c4aea8bc103d4e9dc37fe6adc342d5ec00ef51de23697ebe364691fd2315a2251507d5a5755f93f3da384d72a4e56300eb127271ffe7681bf32c', 'Sittie Aisah Alonto (Office Staff)', 'staff1@cics.msumain.edu.ph', 'staff', 1),
('faculty_cs1', 'scrypt$16384$8$1$e0b33986b04edfc0e6e557bf34089d25$752e213d3e44a5f658899efbe0317e3301a834f4cc6e42d87fe7c421c5ce01f31b84bded792cfa0c39742be2b7891f645a5d33df3d2a8e984aa422276a036fee', 'Dr. Norhanie Dimaampao (CS Faculty)', 'norhanie.d@cics.msumain.edu.ph', 'staff', 1),
('faculty_it1', 'scrypt$16384$8$1$9302ae773e44754707636f226acc707e$86e78ee872de84e2ce2291f4683762f8c63872290960c6c6e5742c4f42b6d660719ad983305c90c015fdfb94bbbfce4e1cf133d09390d44f24ef774c3100514d', 'Prof. Fahad Lucman (IT Faculty)', 'fahad.l@cics.msumain.edu.ph', 'staff', 1),
('faculty_is1', 'scrypt$16384$8$1$f962c7bd72af266ccf964cf36014eea2$557fabffd3631fb96c026b38439e80ab4e38e8db40838190db00d15ec1cb04f3f76375f33fb13ba793500137ab0d147f1135f75439f7ac328dda24af287d84a7', 'Engr. Rohaima Balindong (IS Faculty)', 'rohaima.b@cics.msumain.edu.ph', 'staff', 1);

INSERT INTO `categories` (`category_name`, `description`) VALUES
('Desktop Computers', 'Laboratory and faculty desktop workstation units'),
('Laptops', 'Portable faculty, research, and loaner laptops'),
('Projectors & AV', 'Classroom projectors, cameras, audio systems, and smart displays'),
('Networking Equipment', 'Managed switches, routers, access points, and cable testers'),
('Chairs & Tables', 'Laboratory chairs, computer tables, office desks, and podiums'),
('Laboratory Equipment', 'Arduino kits, Raspberry Pi sets, robotics, and IoT sensors'),
('Printers & Scanners', 'Laser printers, tank printers, and flatbed document scanners'),
('Peripherals & UPS', 'Monitors, UPS battery backups, external SSDs, and drawing tablets');

INSERT INTO `locations` (`location_name`, `building`, `room_number`, `description`) VALUES
('CICS Dean\'s Office', 'CICS Main Building', 'CICS-101', 'Office of the College Dean'),
('Assistant Dean\'s Office', 'CICS Main Building', 'CICS-102', 'Office of the Assistant Dean'),
('Property Custodian Stockroom', 'CICS Main Building', 'CICS-105', 'Central asset storage and release room'),
('CICS Administrative & Records Office', 'CICS Main Building', 'CICS-103', 'Admin staff and records room'),
('IT Laboratory 1', 'CICS Main Building', 'CICS-201', 'Undergraduate programming lab (30 seats)'),
('IT Laboratory 2', 'CICS Main Building', 'CICS-202', 'Web & database systems lab'),
('CS Research & AI Lab', 'CICS Main Building', 'CICS-204', 'Thesis & AI computing room'),
('Network & Cybersecurity Lab', 'CICS Main Building', 'CICS-206', 'Cisco networking and security practicum lab'),
('IoT & Embedded Systems Lab', 'CICS Main Building', 'CICS-208', 'Hardware prototyping and microcontroller lab'),
('Faculty Room A (CS/IS)', 'CICS Main Building', 'CICS-210', 'Computer Science and IS faculty workspace'),
('Faculty Room B (IT)', 'CICS Main Building', 'CICS-212', 'Information Technology faculty workspace'),
('CICS Smart Lecture Hall', 'CICS Annex', 'ANX-301', 'Multimedia seminar and defense hall'),
('Lecture Room 302', 'CICS Annex', 'ANX-302', 'General CICS lecture room'),
('Lecture Room 303', 'CICS Annex', 'ANX-303', 'General CICS lecture room'),
('CICS Student Innovation & Org Hub', 'CICS Annex', 'ANX-104', 'Student council & capstone collaboration space');
