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
