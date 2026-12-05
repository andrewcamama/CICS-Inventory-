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
-- Seed Data (10 Users, 8 Categories, 15 Locations, 65 Properties, 35 Transactions)
-- Default test accounts:
--   admin / Admin@123 | asstdean / AsstDean@123 | custodian / Custodian@123 | staff1 / Staff@123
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

INSERT INTO `properties` (`property_code`, `property_name`, `description`, `category_id`, `brand`, `model`, `serial_number`, `acquisition_date`, `acquisition_cost`, `location_id`, `assigned_personnel`, `property_condition`, `property_status`, `created_by`) VALUES
('CICS-PRP-0001', 'Lenovo ThinkPad T14 Gen 4 #1', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Lenovo', 'ThinkPad T14 G4', 'SN-CICS-2026-1017', '2025-02-04', 64500.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Borrowed', 2),
('CICS-PRP-0002', 'Lenovo ThinkPad T14 Gen 4 #2', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Lenovo', 'ThinkPad T14 G4', 'SN-CICS-2025-1034', '2025-03-07', 64500.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Borrowed', 3),
('CICS-PRP-0003', 'Lenovo ThinkPad T14 Gen 4 #3', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Lenovo', 'ThinkPad T14 G4', 'SN-CICS-2026-1051', '2025-04-10', 64500.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Borrowed', 4),
('CICS-PRP-0004', 'Lenovo ThinkPad T14 Gen 4 #4', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Lenovo', 'ThinkPad T14 G4', 'SN-CICS-2025-1068', '2025-05-13', 64500.00, 3, 'Engr. Hakim Pangandaman', 'Needs Repair', 'Under Maintenance', 1),
('CICS-PRP-0005', 'Dell Latitude 5440 #1', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Dell', 'Latitude 5440', 'SN-CICS-2026-1085', '2025-06-16', 59800.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Available', 2),
('CICS-PRP-0006', 'Dell Latitude 5440 #2', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Dell', 'Latitude 5440', 'SN-CICS-2025-1102', '2025-07-19', 59800.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Available', 3),
('CICS-PRP-0007', 'Dell Latitude 5440 #3', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Dell', 'Latitude 5440', 'SN-CICS-2026-1119', '2025-08-22', 59800.00, 3, 'Engr. Hakim Pangandaman', 'Fair', 'Available', 4),
('CICS-PRP-0008', 'Apple MacBook Air M3 #1', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Apple', 'MacBook Air 13 M3', 'SN-CICS-2025-1136', '2025-09-25', 74900.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Available', 1),
('CICS-PRP-0009', 'Apple MacBook Air M3 #2', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Apple', 'MacBook Air 13 M3', 'SN-CICS-2026-1153', '2025-10-01', 74900.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Available', 2),
('CICS-PRP-0010', 'Apple MacBook Air M3 #3', 'Borrowable faculty/research laptop with charger and carry sleeve', 2, 'Apple', 'MacBook Air 13 M3', 'SN-CICS-2025-1170', '2025-11-04', 74900.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Available', 3),
('CICS-PRP-0011', 'Epson EB-X51 Multimedia Projector #1', '3800-lumen XGA projector with HDMI & power cable', 3, 'Epson', 'EB-X51', 'SN-CICS-2026-1187', '2025-01-07', 32400.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Borrowed', 4),
('CICS-PRP-0012', 'Epson EB-X51 Multimedia Projector #2', '3800-lumen XGA projector with HDMI & power cable', 3, 'Epson', 'EB-X51', 'SN-CICS-2025-1204', '2025-02-10', 32400.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Borrowed', 1),
('CICS-PRP-0013', 'Epson EB-X51 Multimedia Projector #3', '3800-lumen XGA projector with HDMI & power cable', 3, 'Epson', 'EB-X51', 'SN-CICS-2026-1221', '2025-03-13', 32400.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Borrowed', 2),
('CICS-PRP-0014', 'Epson EB-X51 Multimedia Projector #4', '3800-lumen XGA projector with HDMI & power cable', 3, 'Epson', 'EB-X51', 'SN-CICS-2025-1238', '2025-04-16', 32400.00, 3, 'Engr. Hakim Pangandaman', 'Needs Repair', 'Under Maintenance', 3),
('CICS-PRP-0015', 'Epson EB-X51 Multimedia Projector #5', '3800-lumen XGA projector with HDMI & power cable', 3, 'Epson', 'EB-X51', 'SN-CICS-2026-1255', '2025-05-19', 32400.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Missing', 4),
('CICS-PRP-0016', 'Canon EOS R50 Camera Kit #1', 'Mirrorless documentation camera with 18-45mm lens', 3, 'Canon', 'EOS R50', 'SN-CICS-2025-1272', '2025-06-22', 49500.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Available', 1),
('CICS-PRP-0017', 'Canon EOS R50 Camera Kit #2', 'Mirrorless documentation camera with 18-45mm lens', 3, 'Canon', 'EOS R50', 'SN-CICS-2026-1289', '2025-07-25', 49500.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Available', 2),
('CICS-PRP-0018', 'Canon EOS R50 Camera Kit #3', 'Mirrorless documentation camera with 18-45mm lens', 3, 'Canon', 'EOS R50', 'SN-CICS-2025-1306', '2025-08-01', 49500.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Available', 3),
('CICS-PRP-0019', 'JBL EON Compact PA Speaker #1', 'Portable wireless PA speaker with handheld mic', 3, 'JBL', 'EON One Compact', 'SN-CICS-2026-1323', '2025-09-04', 28900.00, 12, 'Sittie Aisah Alonto', 'Good', 'Available', 4),
('CICS-PRP-0020', 'JBL EON Compact PA Speaker #2', 'Portable wireless PA speaker with handheld mic', 3, 'JBL', 'EON One Compact', 'SN-CICS-2025-1340', '2025-10-07', 28900.00, 12, 'Sittie Aisah Alonto', 'Good', 'Available', 1),
('CICS-PRP-0021', 'Dell OptiPlex 7010 Workstation #1', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'Dell', 'OptiPlex 7010', 'SN-CICS-2026-1357', '2025-11-10', 58500.00, 5, 'Yusoph Ampuan', 'Fair', 'Available', 2),
('CICS-PRP-0022', 'Dell OptiPlex 7010 Workstation #2', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'Dell', 'OptiPlex 7010', 'SN-CICS-2025-1374', '2025-01-13', 58500.00, 5, 'Yusoph Ampuan', 'Good', 'Available', 3),
('CICS-PRP-0023', 'Dell OptiPlex 7010 Workstation #3', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'Dell', 'OptiPlex 7010', 'SN-CICS-2026-1391', '2025-02-16', 58500.00, 5, 'Yusoph Ampuan', 'Good', 'Available', 4),
('CICS-PRP-0024', 'Dell OptiPlex 7010 Workstation #4', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'Dell', 'OptiPlex 7010', 'SN-CICS-2025-1408', '2025-03-19', 58500.00, 5, 'Yusoph Ampuan', 'Needs Repair', 'Under Maintenance', 1),
('CICS-PRP-0025', 'Dell OptiPlex 7010 Workstation #5', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'Dell', 'OptiPlex 7010', 'SN-CICS-2026-1425', '2025-04-22', 58500.00, 5, 'Yusoph Ampuan', 'Good', 'Available', 2),
('CICS-PRP-0026', 'Dell OptiPlex 7010 Workstation #6', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'Dell', 'OptiPlex 7010', 'SN-CICS-2025-1442', '2025-05-25', 58500.00, 5, 'Yusoph Ampuan', 'Good', 'Available', 3),
('CICS-PRP-0027', 'Dell OptiPlex 7010 Workstation #7', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'Dell', 'OptiPlex 7010', 'SN-CICS-2026-1459', '2025-06-01', 58500.00, 5, 'Yusoph Ampuan', 'Good', 'Available', 4),
('CICS-PRP-0028', 'Dell OptiPlex 7010 Workstation #8', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'Dell', 'OptiPlex 7010', 'SN-CICS-2025-1476', '2025-07-04', 58500.00, 5, 'Yusoph Ampuan', 'Fair', 'Available', 1),
('CICS-PRP-0029', 'HP ProDesk 400 G9 Desktop #1', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'HP', 'ProDesk 400 G9', 'SN-CICS-2026-1493', '2025-08-07', 52000.00, 6, 'Yusoph Ampuan', 'Condemned', 'Disposed', 2),
('CICS-PRP-0030', 'HP ProDesk 400 G9 Desktop #2', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'HP', 'ProDesk 400 G9', 'SN-CICS-2025-1510', '2025-09-10', 52000.00, 6, 'Yusoph Ampuan', 'Good', 'Available', 3),
('CICS-PRP-0031', 'HP ProDesk 400 G9 Desktop #3', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'HP', 'ProDesk 400 G9', 'SN-CICS-2026-1527', '2025-10-13', 52000.00, 6, 'Yusoph Ampuan', 'Good', 'Available', 4),
('CICS-PRP-0032', 'HP ProDesk 400 G9 Desktop #4', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'HP', 'ProDesk 400 G9', 'SN-CICS-2025-1544', '2025-11-16', 52000.00, 6, 'Yusoph Ampuan', 'Good', 'Available', 1),
('CICS-PRP-0033', 'ASUS ExpertCenter D7 AI Unit #1', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'ASUS', 'ExpertCenter D7', 'SN-CICS-2026-1561', '2025-01-19', 69500.00, 7, 'Dr. Norhanie Dimaampao', 'Good', 'Available', 2),
('CICS-PRP-0034', 'ASUS ExpertCenter D7 AI Unit #2', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'ASUS', 'ExpertCenter D7', 'SN-CICS-2025-1578', '2025-02-22', 69500.00, 7, 'Dr. Norhanie Dimaampao', 'Good', 'Available', 3),
('CICS-PRP-0035', 'ASUS ExpertCenter D7 AI Unit #3', 'Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)', 1, 'ASUS', 'ExpertCenter D7', 'SN-CICS-2026-1595', '2025-03-25', 69500.00, 7, 'Dr. Norhanie Dimaampao', 'Fair', 'Available', 4),
('CICS-PRP-0036', 'Cisco Catalyst 2960-X 24P Switch #1', 'Managed rackmount network switch/router for lab practicum', 4, 'Cisco', 'WS-C2960X-24TS-L', 'SN-CICS-2025-1612', '2025-04-01', 45000.00, 8, 'Khalid Bansuan', 'Needs Repair', 'Under Maintenance', 1),
('CICS-PRP-0037', 'Cisco Catalyst 2960-X 24P Switch #2', 'Managed rackmount network switch/router for lab practicum', 4, 'Cisco', 'WS-C2960X-24TS-L', 'SN-CICS-2026-1629', '2025-05-04', 45000.00, 8, 'Khalid Bansuan', 'Good', 'Available', 2),
('CICS-PRP-0038', 'Cisco Catalyst 2960-X 24P Switch #3', 'Managed rackmount network switch/router for lab practicum', 4, 'Cisco', 'WS-C2960X-24TS-L', 'SN-CICS-2025-1646', '2025-06-07', 45000.00, 8, 'Khalid Bansuan', 'Good', 'Available', 3),
('CICS-PRP-0039', 'MikroTik RB4011 Router #1', 'Managed rackmount network switch/router for lab practicum', 4, 'MikroTik', 'RB4011iGS+', 'SN-CICS-2026-1663', '2025-07-10', 15800.00, 8, 'Khalid Bansuan', 'Good', 'Available', 4),
('CICS-PRP-0040', 'MikroTik RB4011 Router #2', 'Managed rackmount network switch/router for lab practicum', 4, 'MikroTik', 'RB4011iGS+', 'SN-CICS-2025-1680', '2025-08-13', 15800.00, 8, 'Khalid Bansuan', 'Good', 'Available', 1),
('CICS-PRP-0041', 'MikroTik RB4011 Router #3', 'Managed rackmount network switch/router for lab practicum', 4, 'MikroTik', 'RB4011iGS+', 'SN-CICS-2026-1697', '2025-09-16', 15800.00, 8, 'Khalid Bansuan', 'Good', 'Available', 2),
('CICS-PRP-0042', 'Fluke MicroScanner2 Cable Tester #1', 'Borrowable PoE & Ethernet diagnostic tester', 4, 'Fluke Networks', 'MS2-100', 'SN-CICS-2025-1714', '2025-10-19', 29800.00, 3, 'Engr. Hakim Pangandaman', 'Fair', 'Borrowed', 3),
('CICS-PRP-0043', 'Fluke MicroScanner2 Cable Tester #2', 'Borrowable PoE & Ethernet diagnostic tester', 4, 'Fluke Networks', 'MS2-100', 'SN-CICS-2026-1731', '2025-11-22', 29800.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Missing', 4),
('CICS-PRP-0044', 'Raspberry Pi 5 8GB IoT Kit #1', 'Microcontroller & sensor prototyping kit in hard carry case', 6, 'Raspberry Pi', 'Pi 5 Model B', 'SN-CICS-2025-1748', '2025-01-25', 7800.00, 9, 'Prof. Fahad Lucman', 'Good', 'Borrowed', 1),
('CICS-PRP-0045', 'Raspberry Pi 5 8GB IoT Kit #2', 'Microcontroller & sensor prototyping kit in hard carry case', 6, 'Raspberry Pi', 'Pi 5 Model B', 'SN-CICS-2026-1765', '2025-02-01', 7800.00, 9, 'Prof. Fahad Lucman', 'Good', 'Available', 2),
('CICS-PRP-0046', 'Raspberry Pi 5 8GB IoT Kit #3', 'Microcontroller & sensor prototyping kit in hard carry case', 6, 'Raspberry Pi', 'Pi 5 Model B', 'SN-CICS-2025-1782', '2025-03-04', 7800.00, 9, 'Prof. Fahad Lucman', 'Good', 'Available', 3),
('CICS-PRP-0047', 'Raspberry Pi 5 8GB IoT Kit #4', 'Microcontroller & sensor prototyping kit in hard carry case', 6, 'Raspberry Pi', 'Pi 5 Model B', 'SN-CICS-2026-1799', '2025-04-07', 7800.00, 9, 'Prof. Fahad Lucman', 'Good', 'Available', 4),
('CICS-PRP-0048', 'Arduino Mega Sensor Lab Kit #1', 'Microcontroller & sensor prototyping kit in hard carry case', 6, 'Arduino', 'Mega 2560 Rev3', 'SN-CICS-2025-1816', '2025-05-10', 4950.00, 9, 'Prof. Fahad Lucman', 'Needs Repair', 'Under Maintenance', 1),
('CICS-PRP-0049', 'Arduino Mega Sensor Lab Kit #2', 'Microcontroller & sensor prototyping kit in hard carry case', 6, 'Arduino', 'Mega 2560 Rev3', 'SN-CICS-2026-1833', '2025-06-13', 4950.00, 9, 'Prof. Fahad Lucman', 'Fair', 'Available', 2),
('CICS-PRP-0050', 'Arduino Mega Sensor Lab Kit #3', 'Microcontroller & sensor prototyping kit in hard carry case', 6, 'Arduino', 'Mega 2560 Rev3', 'SN-CICS-2025-1850', '2025-07-16', 4950.00, 9, 'Prof. Fahad Lucman', 'Good', 'Available', 3),
('CICS-PRP-0051', 'Arduino Mega Sensor Lab Kit #4', 'Microcontroller & sensor prototyping kit in hard carry case', 6, 'Arduino', 'Mega 2560 Rev3', 'SN-CICS-2026-1867', '2025-08-19', 4950.00, 9, 'Prof. Fahad Lucman', 'Good', 'Available', 4),
('CICS-PRP-0052', 'Ergonomic Mesh Lab Chair Set #1', 'Fixed classroom/laboratory furniture fixture', 5, 'Mandaue Foam', 'MF-ErgoMesh-24', 'SN-CICS-2025-1884', '2025-09-22', 6500.00, 5, 'Yusoph Ampuan', 'Good', 'Available', 1),
('CICS-PRP-0053', 'Ergonomic Mesh Lab Chair Set #2', 'Fixed classroom/laboratory furniture fixture', 5, 'Mandaue Foam', 'MF-ErgoMesh-24', 'SN-CICS-2026-1901', '2025-10-25', 6500.00, 10, 'Johairah Dimaporo', 'Good', 'Available', 2),
('CICS-PRP-0054', 'Ergonomic Mesh Lab Chair Set #3', 'Fixed classroom/laboratory furniture fixture', 5, 'Mandaue Foam', 'MF-ErgoMesh-24', 'SN-CICS-2025-1918', '2025-11-01', 6500.00, 5, 'Yusoph Ampuan', 'Good', 'Available', 3),
('CICS-PRP-0055', 'Dual-Seat Steel Computer Table #1', 'Fixed classroom/laboratory furniture fixture', 5, 'Mandaue Foam', 'MF-LabDesk-120', 'SN-CICS-2026-1935', '2025-01-04', 9200.00, 10, 'Johairah Dimaporo', 'Condemned', 'Disposed', 4),
('CICS-PRP-0056', 'Dual-Seat Steel Computer Table #2', 'Fixed classroom/laboratory furniture fixture', 5, 'Mandaue Foam', 'MF-LabDesk-120', 'SN-CICS-2025-1952', '2025-02-07', 9200.00, 5, 'Yusoph Ampuan', 'Fair', 'Available', 1),
('CICS-PRP-0057', 'Dual-Seat Steel Computer Table #3', 'Fixed classroom/laboratory furniture fixture', 5, 'Mandaue Foam', 'MF-LabDesk-120', 'SN-CICS-2026-1969', '2025-03-10', 9200.00, 10, 'Johairah Dimaporo', 'Good', 'Available', 2),
('CICS-PRP-0058', 'Epson EcoTank L5290 All-in-One #1', 'Office document printer/scanner connected to CICS LAN', 7, 'Epson', 'EcoTank L5290', 'SN-CICS-2025-1986', '2025-04-13', 17400.00, 1, 'Sittie Aisah Alonto', 'Needs Repair', 'Under Maintenance', 3),
('CICS-PRP-0059', 'Epson EcoTank L5290 All-in-One #2', 'Office document printer/scanner connected to CICS LAN', 7, 'Epson', 'EcoTank L5290', 'SN-CICS-2026-2003', '2025-05-16', 17400.00, 4, 'Sittie Aisah Alonto', 'Good', 'Available', 4),
('CICS-PRP-0060', 'HP LaserJet Pro M404dn #1', 'Office document printer/scanner connected to CICS LAN', 7, 'HP', 'LaserJet M404dn', 'SN-CICS-2025-2020', '2025-06-19', 21900.00, 10, 'Johairah Dimaporo', 'Good', 'Available', 1),
('CICS-PRP-0061', 'HP LaserJet Pro M404dn #2', 'Office document printer/scanner connected to CICS LAN', 7, 'HP', 'LaserJet M404dn', 'SN-CICS-2026-2037', '2025-07-22', 21900.00, 11, 'Johairah Dimaporo', 'Good', 'Available', 2),
('CICS-PRP-0062', 'APC Back-UPS 1100VA #1', 'Uninterruptible power supply for server/workstation rack', 8, 'APC', 'BX1100LI-MS', 'SN-CICS-2025-2054', '2025-08-25', 6800.00, 7, 'Dr. Norhanie Dimaampao', 'Good', 'Available', 3),
('CICS-PRP-0063', 'APC Back-UPS 1100VA #2', 'Uninterruptible power supply for server/workstation rack', 8, 'APC', 'BX1100LI-MS', 'SN-CICS-2026-2071', '2025-09-01', 6800.00, 7, 'Dr. Norhanie Dimaampao', 'Fair', 'Available', 4),
('CICS-PRP-0064', 'Wacom Intuos Pro Graphics Tablet #1', 'Borrowable digital pen tablet for multimedia classes', 8, 'Wacom', 'PTH-660', 'SN-CICS-2025-2088', '2025-10-04', 22500.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Borrowed', 1),
('CICS-PRP-0065', 'Wacom Intuos Pro Graphics Tablet #2', 'Borrowable digital pen tablet for multimedia classes', 8, 'Wacom', 'PTH-660', 'SN-CICS-2026-2105', '2025-11-07', 22500.00, 3, 'Engr. Hakim Pangandaman', 'Good', 'Missing', 2);

INSERT INTO `qr_codes` (`property_id`, `qr_value`, `barcode_value`, `generated_by`) VALUES
(1, 'CICS-2026-0001', 'BC-2026-0001', 2),
(2, 'CICS-2026-0002', 'BC-2026-0002', 3),
(3, 'CICS-2026-0003', 'BC-2026-0003', 4),
(4, 'CICS-2026-0004', 'BC-2026-0004', 1),
(5, 'CICS-2026-0005', 'BC-2026-0005', 2),
(6, 'CICS-2026-0006', 'BC-2026-0006', 3),
(7, 'CICS-2026-0007', 'BC-2026-0007', 4),
(8, 'CICS-2026-0008', 'BC-2026-0008', 1),
(9, 'CICS-2026-0009', 'BC-2026-0009', 2),
(10, 'CICS-2026-0010', 'BC-2026-0010', 3),
(11, 'CICS-2026-0011', 'BC-2026-0011', 4),
(12, 'CICS-2026-0012', 'BC-2026-0012', 1),
(13, 'CICS-2026-0013', 'BC-2026-0013', 2),
(14, 'CICS-2026-0014', 'BC-2026-0014', 3),
(15, 'CICS-2026-0015', 'BC-2026-0015', 4),
(16, 'CICS-2026-0016', 'BC-2026-0016', 1),
(17, 'CICS-2026-0017', 'BC-2026-0017', 2),
(18, 'CICS-2026-0018', 'BC-2026-0018', 3),
(19, 'CICS-2026-0019', 'BC-2026-0019', 4),
(20, 'CICS-2026-0020', 'BC-2026-0020', 1),
(21, 'CICS-2026-0021', 'BC-2026-0021', 2),
(22, 'CICS-2026-0022', 'BC-2026-0022', 3),
(23, 'CICS-2026-0023', 'BC-2026-0023', 4),
(24, 'CICS-2026-0024', 'BC-2026-0024', 1),
(25, 'CICS-2026-0025', 'BC-2026-0025', 2),
(26, 'CICS-2026-0026', 'BC-2026-0026', 3),
(27, 'CICS-2026-0027', 'BC-2026-0027', 4),
(28, 'CICS-2026-0028', 'BC-2026-0028', 1),
(29, 'CICS-2026-0029', 'BC-2026-0029', 2),
(30, 'CICS-2026-0030', 'BC-2026-0030', 3),
(31, 'CICS-2026-0031', 'BC-2026-0031', 4),
(32, 'CICS-2026-0032', 'BC-2026-0032', 1),
(33, 'CICS-2026-0033', 'BC-2026-0033', 2),
(34, 'CICS-2026-0034', 'BC-2026-0034', 3),
(35, 'CICS-2026-0035', 'BC-2026-0035', 4),
(36, 'CICS-2026-0036', 'BC-2026-0036', 1),
(37, 'CICS-2026-0037', 'BC-2026-0037', 2),
(38, 'CICS-2026-0038', 'BC-2026-0038', 3),
(39, 'CICS-2026-0039', 'BC-2026-0039', 4),
(40, 'CICS-2026-0040', 'BC-2026-0040', 1),
(41, 'CICS-2026-0041', 'BC-2026-0041', 2),
(42, 'CICS-2026-0042', 'BC-2026-0042', 3),
(43, 'CICS-2026-0043', 'BC-2026-0043', 4),
(44, 'CICS-2026-0044', 'BC-2026-0044', 1),
(45, 'CICS-2026-0045', 'BC-2026-0045', 2),
(46, 'CICS-2026-0046', 'BC-2026-0046', 3),
(47, 'CICS-2026-0047', 'BC-2026-0047', 4),
(48, 'CICS-2026-0048', 'BC-2026-0048', 1),
(49, 'CICS-2026-0049', 'BC-2026-0049', 2),
(50, 'CICS-2026-0050', 'BC-2026-0050', 3),
(51, 'CICS-2026-0051', 'BC-2026-0051', 4),
(52, 'CICS-2026-0052', 'BC-2026-0052', 1),
(53, 'CICS-2026-0053', 'BC-2026-0053', 2),
(54, 'CICS-2026-0054', 'BC-2026-0054', 3),
(55, 'CICS-2026-0055', 'BC-2026-0055', 4),
(56, 'CICS-2026-0056', 'BC-2026-0056', 1),
(57, 'CICS-2026-0057', 'BC-2026-0057', 2),
(58, 'CICS-2026-0058', 'BC-2026-0058', 3),
(59, 'CICS-2026-0059', 'BC-2026-0059', 4),
(60, 'CICS-2026-0060', 'BC-2026-0060', 1),
(61, 'CICS-2026-0061', 'BC-2026-0061', 2),
(62, 'CICS-2026-0062', 'BC-2026-0062', 3),
(63, 'CICS-2026-0063', 'BC-2026-0063', 4),
(64, 'CICS-2026-0064', 'BC-2026-0064', 1),
(65, 'CICS-2026-0065', 'BC-2026-0065', 2);

INSERT INTO `borrowers` (`borrower_name`, `id_number`, `borrower_type`, `department`, `contact_number`, `email`) VALUES
('Prof. Aminah Sarip', 'FAC-2019-042', 'Faculty', 'Computer Science', '0917-555-0142', 'aminah.sarip@msumain.edu.ph'),
('Engr. Jalaludin Macaumbos', 'FAC-2021-108', 'Faculty', 'Information Technology', '0918-555-0198', 'jalaludin.m@msumain.edu.ph'),
('Dr. Norhanie Dimaampao', 'FAC-2016-019', 'Faculty', 'Computer Science', '0917-555-0119', 'norhanie.d@msumain.edu.ph'),
('Prof. Fahad Lucman', 'FAC-2020-073', 'Faculty', 'Information Systems', '0919-555-0173', 'fahad.lucman@msumain.edu.ph'),
('Engr. Rohaima Balindong', 'FAC-2022-054', 'Faculty', 'Information Systems', '0920-555-0154', 'rohaima.b@msumain.edu.ph'),
('Prof. Khalid Bansuan', 'FAC-2018-031', 'Faculty', 'Information Technology', '0917-555-0131', 'khalid.bansuan@msumain.edu.ph'),
('Yusoph Ampuan', 'STF-2021-011', 'Staff', 'CICS Laboratory Operations', '0927-555-0111', 'yusoph.a@cics.msumain.edu.ph'),
('Sittie Aisah Alonto', 'STF-2022-018', 'Staff', 'CICS Administrative Office', '0928-555-0118', 'aisah.alonto@cics.msumain.edu.ph'),
('Johairah Dimaporo', 'STF-2020-007', 'Staff', 'CICS Property & Records', '0916-555-0107', 'johairah.d@cics.msumain.edu.ph'),
('Farhanah Dimaporo', '2023-14582', 'Student', 'CICS Student Council (Pres.)', '0927-555-0174', 'farhanah.d@s.msumain.edu.ph'),
('Al-Rashid Usman', '2023-18904', 'Student', 'JPCS MSU-Main Chapter', '0935-555-0189', 'alrashid.u@s.msumain.edu.ph'),
('Sittie Hajar Hadji Ali', '2024-09211', 'Student', 'SITS Organization Officer', '0945-555-0192', 'hajar.ha@s.msumain.edu.ph'),
('Mohammad Amer Macaraya', '2023-11205', 'Student', 'AI Research Circle (Student)', '0956-555-0120', 'amer.m@s.msumain.edu.ph'),
('Prof. Marites Villanueva', 'FAC-2017-088', 'Faculty', 'Computer Science', '0917-555-0188', 'marites.v@msumain.edu.ph'),
('Engr. Carlo Mendoza', 'GST-2026-004', 'Guest', 'DOST-CARAGA Visiting Panel', '0918-555-0166', 'carlo.mendoza@dost.gov.ph');

INSERT INTO `borrow_transactions` (`transaction_code`, `property_id`, `borrower_id`, `purpose`, `expected_return_date`, `transaction_status`, `rejection_reason`, `requested_by`, `requested_at`, `reviewed_by`, `reviewed_at`, `released_by`, `released_at`, `condition_on_release`, `received_by`, `returned_at`, `condition_on_return`, `is_complete_on_return`, `return_remarks`) VALUES
('BRW-2026-0001', 1, 1, 'CS 142 Thesis Defense Panel Presentation', DATE_SUB(CURDATE(), INTERVAL 7 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 15 DAY), 1, DATE_SUB(NOW(), INTERVAL 15 DAY), 3, DATE_SUB(NOW(), INTERVAL 15 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0002', 2, 2, 'IT 135 Mobile App Sprint Review', DATE_SUB(CURDATE(), INTERVAL 5 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 12 DAY), 2, DATE_SUB(NOW(), INTERVAL 12 DAY), 3, DATE_SUB(NOW(), INTERVAL 12 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0003', 11, 10, 'CICS General Assembly Auditorium Projection', DATE_SUB(CURDATE(), INTERVAL 3 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 10 DAY), 1, DATE_SUB(NOW(), INTERVAL 10 DAY), 3, DATE_SUB(NOW(), INTERVAL 10 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0004', 3, 4, 'IS 120 Systems Analysis Workshop', DATE_ADD(CURDATE(), INTERVAL 1 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 4 DAY), 1, DATE_SUB(NOW(), INTERVAL 4 DAY), 3, DATE_SUB(NOW(), INTERVAL 4 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0005', 12, 5, 'Room 302 Multimedia Lecture Delivery', DATE_ADD(CURDATE(), INTERVAL 2 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 3 DAY), 2, DATE_SUB(NOW(), INTERVAL 3 DAY), 3, DATE_SUB(NOW(), INTERVAL 3 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0006', 42, 6, 'Annex Building Fiber Patch Verification', DATE_ADD(CURDATE(), INTERVAL 3 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 2 DAY), 1, DATE_SUB(NOW(), INTERVAL 2 DAY), 3, DATE_SUB(NOW(), INTERVAL 2 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0007', 13, 11, 'JPCS Hackathon Main Hall Projection', DATE_ADD(CURDATE(), INTERVAL 7 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 1 DAY), 2, DATE_SUB(NOW(), INTERVAL 1 DAY), 3, DATE_SUB(NOW(), INTERVAL 1 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0008', 44, 13, 'IoT Smart Greenhouse Capstone Prototype', DATE_ADD(CURDATE(), INTERVAL 11 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 1 DAY), 1, DATE_SUB(NOW(), INTERVAL 1 DAY), 3, DATE_SUB(NOW(), INTERVAL 1 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0009', 64, 14, 'UI/UX Digital Wireframing Lecture Demo', DATE_ADD(CURDATE(), INTERVAL 14 DAY), 'Released', NULL, 3, DATE_SUB(NOW(), INTERVAL 1 DAY), 2, DATE_SUB(NOW(), INTERVAL 1 DAY), 3, DATE_SUB(NOW(), INTERVAL 1 DAY), 'Good', NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0010', 5, 3, 'ICTech Research Colloquium Presentation', DATE_ADD(CURDATE(), INTERVAL 6 DAY), 'Pending', NULL, 3, DATE_SUB(NOW(), INTERVAL 1 DAY), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0011', 6, 12, 'SITS Officer Leadership Seminar Slides', DATE_ADD(CURDATE(), INTERVAL 5 DAY), 'Pending', NULL, 3, DATE_SUB(NOW(), INTERVAL 1 DAY), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0012', 16, 8, 'CICS Recognition Day Photo Documentation', DATE_ADD(CURDATE(), INTERVAL 7 DAY), 'Pending', NULL, 3, NOW(), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0013', 19, 10, 'Student Council Townhall Audio Setup', DATE_ADD(CURDATE(), INTERVAL 4 DAY), 'Pending', NULL, 3, NOW(), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0014', 45, 4, 'Embedded Systems Midterm Practicum', DATE_ADD(CURDATE(), INTERVAL 9 DAY), 'Pending', NULL, 3, NOW(), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0015', 4, 11, 'Off-campus Student Bootcamp Coding Session', '2026-11-15', 'Rejected', 'Equipment Unavailable: Unit is currently Under Maintenance for battery replacement.', 3, '2026-11-10 09:00:00', 1, '2026-11-10 11:00:00', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0016', 14, 12, 'Student Org Film Screening Night', '2026-11-16', 'Rejected', 'Equipment Unavailable: Projector lamp fault reported; queued for repair.', 3, '2026-11-14 14:00:00', 2, '2026-11-14 15:20:00', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0017', 15, 2, 'Faculty Extension Outreach Seminar', '2026-12-03', 'Rejected', 'Equipment Unavailable: Property is currently flagged Missing pending audit.', 3, '2026-11-28 09:30:00', 1, '2026-11-28 10:15:00', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0018', 8, 15, 'External Training Off-Campus Request', '2026-10-25', 'Rejected', 'MacBook Air units are restricted to on-campus CICS academic events.', 3, '2026-10-18 10:00:00', 1, '2026-10-18 13:30:00', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0019', 17, 13, 'Weekend Dormitory Org Documentation', '2026-11-08', 'Rejected', 'Insufficient faculty endorsement for weekend DSLR release.', 3, '2026-11-05 15:00:00', 2, '2026-11-05 16:10:00', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('BRW-2026-0020', 5, 1, 'CS 101 Orientation Lecture', '2025-08-22', 'Returned', NULL, 3, '2025-08-18 08:00:00', 1, '2025-08-18 08:30:00', 3, '2025-08-18 08:45:00', 'Good', 3, '2025-08-21 16:30:00', 'Good', 1, 'Complete with charger and bag.'),
('BRW-2026-0021', 11, 4, 'IS Departmental Meeting', '2025-09-05', 'Returned', NULL, 3, '2025-09-04 09:00:00', 2, '2025-09-04 09:20:00', 3, '2025-09-04 09:30:00', 'Good', 3, '2025-09-05 15:00:00', 'Good', 1, 'Returned on time.'),
('BRW-2026-0022', 16, 8, 'CICS Intramurals Opening Coverage', '2025-10-12', 'Returned', NULL, 3, '2025-10-10 07:30:00', 1, '2025-10-10 08:00:00', 3, '2025-10-10 08:15:00', 'Good', 3, '2025-10-12 17:00:00', 'Good', 1, 'SD card cleared, lens clean.'),
('BRW-2026-0023', 19, 10, 'Freshmen Acquaintance Program', '2025-10-21', 'Returned', NULL, 3, '2025-10-20 12:00:00', 1, '2025-10-20 12:30:00', 3, '2025-10-20 13:00:00', 'Good', 3, '2025-10-21 18:10:00', 'Good', 1, 'Microphones tested OK.'),
('BRW-2026-0024', 7, 5, 'CHED RQAT Accreditation Briefing', '2025-11-15', 'Returned', NULL, 3, '2025-11-12 08:15:00', 2, '2025-11-12 08:40:00', 3, '2025-11-12 08:50:00', 'Good', 3, '2025-11-15 14:20:00', 'Good', 1, 'No issues.'),
('BRW-2026-0025', 42, 6, 'Annex Lab Fiber Uplinks Audit', '2026-01-23', 'Returned', NULL, 3, '2026-01-19 09:00:00', 1, '2026-01-19 09:20:00', 3, '2026-01-19 09:30:00', 'Good', 3, '2026-01-23 16:00:00', 'Good', 1, 'All probes accounted for.'),
('BRW-2026-0026', 8, 3, 'AI Conference Keynote Demo', '2026-02-14', 'Returned', NULL, 3, '2026-02-11 08:00:00', 1, '2026-02-11 08:30:00', 3, '2026-02-11 08:45:00', 'Good', 3, '2026-02-14 16:40:00', 'Good', 1, 'Returned in mint condition.'),
('BRW-2026-0027', 12, 14, 'CS 165 Parallel Computing Seminar', '2026-03-11', 'Returned', NULL, 3, '2026-03-09 10:00:00', 2, '2026-03-09 10:30:00', 3, '2026-03-09 10:40:00', 'Good', 3, '2026-03-11 15:50:00', 'Good', 1, 'Remote and HDMI cable intact.'),
('BRW-2026-0028', 46, 4, 'IoT Robotics Demo Day', '2026-04-26', 'Returned', NULL, 3, '2026-04-22 08:30:00', 1, '2026-04-22 09:00:00', 3, '2026-04-22 09:10:00', 'Good', 3, '2026-04-25 16:20:00', 'Good', 1, 'Breadboards and jumpers complete.'),
('BRW-2026-0029', 65, 9, 'College Publication Layout Workshop', '2026-06-19', 'Returned', NULL, 3, '2026-06-15 09:00:00', 2, '2026-06-15 09:30:00', 3, '2026-06-15 09:40:00', 'Good', 3, '2026-06-19 14:45:00', 'Good', 1, 'Stylus & spare nibs complete.'),
('BRW-2026-0030', 9, 15, 'DOST Capstone Panel Evaluation', '2026-08-26', 'Returned', NULL, 3, '2026-08-24 08:00:00', 1, '2026-08-24 08:25:00', 3, '2026-08-24 08:35:00', 'Good', 3, '2026-08-26 17:15:00', 'Good', 1, 'Verified by custodian.'),
('BRW-2026-0031', 18, 7, 'Lab Inventory Video Walkthrough', '2026-09-16', 'Returned', NULL, 3, '2026-09-14 09:15:00', 1, '2026-09-14 09:45:00', 3, '2026-09-14 10:00:00', 'Good', 3, '2026-09-16 15:30:00', 'Good', 1, 'Tripod and battery intact.'),
('BRW-2026-0032', 4, 2, 'Field Extension Training Workshop', '2026-05-15', 'Returned', NULL, 3, '2026-05-11 08:00:00', 1, '2026-05-11 08:30:00', 3, '2026-05-11 08:40:00', 'Good', 3, '2026-05-16 10:00:00', 'Damaged', 0, 'Swollen battery and missing USB-C charger; moved to Under Maintenance.'),
('BRW-2026-0033', 14, 11, 'Student General Assembly Annex Hall', '2026-07-09', 'Returned', NULL, 3, '2026-07-07 13:00:00', 2, '2026-07-07 13:25:00', 3, '2026-07-07 13:35:00', 'Good', 3, '2026-07-09 17:40:00', 'Needs Repair', 1, 'Overheating projector lamp warning after 3 hrs use; moved to Under Maintenance.'),
('BRW-2026-0034', 48, 13, 'Arduino Sensor Telemetry Field Test', '2026-09-06', 'Returned', NULL, 3, '2026-09-02 09:00:00', 1, '2026-09-02 09:20:00', 3, '2026-09-02 09:30:00', 'Good', 3, '2026-09-06 16:00:00', 'Damaged', 0, 'Ultrasonic module burned out and relay missing.'),
('BRW-2026-0035', 10, 5, 'Faculty Accreditation Pre-Visit', '2026-03-21', 'Returned', NULL, 3, '2026-03-18 08:30:00', 2, '2026-03-18 09:00:00', 3, '2026-03-18 09:15:00', 'Good', 3, '2026-03-21 16:10:00', 'Fair', 1, 'Minor chassis scuff on lid; screen and keyboard fully functional.');

INSERT INTO `property_updates` (`property_id`, `field_name`, `old_value`, `new_value`, `remarks`, `updated_by`, `updated_at`) VALUES
(21, 'location_id', '3', '5', 'Transferred Dell OptiPlex #1 from Custodian Stockroom to IT Lab 1', 3, '2025-07-02 09:10:00'),
(21, 'assigned_personnel', 'Engr. Hakim Pangandaman', 'Yusoph Ampuan', 'Handed over custody to IT Lab 1 OIC', 3, '2025-07-02 09:11:00'),
(22, 'location_id', '3', '5', 'Deployed Dell OptiPlex #2 to IT Lab 1 Workstation Row B', 3, '2025-07-03 10:15:00'),
(29, 'location_id', '6', '3', 'Pulled out HP ProDesk #1 to Stockroom prior to condemnation', 3, '2026-01-12 11:00:00'),
(33, 'location_id', '5', '7', 'Relocated ASUS ExpertCenter #1 to CS Research & AI Lab', 1, '2026-02-05 14:20:00'),
(33, 'assigned_personnel', 'Yusoph Ampuan', 'Dr. Norhanie Dimaampao', 'Assigned to AI Lab thesis supervision team', 1, '2026-02-05 14:22:00'),
(37, 'location_id', '3', '8', 'Installed MikroTik RB4011 #1 into Network Lab Rack A', 6, '2025-08-14 13:05:00'),
(38, 'location_id', '3', '8', 'Installed MikroTik RB4011 #2 into Network Lab Rack B', 6, '2025-08-14 13:20:00'),
(52, 'location_id', '3', '5', 'Moved Ergonomic Mesh Chair Set #1 to IT Lab 1', 4, '2025-09-01 08:40:00'),
(53, 'location_id', '5', '10', 'Relocated Ergonomic Mesh Chair Set #2 to Faculty Room A', 4, '2026-03-10 15:00:00'),
(53, 'assigned_personnel', 'Yusoph Ampuan', 'Johairah Dimaporo', 'Transferred custody for Faculty Room A renovation', 4, '2026-03-10 15:02:00'),
(56, 'location_id', '3', '1', 'Installed Epson EcoTank #1 at CICS Dean Office', 3, '2025-06-20 09:00:00'),
(57, 'location_id', '1', '4', 'Relocated Epson EcoTank #2 to Admin & Records Office', 4, '2026-04-08 10:30:00'),
(58, 'location_id', '4', '10', 'Moved HP LaserJet #1 to Faculty Room A', 3, '2026-05-19 14:10:00'),
(59, 'location_id', '3', '11', 'Assigned HP LaserJet #2 to Faculty Room B (IT)', 3, '2026-06-11 09:45:00'),
(60, 'location_id', '3', '7', 'Deployed APC Back-UPS #1 to CS Research & AI Lab server', 3, '2026-07-14 11:20:00'),
(61, 'location_id', '7', '8', 'Reassigned APC Back-UPS #2 from AI Lab to Network Lab', 6, '2026-08-19 16:00:00'),
(47, 'location_id', '3', '9', 'Transferred Arduino Mega Kit #2 to IoT & Embedded Systems Lab', 9, '2026-09-22 10:10:00'),
(4, 'property_condition', 'Good', 'Damaged', 'Reported by Engr. Jalaludin Macaumbos: Swollen battery & missing charger. Resolution: Pending replacement.', 3, '2026-05-16 10:05:00'),
(14, 'property_status', 'Borrowed', 'Under Maintenance', 'Reported by Al-Rashid Usman: Projector thermal shutdown. Resolution: Queued for lamp servicing.', 3, '2026-07-09 17:45:00'),
(24, 'property_condition', 'Good', 'Needs Repair', 'Reported by Yusoph Ampuan: Dell OptiPlex #4 motherboard failing POST. Resolution: Under diagnostics.', 5, '2026-08-03 11:20:00'),
(36, 'property_status', 'Available', 'Under Maintenance', 'Reported by Khalid Bansuan: Cisco Catalyst Port 13-16 no link LED. Resolution: RMA queued.', 6, '2026-09-12 14:15:00'),
(48, 'property_condition', 'Good', 'Damaged', 'Reported by Mohammad Amer Macaraya: Burned ultrasonic sensor & missing relay. Resolution: Parts requested.', 3, '2026-09-06 16:05:00'),
(58, 'property_status', 'Available', 'Under Maintenance', 'Reported by Johairah Dimaporo: HP LaserJet feed jam sensor error. Resolution: Awaiting roller kit.', 4, '2026-10-14 09:30:00'),
(15, 'property_status', 'Available', 'Missing', 'Reported by Sittie Aisah Alonto: Epson EB-X51 #5 missing from Room 302. Resolution: Under investigation.', 1, '2026-11-18 16:40:00'),
(43, 'property_status', 'Available', 'Missing', 'Reported by Engr. Hakim Pangandaman: Fluke MicroScanner2 #2 unaccounted for. Resolution: Open incident.', 3, '2026-11-24 17:10:00'),
(65, 'property_status', 'Available', 'Missing', 'Reported by Dr. Norhanie Dimaampao: Wacom Intuos Pro #2 missing from Innovation Hub. Resolution: Checking log.', 2, '2026-11-29 15:25:00');

INSERT INTO `scan_logs` (`scanned_code`, `scan_method`, `module`, `property_id`, `scanned_by`, `is_successful`, `scanned_at`) VALUES
('CICS-2026-0001', 'QR', 'Property Monitoring', 1, 3, 1, '2026-11-20 09:18:00'),
('CICS-2026-0002', 'QR', 'Borrowing & Returning', 2, 3, 1, '2026-11-22 10:38:00'),
('BC-2026-0003', 'Barcode', 'Borrowing & Returning', 3, 4, 1, '2026-12-01 09:12:00'),
('CICS-PRP-0004', 'Manual', 'Property Monitoring', 4, 3, 1, '2026-10-15 11:05:00'),
('CICS-2026-0005', 'QR', 'Property Management', 5, 3, 1, '2026-11-02 14:20:00'),
('CICS-2026-0011', 'QR', 'Borrowing & Returning', 11, 4, 1, '2026-11-25 13:58:00'),
('BC-2026-0014', 'Manual', 'Property Monitoring', 14, 3, 1, '2026-07-09 17:38:00'),
('CICS-PRP-0015', 'Manual', 'Property Monitoring', 15, 1, 1, '2026-11-18 16:35:00'),
('CICS-2026-0021', 'QR', 'Property Monitoring', 21, 5, 1, '2026-11-04 08:50:00'),
('CICS-2026-0024', 'QR', 'Property Monitoring', 24, 5, 1, '2026-08-03 11:15:00'),
('CICS-2026-0033', 'QR', 'Property Management', 33, 8, 1, '2026-10-21 10:40:00'),
('BC-2026-0036', 'Manual', 'Property Monitoring', 36, 6, 1, '2026-09-12 14:10:00'),
('CICS-2026-0042', 'QR', 'Borrowing & Returning', 42, 3, 1, '2026-12-03 11:08:00'),
('CICS-2026-0044', 'QR', 'Borrowing & Returning', 44, 4, 1, '2026-12-04 14:12:00'),
('CICS-PRP-0048', 'Manual', 'Borrowing & Returning', 48, 3, 1, '2026-09-06 15:55:00'),
('CICS-2026-0056', 'QR', 'Property Monitoring', 56, 7, 1, '2026-11-11 09:30:00'),
('BC-2026-0058', 'Barcode', 'Property Monitoring', 58, 4, 1, '2026-10-14 09:25:00'),
('CICS-2026-0064', 'QR', 'Borrowing & Returning', 64, 3, 1, '2026-12-04 15:38:00'),
('CICS-2026-9999', 'Manual', 'Property Monitoring', NULL, 7, 0, '2026-11-28 11:12:00'),
('UNREADABLE-TAG-02', 'QR', 'Property Monitoring', NULL, 5, 0, '2026-12-01 13:44:00');

INSERT INTO `audit_logs` (`user_id`, `username`, `action`, `entity_type`, `entity_id`, `details`, `ip_address`, `created_at`) VALUES
(1, 'admin', 'LOGIN_OK', 'users', 1, 'College Dean signed in from Dean Office LAN', '192.168.10.10', DATE_SUB(NOW(), INTERVAL 4 DAY)),
(3, 'custodian', 'BORROW_RELEASE', 'borrow_transactions', 7, 'Released CICS-PRP-0013 (BRW-2026-0007) to Al-Rashid Usman', '192.168.10.15', DATE_SUB(NOW(), INTERVAL 3 DAY)),
(3, 'custodian', 'BORROW_RELEASE', 'borrow_transactions', 8, 'Released CICS-PRP-0044 (BRW-2026-0008) to Mohammad Amer Macaraya', '192.168.10.15', DATE_SUB(NOW(), INTERVAL 2 DAY)),
(4, 'adminstaff1', 'BORROW_RELEASE', 'borrow_transactions', 9, 'Released CICS-PRP-0064 (BRW-2026-0009) to Prof. Marites Villanueva', '192.168.10.18', DATE_SUB(NOW(), INTERVAL 1 DAY)),
(2, 'asstdean', 'UPDATE_PROPERTY', 'properties', 65, 'Flagged CICS-PRP-0065 Missing from Innovation Hub; investigation open', '192.168.10.11', DATE_SUB(NOW(), INTERVAL 1 DAY)),
(3, 'custodian', 'UPDATE_PROPERTY', 'properties', 43, 'Flagged CICS-PRP-0043 Missing after Annex wiring audit', '192.168.10.15', DATE_SUB(NOW(), INTERVAL 5 DAY)),
(1, 'admin', 'UPDATE_PROPERTY', 'properties', 15, 'Flagged CICS-PRP-0015 Missing from Lecture Room 302', '192.168.10.10', DATE_SUB(NOW(), INTERVAL 6 DAY)),
(3, 'custodian', 'RETURN_PROPERTY', 'borrow_transactions', 32, 'Returned CICS-PRP-0004 (BRW-2026-0032) Damaged -> Under Maintenance', '192.168.10.15', DATE_SUB(NOW(), INTERVAL 9 DAY)),
(3, 'custodian', 'RETURN_PROPERTY', 'borrow_transactions', 33, 'Returned CICS-PRP-0014 (BRW-2026-0033) Needs Repair -> Under Maintenance', '192.168.10.15', DATE_SUB(NOW(), INTERVAL 7 DAY)),
(1, 'admin', 'BORROW_REJECT', 'borrow_transactions', 15, 'Rejected BRW-2026-0015: Equipment Unavailable (Under Maintenance)', '192.168.10.10', DATE_SUB(NOW(), INTERVAL 8 DAY));
