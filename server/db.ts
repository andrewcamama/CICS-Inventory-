import mysql from 'mysql2/promise';
import type { DatabaseSync as SqliteDatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface QueryResultMeta {
  insertId: number;
  affectedRows: number;
}

export interface DbExecutor {
  query<T = Record<string, any>>(sql: string, params?: any[]): Promise<T[]>;
  queryOne<T = Record<string, any>>(sql: string, params?: any[]): Promise<T | null>;
  execute(sql: string, params?: any[]): Promise<QueryResultMeta>;
}

let mysqlPool: mysql.Pool | null = null;
let sqliteDb: SqliteDatabaseSync | null = null;
let activeMode: 'mysql' | 'sqlite' = 'sqlite';

export function toSqlDateTime(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function toSqlDate(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function hashSeedPassword(password: string): string {
  const N = 16384;
  const r = 8;
  const p = 1;
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64, { N, r, p }).toString('hex');
  return `scrypt$${N}$${r}$${p}$${salt}$${hash}`;
}

async function initSqliteFallback(): Promise<SqliteDatabaseSync> {
  const { DatabaseSync } = await import('node:sqlite');
  let dataDir = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.accessSync(dataDir, fs.constants.W_OK);
  } catch {
    dataDir = '/tmp/cics_data';
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  }
  const dbPath = path.join(dataDir, 'cics_preview.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  const tableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
    .get();

  if (!tableExists) {
    db.exec(`
      CREATE TABLE users (
        user_id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        email TEXT,
        role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'property_custodian', 'staff')),
        is_active INTEGER NOT NULL DEFAULT 1,
        failed_logins INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        last_login_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE categories (
        category_id INTEGER PRIMARY KEY AUTOINCREMENT,
        category_name TEXT NOT NULL UNIQUE,
        description TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE locations (
        location_id INTEGER PRIMARY KEY AUTOINCREMENT,
        location_name TEXT NOT NULL UNIQUE,
        building TEXT NOT NULL DEFAULT 'CICS Building',
        room_number TEXT,
        description TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE properties (
        property_id INTEGER PRIMARY KEY AUTOINCREMENT,
        property_code TEXT NOT NULL UNIQUE,
        property_name TEXT NOT NULL,
        description TEXT,
        category_id INTEGER NOT NULL REFERENCES categories(category_id),
        brand TEXT,
        model TEXT,
        serial_number TEXT,
        acquisition_date TEXT,
        acquisition_cost REAL NOT NULL DEFAULT 0,
        location_id INTEGER NOT NULL REFERENCES locations(location_id),
        assigned_personnel TEXT,
        property_condition TEXT NOT NULL DEFAULT 'Good' CHECK (property_condition IN ('Good', 'Fair', 'Needs Repair', 'Damaged', 'Condemned')),
        property_status TEXT NOT NULL DEFAULT 'Available' CHECK (property_status IN ('Available', 'Borrowed', 'Under Maintenance', 'Missing', 'Disposed')),
        created_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE qr_codes (
        qr_id INTEGER PRIMARY KEY AUTOINCREMENT,
        property_id INTEGER NOT NULL UNIQUE REFERENCES properties(property_id) ON DELETE CASCADE,
        qr_value TEXT NOT NULL UNIQUE,
        barcode_value TEXT,
        qr_image_data TEXT,
        generated_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        generated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE property_updates (
        update_id INTEGER PRIMARY KEY AUTOINCREMENT,
        property_id INTEGER NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
        field_name TEXT NOT NULL,
        old_value TEXT,
        new_value TEXT,
        remarks TEXT,
        updated_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE borrowers (
        borrower_id INTEGER PRIMARY KEY AUTOINCREMENT,
        borrower_name TEXT NOT NULL,
        id_number TEXT NOT NULL,
        borrower_type TEXT NOT NULL DEFAULT 'Faculty' CHECK (borrower_type IN ('Faculty', 'Staff', 'Student', 'Guest')),
        department TEXT NOT NULL DEFAULT 'CICS',
        contact_number TEXT,
        email TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE borrow_transactions (
        transaction_id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_code TEXT NOT NULL UNIQUE,
        property_id INTEGER NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
        borrower_id INTEGER NOT NULL REFERENCES borrowers(borrower_id),
        purpose TEXT NOT NULL,
        expected_return_date TEXT NOT NULL,
        transaction_status TEXT NOT NULL DEFAULT 'Pending' CHECK (transaction_status IN ('Pending', 'Rejected', 'Released', 'Returned')),
        rejection_reason TEXT,
        requested_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        requested_at TEXT NOT NULL DEFAULT (datetime('now')),
        reviewed_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        reviewed_at TEXT,
        released_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        released_at TEXT,
        condition_on_release TEXT,
        received_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        returned_at TEXT,
        condition_on_return TEXT,
        is_complete_on_return INTEGER,
        return_remarks TEXT
      );

      CREATE TABLE scan_logs (
        scan_id INTEGER PRIMARY KEY AUTOINCREMENT,
        scanned_code TEXT NOT NULL,
        scan_method TEXT NOT NULL DEFAULT 'QR' CHECK (scan_method IN ('QR', 'Barcode', 'Manual')),
        module TEXT NOT NULL,
        property_id INTEGER REFERENCES properties(property_id) ON DELETE SET NULL,
        scanned_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        is_successful INTEGER NOT NULL DEFAULT 0,
        scanned_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE audit_logs (
        audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        username TEXT,
        action TEXT NOT NULL,
        entity_type TEXT,
        entity_id INTEGER,
        details TEXT,
        ip_address TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE inventory_reports (
        report_id INTEGER PRIMARY KEY AUTOINCREMENT,
        report_title TEXT NOT NULL,
        period_type TEXT NOT NULL CHECK (period_type IN ('Monthly', 'Quarterly', 'Annual', 'Custom')),
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        total_properties INTEGER NOT NULL DEFAULT 0,
        total_available INTEGER NOT NULL DEFAULT 0,
        total_borrowed INTEGER NOT NULL DEFAULT 0,
        total_maintenance INTEGER NOT NULL DEFAULT 0,
        total_missing INTEGER NOT NULL DEFAULT 0,
        total_overdue INTEGER NOT NULL DEFAULT 0,
        export_format TEXT NOT NULL DEFAULT 'Screen' CHECK (export_format IN ('Screen', 'PDF', 'Excel')),
        generated_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
        generated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE VIEW v_inventory_summary AS
      SELECT
        c.category_id,
        c.category_name,
        COUNT(p.property_id) AS total_count,
        COALESCE(SUM(CASE WHEN p.property_status = 'Available' THEN 1 ELSE 0 END), 0) AS available_count,
        COALESCE(SUM(CASE WHEN p.property_status = 'Borrowed' THEN 1 ELSE 0 END), 0) AS borrowed_count,
        COALESCE(SUM(CASE WHEN p.property_status = 'Under Maintenance' THEN 1 ELSE 0 END), 0) AS maintenance_count,
        COALESCE(SUM(CASE WHEN p.property_status = 'Missing' THEN 1 ELSE 0 END), 0) AS missing_count,
        COALESCE(SUM(CASE WHEN p.property_status = 'Disposed' THEN 1 ELSE 0 END), 0) AS disposed_count,
        COALESCE(SUM(p.acquisition_cost), 0) AS total_value
      FROM categories c
      LEFT JOIN properties p ON p.category_id = c.category_id
      GROUP BY c.category_id, c.category_name
      ORDER BY total_count DESC, c.category_name ASC;

      CREATE VIEW v_active_borrowings AS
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
        CASE WHEN bt.expected_return_date < date('now', 'localtime') THEN 1 ELSE 0 END AS is_overdue,
        CASE WHEN bt.expected_return_date < date('now', 'localtime')
          THEN CAST(julianday(date('now', 'localtime')) - julianday(bt.expected_return_date) AS INTEGER)
          ELSE 0
        END AS days_overdue
      FROM borrow_transactions bt
      INNER JOIN properties p ON p.property_id = bt.property_id
      INNER JOIN categories c ON c.category_id = p.category_id
      INNER JOIN locations l ON l.location_id = p.location_id
      INNER JOIN borrowers b ON b.borrower_id = bt.borrower_id
      WHERE bt.transaction_status = 'Released'
      ORDER BY is_overdue DESC, bt.expected_return_date ASC;
    `);

    const nowStr = toSqlDateTime(new Date());
    const daysAgo = (d: number) => toSqlDateTime(new Date(Date.now() - d * 86400000));
    const dateOffset = (d: number) => toSqlDate(new Date(Date.now() + d * 86400000));

    const insertUser = db.prepare(
      'INSERT INTO users (username, password_hash, full_name, email, role, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
    );
    const seedUsers: Array<[string, string, string, string, string]> = [["admin","Admin@123","Dr. Amirah Macapagal (College Dean)","dean.cics@msumain.edu.ph","admin"],["asstdean","AsstDean@123","Prof. Nasrudin Marohombsar (Assistant Dean)","asstdean.cics@msumain.edu.ph","admin"],["custodian","Custodian@123","Engr. Hakim Pangandaman (Property Custodian)","custodian@cics.msumain.edu.ph","property_custodian"],["adminstaff1","AdminStaff@123","Johairah Dimaporo (Authorized Admin Staff)","johairah.d@cics.msumain.edu.ph","property_custodian"],["laboic_it1","LabOic@123","Yusoph Ampuan (IT Lab 1-2 In-Charge)","yusoph.a@cics.msumain.edu.ph","staff"],["laboic_net","LabOic@123","Khalid Bansuan (Network Lab In-Charge)","khalid.b@cics.msumain.edu.ph","staff"],["staff1","Staff@123","Sittie Aisah Alonto (Office Staff)","staff1@cics.msumain.edu.ph","staff"],["faculty_cs1","Faculty@123","Dr. Norhanie Dimaampao (CS Faculty)","norhanie.d@cics.msumain.edu.ph","staff"],["faculty_it1","Faculty@123","Prof. Fahad Lucman (IT Faculty)","fahad.l@cics.msumain.edu.ph","staff"],["faculty_is1","Faculty@123","Engr. Rohaima Balindong (IS Faculty)","rohaima.b@cics.msumain.edu.ph","staff"]];
    for (const [uname, pwd, fname, email, role] of seedUsers) {
      insertUser.run(uname, hashSeedPassword(pwd), fname, email, role, nowStr, nowStr);
    }

    const insertCat = db.prepare('INSERT INTO categories (category_name, description, created_at) VALUES (?, ?, ?)');
    const seedCategories: Array<[string, string]> = [["Desktop Computers","Laboratory and faculty desktop workstation units"],["Laptops","Portable faculty, research, and loaner laptops"],["Projectors & AV","Classroom projectors, cameras, audio systems, and smart displays"],["Networking Equipment","Managed switches, routers, access points, and cable testers"],["Chairs & Tables","Laboratory chairs, computer tables, office desks, and podiums"],["Laboratory Equipment","Arduino kits, Raspberry Pi sets, robotics, and IoT sensors"],["Printers & Scanners","Laser printers, tank printers, and flatbed document scanners"],["Peripherals & UPS","Monitors, UPS battery backups, external SSDs, and drawing tablets"]];
    for (const [cname, cdesc] of seedCategories) {
      insertCat.run(cname, cdesc, nowStr);
    }

    const insertLoc = db.prepare('INSERT INTO locations (location_name, building, room_number, description, created_at) VALUES (?, ?, ?, ?, ?)');
    const seedLocations: Array<[string, string, string, string]> = [["CICS Dean's Office","CICS Main Building","CICS-101","Office of the College Dean"],["Assistant Dean's Office","CICS Main Building","CICS-102","Office of the Assistant Dean"],["Property Custodian Stockroom","CICS Main Building","CICS-105","Central asset storage and release room"],["CICS Administrative & Records Office","CICS Main Building","CICS-103","Admin staff and records room"],["IT Laboratory 1","CICS Main Building","CICS-201","Undergraduate programming lab (30 seats)"],["IT Laboratory 2","CICS Main Building","CICS-202","Web & database systems lab"],["CS Research & AI Lab","CICS Main Building","CICS-204","Thesis & AI computing room"],["Network & Cybersecurity Lab","CICS Main Building","CICS-206","Cisco networking and security practicum lab"],["IoT & Embedded Systems Lab","CICS Main Building","CICS-208","Hardware prototyping and microcontroller lab"],["Faculty Room A (CS/IS)","CICS Main Building","CICS-210","Computer Science and IS faculty workspace"],["Faculty Room B (IT)","CICS Main Building","CICS-212","Information Technology faculty workspace"],["CICS Smart Lecture Hall","CICS Annex","ANX-301","Multimedia seminar and defense hall"],["Lecture Room 302","CICS Annex","ANX-302","General CICS lecture room"],["Lecture Room 303","CICS Annex","ANX-303","General CICS lecture room"],["CICS Student Innovation & Org Hub","CICS Annex","ANX-104","Student council & capstone collaboration space"]];
    for (const [lname, bldg, room, ldesc] of seedLocations) {
      insertLoc.run(lname, bldg, room, ldesc, nowStr);
    }

    const insertProp = db.prepare(`
      INSERT INTO properties (
        property_code, property_name, description, category_id, brand, model,
        serial_number, acquisition_date, acquisition_cost, location_id,
        assigned_personnel, property_condition, property_status, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const seedProps: any[][] = [["CICS-PRP-0001","Lenovo ThinkPad T14 Gen 4 #1","Borrowable faculty/research laptop with charger and carry sleeve",2,"Lenovo","ThinkPad T14 G4","SN-CICS-2026-1017","2025-02-04",64500,3,"Engr. Hakim Pangandaman","Good","Borrowed",2,"2025-02-04 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0002","Lenovo ThinkPad T14 Gen 4 #2","Borrowable faculty/research laptop with charger and carry sleeve",2,"Lenovo","ThinkPad T14 G4","SN-CICS-2025-1034","2025-03-07",64500,3,"Engr. Hakim Pangandaman","Good","Borrowed",3,"2025-03-07 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0003","Lenovo ThinkPad T14 Gen 4 #3","Borrowable faculty/research laptop with charger and carry sleeve",2,"Lenovo","ThinkPad T14 G4","SN-CICS-2026-1051","2025-04-10",64500,3,"Engr. Hakim Pangandaman","Good","Borrowed",4,"2025-04-10 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0004","Lenovo ThinkPad T14 Gen 4 #4","Borrowable faculty/research laptop with charger and carry sleeve",2,"Lenovo","ThinkPad T14 G4","SN-CICS-2025-1068","2025-05-13",64500,3,"Engr. Hakim Pangandaman","Needs Repair","Under Maintenance",1,"2025-05-13 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0005","Dell Latitude 5440 #1","Borrowable faculty/research laptop with charger and carry sleeve",2,"Dell","Latitude 5440","SN-CICS-2026-1085","2025-06-16",59800,3,"Engr. Hakim Pangandaman","Good","Available",2,"2025-06-16 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0006","Dell Latitude 5440 #2","Borrowable faculty/research laptop with charger and carry sleeve",2,"Dell","Latitude 5440","SN-CICS-2025-1102","2025-07-19",59800,3,"Engr. Hakim Pangandaman","Good","Available",3,"2025-07-19 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0007","Dell Latitude 5440 #3","Borrowable faculty/research laptop with charger and carry sleeve",2,"Dell","Latitude 5440","SN-CICS-2026-1119","2025-08-22",59800,3,"Engr. Hakim Pangandaman","Fair","Available",4,"2025-08-22 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0008","Apple MacBook Air M3 #1","Borrowable faculty/research laptop with charger and carry sleeve",2,"Apple","MacBook Air 13 M3","SN-CICS-2025-1136","2025-09-25",74900,3,"Engr. Hakim Pangandaman","Good","Available",1,"2025-09-25 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0009","Apple MacBook Air M3 #2","Borrowable faculty/research laptop with charger and carry sleeve",2,"Apple","MacBook Air 13 M3","SN-CICS-2026-1153","2025-10-01",74900,3,"Engr. Hakim Pangandaman","Good","Available",2,"2025-10-01 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0010","Apple MacBook Air M3 #3","Borrowable faculty/research laptop with charger and carry sleeve",2,"Apple","MacBook Air 13 M3","SN-CICS-2025-1170","2025-11-04",74900,3,"Engr. Hakim Pangandaman","Good","Available",3,"2025-11-04 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0011","Epson EB-X51 Multimedia Projector #1","3800-lumen XGA projector with HDMI & power cable",3,"Epson","EB-X51","SN-CICS-2026-1187","2025-01-07",32400,3,"Engr. Hakim Pangandaman","Good","Borrowed",4,"2025-01-07 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0012","Epson EB-X51 Multimedia Projector #2","3800-lumen XGA projector with HDMI & power cable",3,"Epson","EB-X51","SN-CICS-2025-1204","2025-02-10",32400,3,"Engr. Hakim Pangandaman","Good","Borrowed",1,"2025-02-10 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0013","Epson EB-X51 Multimedia Projector #3","3800-lumen XGA projector with HDMI & power cable",3,"Epson","EB-X51","SN-CICS-2026-1221","2025-03-13",32400,3,"Engr. Hakim Pangandaman","Good","Borrowed",2,"2025-03-13 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0014","Epson EB-X51 Multimedia Projector #4","3800-lumen XGA projector with HDMI & power cable",3,"Epson","EB-X51","SN-CICS-2025-1238","2025-04-16",32400,3,"Engr. Hakim Pangandaman","Needs Repair","Under Maintenance",3,"2025-04-16 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0015","Epson EB-X51 Multimedia Projector #5","3800-lumen XGA projector with HDMI & power cable",3,"Epson","EB-X51","SN-CICS-2026-1255","2025-05-19",32400,3,"Engr. Hakim Pangandaman","Good","Missing",4,"2025-05-19 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0016","Canon EOS R50 Camera Kit #1","Mirrorless documentation camera with 18-45mm lens",3,"Canon","EOS R50","SN-CICS-2025-1272","2025-06-22",49500,3,"Engr. Hakim Pangandaman","Good","Available",1,"2025-06-22 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0017","Canon EOS R50 Camera Kit #2","Mirrorless documentation camera with 18-45mm lens",3,"Canon","EOS R50","SN-CICS-2026-1289","2025-07-25",49500,3,"Engr. Hakim Pangandaman","Good","Available",2,"2025-07-25 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0018","Canon EOS R50 Camera Kit #3","Mirrorless documentation camera with 18-45mm lens",3,"Canon","EOS R50","SN-CICS-2025-1306","2025-08-01",49500,3,"Engr. Hakim Pangandaman","Good","Available",3,"2025-08-01 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0019","JBL EON Compact PA Speaker #1","Portable wireless PA speaker with handheld mic",3,"JBL","EON One Compact","SN-CICS-2026-1323","2025-09-04",28900,12,"Sittie Aisah Alonto","Good","Available",4,"2025-09-04 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0020","JBL EON Compact PA Speaker #2","Portable wireless PA speaker with handheld mic",3,"JBL","EON One Compact","SN-CICS-2025-1340","2025-10-07",28900,12,"Sittie Aisah Alonto","Good","Available",1,"2025-10-07 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0021","Dell OptiPlex 7010 Workstation #1","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"Dell","OptiPlex 7010","SN-CICS-2026-1357","2025-11-10",58500,5,"Yusoph Ampuan","Fair","Available",2,"2025-11-10 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0022","Dell OptiPlex 7010 Workstation #2","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"Dell","OptiPlex 7010","SN-CICS-2025-1374","2025-01-13",58500,5,"Yusoph Ampuan","Good","Available",3,"2025-01-13 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0023","Dell OptiPlex 7010 Workstation #3","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"Dell","OptiPlex 7010","SN-CICS-2026-1391","2025-02-16",58500,5,"Yusoph Ampuan","Good","Available",4,"2025-02-16 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0024","Dell OptiPlex 7010 Workstation #4","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"Dell","OptiPlex 7010","SN-CICS-2025-1408","2025-03-19",58500,5,"Yusoph Ampuan","Needs Repair","Under Maintenance",1,"2025-03-19 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0025","Dell OptiPlex 7010 Workstation #5","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"Dell","OptiPlex 7010","SN-CICS-2026-1425","2025-04-22",58500,5,"Yusoph Ampuan","Good","Available",2,"2025-04-22 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0026","Dell OptiPlex 7010 Workstation #6","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"Dell","OptiPlex 7010","SN-CICS-2025-1442","2025-05-25",58500,5,"Yusoph Ampuan","Good","Available",3,"2025-05-25 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0027","Dell OptiPlex 7010 Workstation #7","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"Dell","OptiPlex 7010","SN-CICS-2026-1459","2025-06-01",58500,5,"Yusoph Ampuan","Good","Available",4,"2025-06-01 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0028","Dell OptiPlex 7010 Workstation #8","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"Dell","OptiPlex 7010","SN-CICS-2025-1476","2025-07-04",58500,5,"Yusoph Ampuan","Fair","Available",1,"2025-07-04 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0029","HP ProDesk 400 G9 Desktop #1","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"HP","ProDesk 400 G9","SN-CICS-2026-1493","2025-08-07",52000,6,"Yusoph Ampuan","Condemned","Disposed",2,"2025-08-07 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0030","HP ProDesk 400 G9 Desktop #2","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"HP","ProDesk 400 G9","SN-CICS-2025-1510","2025-09-10",52000,6,"Yusoph Ampuan","Good","Available",3,"2025-09-10 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0031","HP ProDesk 400 G9 Desktop #3","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"HP","ProDesk 400 G9","SN-CICS-2026-1527","2025-10-13",52000,6,"Yusoph Ampuan","Good","Available",4,"2025-10-13 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0032","HP ProDesk 400 G9 Desktop #4","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"HP","ProDesk 400 G9","SN-CICS-2025-1544","2025-11-16",52000,6,"Yusoph Ampuan","Good","Available",1,"2025-11-16 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0033","ASUS ExpertCenter D7 AI Unit #1","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"ASUS","ExpertCenter D7","SN-CICS-2026-1561","2025-01-19",69500,7,"Dr. Norhanie Dimaampao","Good","Available",2,"2025-01-19 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0034","ASUS ExpertCenter D7 AI Unit #2","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"ASUS","ExpertCenter D7","SN-CICS-2025-1578","2025-02-22",69500,7,"Dr. Norhanie Dimaampao","Good","Available",3,"2025-02-22 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0035","ASUS ExpertCenter D7 AI Unit #3","Fixed lab desktop unit (Core i7, 16GB RAM, 512GB NVMe SSD)",1,"ASUS","ExpertCenter D7","SN-CICS-2026-1595","2025-03-25",69500,7,"Dr. Norhanie Dimaampao","Fair","Available",4,"2025-03-25 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0036","Cisco Catalyst 2960-X 24P Switch #1","Managed rackmount network switch/router for lab practicum",4,"Cisco","WS-C2960X-24TS-L","SN-CICS-2025-1612","2025-04-01",45000,8,"Khalid Bansuan","Needs Repair","Under Maintenance",1,"2025-04-01 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0037","Cisco Catalyst 2960-X 24P Switch #2","Managed rackmount network switch/router for lab practicum",4,"Cisco","WS-C2960X-24TS-L","SN-CICS-2026-1629","2025-05-04",45000,8,"Khalid Bansuan","Good","Available",2,"2025-05-04 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0038","Cisco Catalyst 2960-X 24P Switch #3","Managed rackmount network switch/router for lab practicum",4,"Cisco","WS-C2960X-24TS-L","SN-CICS-2025-1646","2025-06-07",45000,8,"Khalid Bansuan","Good","Available",3,"2025-06-07 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0039","MikroTik RB4011 Router #1","Managed rackmount network switch/router for lab practicum",4,"MikroTik","RB4011iGS+","SN-CICS-2026-1663","2025-07-10",15800,8,"Khalid Bansuan","Good","Available",4,"2025-07-10 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0040","MikroTik RB4011 Router #2","Managed rackmount network switch/router for lab practicum",4,"MikroTik","RB4011iGS+","SN-CICS-2025-1680","2025-08-13",15800,8,"Khalid Bansuan","Good","Available",1,"2025-08-13 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0041","MikroTik RB4011 Router #3","Managed rackmount network switch/router for lab practicum",4,"MikroTik","RB4011iGS+","SN-CICS-2026-1697","2025-09-16",15800,8,"Khalid Bansuan","Good","Available",2,"2025-09-16 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0042","Fluke MicroScanner2 Cable Tester #1","Borrowable PoE & Ethernet diagnostic tester",4,"Fluke Networks","MS2-100","SN-CICS-2025-1714","2025-10-19",29800,3,"Engr. Hakim Pangandaman","Fair","Borrowed",3,"2025-10-19 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0043","Fluke MicroScanner2 Cable Tester #2","Borrowable PoE & Ethernet diagnostic tester",4,"Fluke Networks","MS2-100","SN-CICS-2026-1731","2025-11-22",29800,3,"Engr. Hakim Pangandaman","Good","Missing",4,"2025-11-22 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0044","Raspberry Pi 5 8GB IoT Kit #1","Microcontroller & sensor prototyping kit in hard carry case",6,"Raspberry Pi","Pi 5 Model B","SN-CICS-2025-1748","2025-01-25",7800,9,"Prof. Fahad Lucman","Good","Borrowed",1,"2025-01-25 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0045","Raspberry Pi 5 8GB IoT Kit #2","Microcontroller & sensor prototyping kit in hard carry case",6,"Raspberry Pi","Pi 5 Model B","SN-CICS-2026-1765","2025-02-01",7800,9,"Prof. Fahad Lucman","Good","Available",2,"2025-02-01 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0046","Raspberry Pi 5 8GB IoT Kit #3","Microcontroller & sensor prototyping kit in hard carry case",6,"Raspberry Pi","Pi 5 Model B","SN-CICS-2025-1782","2025-03-04",7800,9,"Prof. Fahad Lucman","Good","Available",3,"2025-03-04 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0047","Raspberry Pi 5 8GB IoT Kit #4","Microcontroller & sensor prototyping kit in hard carry case",6,"Raspberry Pi","Pi 5 Model B","SN-CICS-2026-1799","2025-04-07",7800,9,"Prof. Fahad Lucman","Good","Available",4,"2025-04-07 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0048","Arduino Mega Sensor Lab Kit #1","Microcontroller & sensor prototyping kit in hard carry case",6,"Arduino","Mega 2560 Rev3","SN-CICS-2025-1816","2025-05-10",4950,9,"Prof. Fahad Lucman","Needs Repair","Under Maintenance",1,"2025-05-10 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0049","Arduino Mega Sensor Lab Kit #2","Microcontroller & sensor prototyping kit in hard carry case",6,"Arduino","Mega 2560 Rev3","SN-CICS-2026-1833","2025-06-13",4950,9,"Prof. Fahad Lucman","Fair","Available",2,"2025-06-13 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0050","Arduino Mega Sensor Lab Kit #3","Microcontroller & sensor prototyping kit in hard carry case",6,"Arduino","Mega 2560 Rev3","SN-CICS-2025-1850","2025-07-16",4950,9,"Prof. Fahad Lucman","Good","Available",3,"2025-07-16 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0051","Arduino Mega Sensor Lab Kit #4","Microcontroller & sensor prototyping kit in hard carry case",6,"Arduino","Mega 2560 Rev3","SN-CICS-2026-1867","2025-08-19",4950,9,"Prof. Fahad Lucman","Good","Available",4,"2025-08-19 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0052","Ergonomic Mesh Lab Chair Set #1","Fixed classroom/laboratory furniture fixture",5,"Mandaue Foam","MF-ErgoMesh-24","SN-CICS-2025-1884","2025-09-22",6500,5,"Yusoph Ampuan","Good","Available",1,"2025-09-22 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0053","Ergonomic Mesh Lab Chair Set #2","Fixed classroom/laboratory furniture fixture",5,"Mandaue Foam","MF-ErgoMesh-24","SN-CICS-2026-1901","2025-10-25",6500,10,"Johairah Dimaporo","Good","Available",2,"2025-10-25 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0054","Ergonomic Mesh Lab Chair Set #3","Fixed classroom/laboratory furniture fixture",5,"Mandaue Foam","MF-ErgoMesh-24","SN-CICS-2025-1918","2025-11-01",6500,5,"Yusoph Ampuan","Good","Available",3,"2025-11-01 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0055","Dual-Seat Steel Computer Table #1","Fixed classroom/laboratory furniture fixture",5,"Mandaue Foam","MF-LabDesk-120","SN-CICS-2026-1935","2025-01-04",9200,10,"Johairah Dimaporo","Condemned","Disposed",4,"2025-01-04 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0056","Dual-Seat Steel Computer Table #2","Fixed classroom/laboratory furniture fixture",5,"Mandaue Foam","MF-LabDesk-120","SN-CICS-2025-1952","2025-02-07",9200,5,"Yusoph Ampuan","Fair","Available",1,"2025-02-07 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0057","Dual-Seat Steel Computer Table #3","Fixed classroom/laboratory furniture fixture",5,"Mandaue Foam","MF-LabDesk-120","SN-CICS-2026-1969","2025-03-10",9200,10,"Johairah Dimaporo","Good","Available",2,"2025-03-10 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0058","Epson EcoTank L5290 All-in-One #1","Office document printer/scanner connected to CICS LAN",7,"Epson","EcoTank L5290","SN-CICS-2025-1986","2025-04-13",17400,1,"Sittie Aisah Alonto","Needs Repair","Under Maintenance",3,"2025-04-13 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0059","Epson EcoTank L5290 All-in-One #2","Office document printer/scanner connected to CICS LAN",7,"Epson","EcoTank L5290","SN-CICS-2026-2003","2025-05-16",17400,4,"Sittie Aisah Alonto","Good","Available",4,"2025-05-16 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0060","HP LaserJet Pro M404dn #1","Office document printer/scanner connected to CICS LAN",7,"HP","LaserJet M404dn","SN-CICS-2025-2020","2025-06-19",21900,10,"Johairah Dimaporo","Good","Available",1,"2025-06-19 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0061","HP LaserJet Pro M404dn #2","Office document printer/scanner connected to CICS LAN",7,"HP","LaserJet M404dn","SN-CICS-2026-2037","2025-07-22",21900,11,"Johairah Dimaporo","Good","Available",2,"2025-07-22 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0062","APC Back-UPS 1100VA #1","Uninterruptible power supply for server/workstation rack",8,"APC","BX1100LI-MS","SN-CICS-2025-2054","2025-08-25",6800,7,"Dr. Norhanie Dimaampao","Good","Available",3,"2025-08-25 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0063","APC Back-UPS 1100VA #2","Uninterruptible power supply for server/workstation rack",8,"APC","BX1100LI-MS","SN-CICS-2026-2071","2025-09-01",6800,7,"Dr. Norhanie Dimaampao","Fair","Available",4,"2025-09-01 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0064","Wacom Intuos Pro Graphics Tablet #1","Borrowable digital pen tablet for multimedia classes",8,"Wacom","PTH-660","SN-CICS-2025-2088","2025-10-04",22500,3,"Engr. Hakim Pangandaman","Good","Borrowed",1,"2025-10-04 09:00:00","2026-12-01 09:00:00"],["CICS-PRP-0065","Wacom Intuos Pro Graphics Tablet #2","Borrowable digital pen tablet for multimedia classes",8,"Wacom","PTH-660","SN-CICS-2026-2105","2025-11-07",22500,3,"Engr. Hakim Pangandaman","Good","Missing",2,"2025-11-07 09:00:00","2026-12-01 09:00:00"]];
    for (const p of seedProps) {
      insertProp.run(...p);
    }

    const insertQr = db.prepare('INSERT INTO qr_codes (property_id, qr_value, barcode_value, generated_by, generated_at) VALUES (?, ?, ?, ?, ?)');
    const seedQrs: Array<[number, string, string, number, string]> = [[1,"CICS-2026-0001","BC-2026-0001",2,"2025-02-04 09:05:00"],[2,"CICS-2026-0002","BC-2026-0002",3,"2025-03-07 09:05:00"],[3,"CICS-2026-0003","BC-2026-0003",4,"2025-04-10 09:05:00"],[4,"CICS-2026-0004","BC-2026-0004",1,"2025-05-13 09:05:00"],[5,"CICS-2026-0005","BC-2026-0005",2,"2025-06-16 09:05:00"],[6,"CICS-2026-0006","BC-2026-0006",3,"2025-07-19 09:05:00"],[7,"CICS-2026-0007","BC-2026-0007",4,"2025-08-22 09:05:00"],[8,"CICS-2026-0008","BC-2026-0008",1,"2025-09-25 09:05:00"],[9,"CICS-2026-0009","BC-2026-0009",2,"2025-10-01 09:05:00"],[10,"CICS-2026-0010","BC-2026-0010",3,"2025-11-04 09:05:00"],[11,"CICS-2026-0011","BC-2026-0011",4,"2025-01-07 09:05:00"],[12,"CICS-2026-0012","BC-2026-0012",1,"2025-02-10 09:05:00"],[13,"CICS-2026-0013","BC-2026-0013",2,"2025-03-13 09:05:00"],[14,"CICS-2026-0014","BC-2026-0014",3,"2025-04-16 09:05:00"],[15,"CICS-2026-0015","BC-2026-0015",4,"2025-05-19 09:05:00"],[16,"CICS-2026-0016","BC-2026-0016",1,"2025-06-22 09:05:00"],[17,"CICS-2026-0017","BC-2026-0017",2,"2025-07-25 09:05:00"],[18,"CICS-2026-0018","BC-2026-0018",3,"2025-08-01 09:05:00"],[19,"CICS-2026-0019","BC-2026-0019",4,"2025-09-04 09:05:00"],[20,"CICS-2026-0020","BC-2026-0020",1,"2025-10-07 09:05:00"],[21,"CICS-2026-0021","BC-2026-0021",2,"2025-11-10 09:05:00"],[22,"CICS-2026-0022","BC-2026-0022",3,"2025-01-13 09:05:00"],[23,"CICS-2026-0023","BC-2026-0023",4,"2025-02-16 09:05:00"],[24,"CICS-2026-0024","BC-2026-0024",1,"2025-03-19 09:05:00"],[25,"CICS-2026-0025","BC-2026-0025",2,"2025-04-22 09:05:00"],[26,"CICS-2026-0026","BC-2026-0026",3,"2025-05-25 09:05:00"],[27,"CICS-2026-0027","BC-2026-0027",4,"2025-06-01 09:05:00"],[28,"CICS-2026-0028","BC-2026-0028",1,"2025-07-04 09:05:00"],[29,"CICS-2026-0029","BC-2026-0029",2,"2025-08-07 09:05:00"],[30,"CICS-2026-0030","BC-2026-0030",3,"2025-09-10 09:05:00"],[31,"CICS-2026-0031","BC-2026-0031",4,"2025-10-13 09:05:00"],[32,"CICS-2026-0032","BC-2026-0032",1,"2025-11-16 09:05:00"],[33,"CICS-2026-0033","BC-2026-0033",2,"2025-01-19 09:05:00"],[34,"CICS-2026-0034","BC-2026-0034",3,"2025-02-22 09:05:00"],[35,"CICS-2026-0035","BC-2026-0035",4,"2025-03-25 09:05:00"],[36,"CICS-2026-0036","BC-2026-0036",1,"2025-04-01 09:05:00"],[37,"CICS-2026-0037","BC-2026-0037",2,"2025-05-04 09:05:00"],[38,"CICS-2026-0038","BC-2026-0038",3,"2025-06-07 09:05:00"],[39,"CICS-2026-0039","BC-2026-0039",4,"2025-07-10 09:05:00"],[40,"CICS-2026-0040","BC-2026-0040",1,"2025-08-13 09:05:00"],[41,"CICS-2026-0041","BC-2026-0041",2,"2025-09-16 09:05:00"],[42,"CICS-2026-0042","BC-2026-0042",3,"2025-10-19 09:05:00"],[43,"CICS-2026-0043","BC-2026-0043",4,"2025-11-22 09:05:00"],[44,"CICS-2026-0044","BC-2026-0044",1,"2025-01-25 09:05:00"],[45,"CICS-2026-0045","BC-2026-0045",2,"2025-02-01 09:05:00"],[46,"CICS-2026-0046","BC-2026-0046",3,"2025-03-04 09:05:00"],[47,"CICS-2026-0047","BC-2026-0047",4,"2025-04-07 09:05:00"],[48,"CICS-2026-0048","BC-2026-0048",1,"2025-05-10 09:05:00"],[49,"CICS-2026-0049","BC-2026-0049",2,"2025-06-13 09:05:00"],[50,"CICS-2026-0050","BC-2026-0050",3,"2025-07-16 09:05:00"],[51,"CICS-2026-0051","BC-2026-0051",4,"2025-08-19 09:05:00"],[52,"CICS-2026-0052","BC-2026-0052",1,"2025-09-22 09:05:00"],[53,"CICS-2026-0053","BC-2026-0053",2,"2025-10-25 09:05:00"],[54,"CICS-2026-0054","BC-2026-0054",3,"2025-11-01 09:05:00"],[55,"CICS-2026-0055","BC-2026-0055",4,"2025-01-04 09:05:00"],[56,"CICS-2026-0056","BC-2026-0056",1,"2025-02-07 09:05:00"],[57,"CICS-2026-0057","BC-2026-0057",2,"2025-03-10 09:05:00"],[58,"CICS-2026-0058","BC-2026-0058",3,"2025-04-13 09:05:00"],[59,"CICS-2026-0059","BC-2026-0059",4,"2025-05-16 09:05:00"],[60,"CICS-2026-0060","BC-2026-0060",1,"2025-06-19 09:05:00"],[61,"CICS-2026-0061","BC-2026-0061",2,"2025-07-22 09:05:00"],[62,"CICS-2026-0062","BC-2026-0062",3,"2025-08-25 09:05:00"],[63,"CICS-2026-0063","BC-2026-0063",4,"2025-09-01 09:05:00"],[64,"CICS-2026-0064","BC-2026-0064",1,"2025-10-04 09:05:00"],[65,"CICS-2026-0065","BC-2026-0065",2,"2025-11-07 09:05:00"]];
    for (const q of seedQrs) {
      insertQr.run(...q);
    }

    const insertBorrower = db.prepare('INSERT INTO borrowers (borrower_name, id_number, borrower_type, department, contact_number, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const seedBorrowers: Array<[string, string, string, string, string, string]> = [["Prof. Aminah Sarip","FAC-2019-042","Faculty","Computer Science","0917-555-0142","aminah.sarip@msumain.edu.ph"],["Engr. Jalaludin Macaumbos","FAC-2021-108","Faculty","Information Technology","0918-555-0198","jalaludin.m@msumain.edu.ph"],["Dr. Norhanie Dimaampao","FAC-2016-019","Faculty","Computer Science","0917-555-0119","norhanie.d@msumain.edu.ph"],["Prof. Fahad Lucman","FAC-2020-073","Faculty","Information Systems","0919-555-0173","fahad.lucman@msumain.edu.ph"],["Engr. Rohaima Balindong","FAC-2022-054","Faculty","Information Systems","0920-555-0154","rohaima.b@msumain.edu.ph"],["Prof. Khalid Bansuan","FAC-2018-031","Faculty","Information Technology","0917-555-0131","khalid.bansuan@msumain.edu.ph"],["Yusoph Ampuan","STF-2021-011","Staff","CICS Laboratory Operations","0927-555-0111","yusoph.a@cics.msumain.edu.ph"],["Sittie Aisah Alonto","STF-2022-018","Staff","CICS Administrative Office","0928-555-0118","aisah.alonto@cics.msumain.edu.ph"],["Johairah Dimaporo","STF-2020-007","Staff","CICS Property & Records","0916-555-0107","johairah.d@cics.msumain.edu.ph"],["Farhanah Dimaporo","2023-14582","Student","CICS Student Council (Pres.)","0927-555-0174","farhanah.d@s.msumain.edu.ph"],["Al-Rashid Usman","2023-18904","Student","JPCS MSU-Main Chapter","0935-555-0189","alrashid.u@s.msumain.edu.ph"],["Sittie Hajar Hadji Ali","2024-09211","Student","SITS Organization Officer","0945-555-0192","hajar.ha@s.msumain.edu.ph"],["Mohammad Amer Macaraya","2023-11205","Student","AI Research Circle (Student)","0956-555-0120","amer.m@s.msumain.edu.ph"],["Prof. Marites Villanueva","FAC-2017-088","Faculty","Computer Science","0917-555-0188","marites.v@msumain.edu.ph"],["Engr. Carlo Mendoza","GST-2026-004","Guest","DOST-CARAGA Visiting Panel","0918-555-0166","carlo.mendoza@dost.gov.ph"]];
    for (const [bname, bid, btype, bdept, bphone, bemail] of seedBorrowers) {
      insertBorrower.run(bname, bid, btype, bdept, bphone, bemail, nowStr);
    }

    const insertTx = db.prepare(`
      INSERT INTO borrow_transactions (
        transaction_code, property_id, borrower_id, purpose, expected_return_date,
        transaction_status, rejection_reason, requested_by, requested_at,
        reviewed_by, reviewed_at, released_by, released_at, condition_on_release,
        received_by, returned_at, condition_on_return, is_complete_on_return, return_remarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const seedTxRows: any[][] = [
      ["BRW-2026-0001", 1, 1, "CS 142 Thesis Defense Panel Presentation", dateOffset(-7), 'Released', null, 3, daysAgo(15), 1, daysAgo(15), 3, daysAgo(15), 'Good', null, null, null, null, null],
      ["BRW-2026-0002", 2, 2, "IT 135 Mobile App Sprint Review", dateOffset(-5), 'Released', null, 3, daysAgo(12), 2, daysAgo(12), 3, daysAgo(12), 'Good', null, null, null, null, null],
      ["BRW-2026-0003", 11, 10, "CICS General Assembly Auditorium Projection", dateOffset(-3), 'Released', null, 3, daysAgo(10), 1, daysAgo(10), 3, daysAgo(10), 'Good', null, null, null, null, null],
      ["BRW-2026-0004", 3, 4, "IS 120 Systems Analysis Workshop", dateOffset(1), 'Released', null, 3, daysAgo(4), 1, daysAgo(4), 3, daysAgo(4), 'Good', null, null, null, null, null],
      ["BRW-2026-0005", 12, 5, "Room 302 Multimedia Lecture Delivery", dateOffset(2), 'Released', null, 3, daysAgo(3), 2, daysAgo(3), 3, daysAgo(3), 'Good', null, null, null, null, null],
      ["BRW-2026-0006", 42, 6, "Annex Building Fiber Patch Verification", dateOffset(3), 'Released', null, 3, daysAgo(2), 1, daysAgo(2), 3, daysAgo(2), 'Good', null, null, null, null, null],
      ["BRW-2026-0007", 13, 11, "JPCS Hackathon Main Hall Projection", dateOffset(7), 'Released', null, 3, daysAgo(1), 2, daysAgo(1), 3, daysAgo(1), 'Good', null, null, null, null, null],
      ["BRW-2026-0008", 44, 13, "IoT Smart Greenhouse Capstone Prototype", dateOffset(11), 'Released', null, 3, daysAgo(1), 1, daysAgo(1), 3, daysAgo(1), 'Good', null, null, null, null, null],
      ["BRW-2026-0009", 64, 14, "UI/UX Digital Wireframing Lecture Demo", dateOffset(14), 'Released', null, 3, daysAgo(1), 2, daysAgo(1), 3, daysAgo(1), 'Good', null, null, null, null, null],
      ["BRW-2026-0010", 5, 3, "ICTech Research Colloquium Presentation", dateOffset(6), 'Pending', null, 3, daysAgo(1), null, null, null, null, null, null, null, null, null, null],
      ["BRW-2026-0011", 6, 12, "SITS Officer Leadership Seminar Slides", dateOffset(5), 'Pending', null, 3, daysAgo(1), null, null, null, null, null, null, null, null, null, null],
      ["BRW-2026-0012", 16, 8, "CICS Recognition Day Photo Documentation", dateOffset(7), 'Pending', null, 3, daysAgo(0), null, null, null, null, null, null, null, null, null, null],
      ["BRW-2026-0013", 19, 10, "Student Council Townhall Audio Setup", dateOffset(4), 'Pending', null, 3, daysAgo(0), null, null, null, null, null, null, null, null, null, null],
      ["BRW-2026-0014", 45, 4, "Embedded Systems Midterm Practicum", dateOffset(9), 'Pending', null, 3, daysAgo(0), null, null, null, null, null, null, null, null, null, null],
      ["BRW-2026-0015", 4, 11, "Off-campus Student Bootcamp Coding Session", "2026-11-15", 'Rejected', "Equipment Unavailable: Unit is currently Under Maintenance for battery replacement.", 3, "2026-11-10 09:00:00", 1, "2026-11-10 11:00:00", null, null, null, null, null, null, null, null],
      ["BRW-2026-0016", 14, 12, "Student Org Film Screening Night", "2026-11-16", 'Rejected', "Equipment Unavailable: Projector lamp fault reported; queued for repair.", 3, "2026-11-14 14:00:00", 2, "2026-11-14 15:20:00", null, null, null, null, null, null, null, null],
      ["BRW-2026-0017", 15, 2, "Faculty Extension Outreach Seminar", "2026-12-03", 'Rejected', "Equipment Unavailable: Property is currently flagged Missing pending audit.", 3, "2026-11-28 09:30:00", 1, "2026-11-28 10:15:00", null, null, null, null, null, null, null, null],
      ["BRW-2026-0018", 8, 15, "External Training Off-Campus Request", "2026-10-25", 'Rejected', "MacBook Air units are restricted to on-campus CICS academic events.", 3, "2026-10-18 10:00:00", 1, "2026-10-18 13:30:00", null, null, null, null, null, null, null, null],
      ["BRW-2026-0019", 17, 13, "Weekend Dormitory Org Documentation", "2026-11-08", 'Rejected', "Insufficient faculty endorsement for weekend DSLR release.", 3, "2026-11-05 15:00:00", 2, "2026-11-05 16:10:00", null, null, null, null, null, null, null, null],
      ["BRW-2026-0020", 5, 1, "CS 101 Orientation Lecture", "2025-08-22", 'Returned', null, 3, "2025-08-18 08:00:00", 1, "2025-08-18 08:30:00", 3, "2025-08-18 08:45:00", "Good", 3, "2025-08-21 16:30:00", "Good", 1, "Complete with charger and bag."],
      ["BRW-2026-0021", 11, 4, "IS Departmental Meeting", "2025-09-05", 'Returned', null, 3, "2025-09-04 09:00:00", 2, "2025-09-04 09:20:00", 3, "2025-09-04 09:30:00", "Good", 3, "2025-09-05 15:00:00", "Good", 1, "Returned on time."],
      ["BRW-2026-0022", 16, 8, "CICS Intramurals Opening Coverage", "2025-10-12", 'Returned', null, 3, "2025-10-10 07:30:00", 1, "2025-10-10 08:00:00", 3, "2025-10-10 08:15:00", "Good", 3, "2025-10-12 17:00:00", "Good", 1, "SD card cleared, lens clean."],
      ["BRW-2026-0023", 19, 10, "Freshmen Acquaintance Program", "2025-10-21", 'Returned', null, 3, "2025-10-20 12:00:00", 1, "2025-10-20 12:30:00", 3, "2025-10-20 13:00:00", "Good", 3, "2025-10-21 18:10:00", "Good", 1, "Microphones tested OK."],
      ["BRW-2026-0024", 7, 5, "CHED RQAT Accreditation Briefing", "2025-11-15", 'Returned', null, 3, "2025-11-12 08:15:00", 2, "2025-11-12 08:40:00", 3, "2025-11-12 08:50:00", "Good", 3, "2025-11-15 14:20:00", "Good", 1, "No issues."],
      ["BRW-2026-0025", 42, 6, "Annex Lab Fiber Uplinks Audit", "2026-01-23", 'Returned', null, 3, "2026-01-19 09:00:00", 1, "2026-01-19 09:20:00", 3, "2026-01-19 09:30:00", "Good", 3, "2026-01-23 16:00:00", "Good", 1, "All probes accounted for."],
      ["BRW-2026-0026", 8, 3, "AI Conference Keynote Demo", "2026-02-14", 'Returned', null, 3, "2026-02-11 08:00:00", 1, "2026-02-11 08:30:00", 3, "2026-02-11 08:45:00", "Good", 3, "2026-02-14 16:40:00", "Good", 1, "Returned in mint condition."],
      ["BRW-2026-0027", 12, 14, "CS 165 Parallel Computing Seminar", "2026-03-11", 'Returned', null, 3, "2026-03-09 10:00:00", 2, "2026-03-09 10:30:00", 3, "2026-03-09 10:40:00", "Good", 3, "2026-03-11 15:50:00", "Good", 1, "Remote and HDMI cable intact."],
      ["BRW-2026-0028", 46, 4, "IoT Robotics Demo Day", "2026-04-26", 'Returned', null, 3, "2026-04-22 08:30:00", 1, "2026-04-22 09:00:00", 3, "2026-04-22 09:10:00", "Good", 3, "2026-04-25 16:20:00", "Good", 1, "Breadboards and jumpers complete."],
      ["BRW-2026-0029", 65, 9, "College Publication Layout Workshop", "2026-06-19", 'Returned', null, 3, "2026-06-15 09:00:00", 2, "2026-06-15 09:30:00", 3, "2026-06-15 09:40:00", "Good", 3, "2026-06-19 14:45:00", "Good", 1, "Stylus & spare nibs complete."],
      ["BRW-2026-0030", 9, 15, "DOST Capstone Panel Evaluation", "2026-08-26", 'Returned', null, 3, "2026-08-24 08:00:00", 1, "2026-08-24 08:25:00", 3, "2026-08-24 08:35:00", "Good", 3, "2026-08-26 17:15:00", "Good", 1, "Verified by custodian."],
      ["BRW-2026-0031", 18, 7, "Lab Inventory Video Walkthrough", "2026-09-16", 'Returned', null, 3, "2026-09-14 09:15:00", 1, "2026-09-14 09:45:00", 3, "2026-09-14 10:00:00", "Good", 3, "2026-09-16 15:30:00", "Good", 1, "Tripod and battery intact."],
      ["BRW-2026-0032", 4, 2, "Field Extension Training Workshop", "2026-05-15", 'Returned', null, 3, "2026-05-11 08:00:00", 1, "2026-05-11 08:30:00", 3, "2026-05-11 08:40:00", "Good", 3, "2026-05-16 10:00:00", "Damaged", 0, "Swollen battery and missing USB-C charger; moved to Under Maintenance."],
      ["BRW-2026-0033", 14, 11, "Student General Assembly Annex Hall", "2026-07-09", 'Returned', null, 3, "2026-07-07 13:00:00", 2, "2026-07-07 13:25:00", 3, "2026-07-07 13:35:00", "Good", 3, "2026-07-09 17:40:00", "Needs Repair", 1, "Overheating projector lamp warning after 3 hrs use; moved to Under Maintenance."],
      ["BRW-2026-0034", 48, 13, "Arduino Sensor Telemetry Field Test", "2026-09-06", 'Returned', null, 3, "2026-09-02 09:00:00", 1, "2026-09-02 09:20:00", 3, "2026-09-02 09:30:00", "Good", 3, "2026-09-06 16:00:00", "Damaged", 0, "Ultrasonic module burned out and relay missing."],
      ["BRW-2026-0035", 10, 5, "Faculty Accreditation Pre-Visit", "2026-03-21", 'Returned', null, 3, "2026-03-18 08:30:00", 2, "2026-03-18 09:00:00", 3, "2026-03-18 09:15:00", "Good", 3, "2026-03-21 16:10:00", "Fair", 1, "Minor chassis scuff on lid; screen and keyboard fully functional."]
    ];
    for (const txRow of seedTxRows) {
      insertTx.run(...txRow);
    }

    const insertUpdate = db.prepare('INSERT INTO property_updates (property_id, field_name, old_value, new_value, remarks, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const seedUpdates: any[][] = [[21,"location_id","3","5","Transferred Dell OptiPlex #1 from Custodian Stockroom to IT Lab 1",3,"2025-07-02 09:10:00"],[21,"assigned_personnel","Engr. Hakim Pangandaman","Yusoph Ampuan","Handed over custody to IT Lab 1 OIC",3,"2025-07-02 09:11:00"],[22,"location_id","3","5","Deployed Dell OptiPlex #2 to IT Lab 1 Workstation Row B",3,"2025-07-03 10:15:00"],[29,"location_id","6","3","Pulled out HP ProDesk #1 to Stockroom prior to condemnation",3,"2026-01-12 11:00:00"],[33,"location_id","5","7","Relocated ASUS ExpertCenter #1 to CS Research & AI Lab",1,"2026-02-05 14:20:00"],[33,"assigned_personnel","Yusoph Ampuan","Dr. Norhanie Dimaampao","Assigned to AI Lab thesis supervision team",1,"2026-02-05 14:22:00"],[37,"location_id","3","8","Installed MikroTik RB4011 #1 into Network Lab Rack A",6,"2025-08-14 13:05:00"],[38,"location_id","3","8","Installed MikroTik RB4011 #2 into Network Lab Rack B",6,"2025-08-14 13:20:00"],[52,"location_id","3","5","Moved Ergonomic Mesh Chair Set #1 to IT Lab 1",4,"2025-09-01 08:40:00"],[53,"location_id","5","10","Relocated Ergonomic Mesh Chair Set #2 to Faculty Room A",4,"2026-03-10 15:00:00"],[53,"assigned_personnel","Yusoph Ampuan","Johairah Dimaporo","Transferred custody for Faculty Room A renovation",4,"2026-03-10 15:02:00"],[56,"location_id","3","1","Installed Epson EcoTank #1 at CICS Dean Office",3,"2025-06-20 09:00:00"],[57,"location_id","1","4","Relocated Epson EcoTank #2 to Admin & Records Office",4,"2026-04-08 10:30:00"],[58,"location_id","4","10","Moved HP LaserJet #1 to Faculty Room A",3,"2026-05-19 14:10:00"],[59,"location_id","3","11","Assigned HP LaserJet #2 to Faculty Room B (IT)",3,"2026-06-11 09:45:00"],[60,"location_id","3","7","Deployed APC Back-UPS #1 to CS Research & AI Lab server",3,"2026-07-14 11:20:00"],[61,"location_id","7","8","Reassigned APC Back-UPS #2 from AI Lab to Network Lab",6,"2026-08-19 16:00:00"],[47,"location_id","3","9","Transferred Arduino Mega Kit #2 to IoT & Embedded Systems Lab",9,"2026-09-22 10:10:00"],[4,"property_condition","Good","Damaged","Reported by Engr. Jalaludin Macaumbos: Swollen battery & missing charger. Resolution: Pending replacement.",3,"2026-05-16 10:05:00"],[14,"property_status","Borrowed","Under Maintenance","Reported by Al-Rashid Usman: Projector thermal shutdown. Resolution: Queued for lamp servicing.",3,"2026-07-09 17:45:00"],[24,"property_condition","Good","Needs Repair","Reported by Yusoph Ampuan: Dell OptiPlex #4 motherboard failing POST. Resolution: Under diagnostics.",5,"2026-08-03 11:20:00"],[36,"property_status","Available","Under Maintenance","Reported by Khalid Bansuan: Cisco Catalyst Port 13-16 no link LED. Resolution: RMA queued.",6,"2026-09-12 14:15:00"],[48,"property_condition","Good","Damaged","Reported by Mohammad Amer Macaraya: Burned ultrasonic sensor & missing relay. Resolution: Parts requested.",3,"2026-09-06 16:05:00"],[58,"property_status","Available","Under Maintenance","Reported by Johairah Dimaporo: HP LaserJet feed jam sensor error. Resolution: Awaiting roller kit.",4,"2026-10-14 09:30:00"],[15,"property_status","Available","Missing","Reported by Sittie Aisah Alonto: Epson EB-X51 #5 missing from Room 302. Resolution: Under investigation.",1,"2026-11-18 16:40:00"],[43,"property_status","Available","Missing","Reported by Engr. Hakim Pangandaman: Fluke MicroScanner2 #2 unaccounted for. Resolution: Open incident.",3,"2026-11-24 17:10:00"],[65,"property_status","Available","Missing","Reported by Dr. Norhanie Dimaampao: Wacom Intuos Pro #2 missing from Innovation Hub. Resolution: Checking log.",2,"2026-11-29 15:25:00"]];
    for (const u of seedUpdates) {
      insertUpdate.run(...u);
    }

    const insertScan = db.prepare('INSERT INTO scan_logs (scanned_code, scan_method, module, property_id, scanned_by, is_successful, scanned_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const seedScans: any[][] = [["CICS-2026-0001","QR","Property Monitoring",1,3,1,"2026-11-20 09:18:00"],["CICS-2026-0002","QR","Borrowing & Returning",2,3,1,"2026-11-22 10:38:00"],["BC-2026-0003","Barcode","Borrowing & Returning",3,4,1,"2026-12-01 09:12:00"],["CICS-PRP-0004","Manual","Property Monitoring",4,3,1,"2026-10-15 11:05:00"],["CICS-2026-0005","QR","Property Management",5,3,1,"2026-11-02 14:20:00"],["CICS-2026-0011","QR","Borrowing & Returning",11,4,1,"2026-11-25 13:58:00"],["BC-2026-0014","Manual","Property Monitoring",14,3,1,"2026-07-09 17:38:00"],["CICS-PRP-0015","Manual","Property Monitoring",15,1,1,"2026-11-18 16:35:00"],["CICS-2026-0021","QR","Property Monitoring",21,5,1,"2026-11-04 08:50:00"],["CICS-2026-0024","QR","Property Monitoring",24,5,1,"2026-08-03 11:15:00"],["CICS-2026-0033","QR","Property Management",33,8,1,"2026-10-21 10:40:00"],["BC-2026-0036","Manual","Property Monitoring",36,6,1,"2026-09-12 14:10:00"],["CICS-2026-0042","QR","Borrowing & Returning",42,3,1,"2026-12-03 11:08:00"],["CICS-2026-0044","QR","Borrowing & Returning",44,4,1,"2026-12-04 14:12:00"],["CICS-PRP-0048","Manual","Borrowing & Returning",48,3,1,"2026-09-06 15:55:00"],["CICS-2026-0056","QR","Property Monitoring",56,7,1,"2026-11-11 09:30:00"],["BC-2026-0058","Barcode","Property Monitoring",58,4,1,"2026-10-14 09:25:00"],["CICS-2026-0064","QR","Borrowing & Returning",64,3,1,"2026-12-04 15:38:00"],["CICS-2026-9999","Manual","Property Monitoring",null,7,0,"2026-11-28 11:12:00"],["UNREADABLE-TAG-02","QR","Property Monitoring",null,5,0,"2026-12-01 13:44:00"]];
    for (const s of seedScans) {
      insertScan.run(...s);
    }

    const insertAudit = db.prepare('INSERT INTO audit_logs (user_id, username, action, entity_type, entity_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const seedAudits: Array<[number, string, string, string, number, string, string, number]> = [[1,"admin","LOGIN_OK","users",1,"College Dean signed in from Dean Office LAN","192.168.10.10",4],[3,"custodian","BORROW_RELEASE","borrow_transactions",7,"Released CICS-PRP-0013 (BRW-2026-0007) to Al-Rashid Usman","192.168.10.15",3],[3,"custodian","BORROW_RELEASE","borrow_transactions",8,"Released CICS-PRP-0044 (BRW-2026-0008) to Mohammad Amer Macaraya","192.168.10.15",2],[4,"adminstaff1","BORROW_RELEASE","borrow_transactions",9,"Released CICS-PRP-0064 (BRW-2026-0009) to Prof. Marites Villanueva","192.168.10.18",1],[2,"asstdean","UPDATE_PROPERTY","properties",65,"Flagged CICS-PRP-0065 Missing from Innovation Hub; investigation open","192.168.10.11",1],[3,"custodian","UPDATE_PROPERTY","properties",43,"Flagged CICS-PRP-0043 Missing after Annex wiring audit","192.168.10.15",5],[1,"admin","UPDATE_PROPERTY","properties",15,"Flagged CICS-PRP-0015 Missing from Lecture Room 302","192.168.10.10",6],[3,"custodian","RETURN_PROPERTY","borrow_transactions",32,"Returned CICS-PRP-0004 (BRW-2026-0032) Damaged -> Under Maintenance","192.168.10.15",9],[3,"custodian","RETURN_PROPERTY","borrow_transactions",33,"Returned CICS-PRP-0014 (BRW-2026-0033) Needs Repair -> Under Maintenance","192.168.10.15",7],[1,"admin","BORROW_REJECT","borrow_transactions",15,"Rejected BRW-2026-0015: Equipment Unavailable (Under Maintenance)","192.168.10.10",8]];
    for (const [uid, uname, action, etype, eid, details, ip, dAgo] of seedAudits) {
      insertAudit.run(uid, uname, action, etype, eid, details, ip, daysAgo(dAgo));
    }
  }

  return db;
}

export async function initDatabase(): Promise<'mysql' | 'sqlite'> {
  const host = process.env.DB_HOST?.trim();
  const useMysql = Boolean(host) && process.env.DB_DRIVER !== 'sqlite';

  if (useMysql) {
    try {
      const pool = mysql.createPool({
        host,
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'cics_inventory',
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        dateStrings: true,
      });
      await pool.query('SELECT 1');
      mysqlPool = pool;
      activeMode = 'mysql';
      console.log(`[DB] Connected to MySQL (${host}:${process.env.DB_PORT || 3306}/${process.env.DB_NAME || 'cics_inventory'})`);
      return 'mysql';
    } catch (err: any) {
      console.warn(`[DB] MySQL connection unavailable (${err?.code || err?.message}). Falling back to local embedded SQLite store.`);
    }
  }

  sqliteDb = await initSqliteFallback();
  activeMode = 'sqlite';
  console.log('[DB] Using embedded SQLite preview database (data/cics_preview.db)');
  return 'sqlite';
}

export function getDbMode(): 'mysql' | 'sqlite' {
  return activeMode;
}

function createSqliteExecutor(db: SqliteDatabaseSync): DbExecutor {
  return {
    async query<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T[]> {
      const stmt = db.prepare(sql);
      return stmt.all(...params) as T[];
    },
    async queryOne<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T | null> {
      const stmt = db.prepare(sql);
      const row = stmt.get(...params) as T | undefined;
      return row ?? null;
    },
    async execute(sql: string, params: any[] = []): Promise<QueryResultMeta> {
      const stmt = db.prepare(sql);
      const res = stmt.run(...params);
      return {
        insertId: Number(res.lastInsertRowid || 0),
        affectedRows: Number(res.changes || 0),
      };
    },
  };
}

function createMysqlExecutor(conn: mysql.Pool | mysql.PoolConnection): DbExecutor {
  return {
    async query<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T[]> {
      const [rows] = await conn.query(sql, params);
      return rows as T[];
    },
    async queryOne<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T | null> {
      const [rows] = await conn.query(sql, params);
      const arr = rows as T[];
      return arr.length > 0 ? arr[0] : null;
    },
    async execute(sql: string, params: any[] = []): Promise<QueryResultMeta> {
      const [result] = await conn.execute(sql, params);
      const header = result as mysql.ResultSetHeader;
      return {
        insertId: Number(header.insertId || 0),
        affectedRows: Number(header.affectedRows || 0),
      };
    },
  };
}

export const db: DbExecutor = {
  query<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T[]> {
    if (activeMode === 'mysql' && mysqlPool) {
      return createMysqlExecutor(mysqlPool).query<T>(sql, params);
    }
    if (!sqliteDb) throw new Error('Database not initialized');
    return createSqliteExecutor(sqliteDb).query<T>(sql, params);
  },
  queryOne<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T | null> {
    if (activeMode === 'mysql' && mysqlPool) {
      return createMysqlExecutor(mysqlPool).queryOne<T>(sql, params);
    }
    if (!sqliteDb) throw new Error('Database not initialized');
    return createSqliteExecutor(sqliteDb).queryOne<T>(sql, params);
  },
  execute(sql: string, params: any[] = []): Promise<QueryResultMeta> {
    if (activeMode === 'mysql' && mysqlPool) {
      return createMysqlExecutor(mysqlPool).execute(sql, params);
    }
    if (!sqliteDb) throw new Error('Database not initialized');
    return createSqliteExecutor(sqliteDb).execute(sql, params);
  },
};

export async function withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  if (activeMode === 'mysql' && mysqlPool) {
    const conn = await mysqlPool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(createMysqlExecutor(conn));
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  if (!sqliteDb) throw new Error('Database not initialized');
  sqliteDb.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn(createSqliteExecutor(sqliteDb));
    sqliteDb.exec('COMMIT');
    return result;
  } catch (err) {
    sqliteDb.exec('ROLLBACK');
    throw err;
  }
}
