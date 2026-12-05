import { Router } from 'express';
import QRCode from 'qrcode';
import { db, getDbMode, toSqlDateTime, withTransaction } from '../db.ts';
import type { DbExecutor } from '../db.ts';
import { hashPassword, writeAuditLog } from '../auth.ts';
import type { UserRole } from '../auth.ts';
import { authenticate, getClientIp, requireRole } from '../middleware.ts';

const router = Router();

router.use(authenticate, requireRole('admin'));

async function countActiveAdmins(executor: DbExecutor = db): Promise<number> {
  const row = await executor.queryOne<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1"
  );
  return Number(row?.cnt || 0);
}

async function countAllAdmins(executor: DbExecutor = db): Promise<number> {
  const row = await executor.queryOne<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'"
  );
  return Number(row?.cnt || 0);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  // Prevent formula injection when opened in Excel / Google Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function parseCsvText(csvText: string): string[][] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

router.get('/users', async (_req, res) => {
  try {
    const users = await db.query(
      `SELECT user_id, username, full_name, email, role, is_active, failed_logins, locked_until, last_login_at, created_at
       FROM users ORDER BY user_id ASC`
    );
    res.json({ users });
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Failed to load users.' });
  }
});

router.post('/users', async (req, res) => {
  try {
    const b = req.body || {};
    const username = typeof b.username === 'string' ? b.username.trim() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    const fullName = typeof b.full_name === 'string' ? b.full_name.trim() : '';
    const email = typeof b.email === 'string' && b.email.trim() ? b.email.trim() : null;
    const role: UserRole = ['admin', 'property_custodian', 'staff'].includes(b.role) ? b.role : 'staff';

    if (!username || username.length < 3) {
      res.status(400).json({ error: 'Username must be at least 3 characters.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (!fullName) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }

    const existing = await db.queryOne('SELECT user_id FROM users WHERE username = ?', [username]);
    if (existing) {
      res.status(409).json({ error: `Username "${username}" already exists.` });
      return;
    }

    const hash = hashPassword(password);
    const nowStr = toSqlDateTime(new Date());
    const result = await db.execute(
      `INSERT INTO users (username, password_hash, full_name, email, role, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      [username, hash, fullName, email, role, nowStr, nowStr]
    );

    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'USER_MANAGE',
      entityType: 'users',
      entityId: result.insertId,
      details: `Created user ${username} (${role})`,
      ipAddress: getClientIp(req),
    });

    const created = await db.queryOne(
      'SELECT user_id, username, full_name, email, role, is_active, created_at FROM users WHERE user_id = ?',
      [result.insertId]
    );
    res.status(201).json({ user: created });
  } catch (err) {
    console.error('Create user error:', err);
    res.status(500).json({ error: 'Failed to create user.' });
  }
});

router.put('/users/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const target = await db.queryOne<{
      user_id: number;
      username: string;
      full_name: string;
      email: string | null;
      role: UserRole;
      is_active: number;
    }>('SELECT user_id, username, full_name, email, role, is_active FROM users WHERE user_id = ?', [id]);

    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const b = req.body || {};
    const username = typeof b.username === 'string' ? b.username.trim() : target.username;
    const fullName = typeof b.full_name === 'string' ? b.full_name.trim() : target.full_name;
    const email = b.email !== undefined ? (typeof b.email === 'string' && b.email.trim() ? b.email.trim() : null) : target.email;
    const role: UserRole = ['admin', 'property_custodian', 'staff'].includes(b.role) ? b.role : target.role;

    if (!username || username.length < 3) {
      res.status(400).json({ error: 'Username must be at least 3 characters.' });
      return;
    }
    if (!fullName) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }

    const duplicate = await db.queryOne('SELECT user_id FROM users WHERE username = ? AND user_id != ?', [username, id]);
    if (duplicate) {
      res.status(409).json({ error: `Username "${username}" is already taken.` });
      return;
    }

    if (target.role === 'admin' && role !== 'admin') {
      const totalAdmins = await countAllAdmins();
      const activeAdmins = await countActiveAdmins();
      if (totalAdmins <= 1 || (target.is_active === 1 && activeAdmins <= 1)) {
        res.status(400).json({ error: 'Cannot change role of the last remaining Admin account.' });
        return;
      }
    }

    const nowStr = toSqlDateTime(new Date());
    await db.execute(
      `UPDATE users SET full_name = ?, username = ?, email = ?, role = ?, updated_at = ? WHERE user_id = ?`,
      [fullName, username, email, role, nowStr, id]
    );

    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'USER_UPDATE',
      entityType: 'users',
      entityId: id,
      details: `Updated user ${username} (${fullName}, role: ${role})`,
      ipAddress: getClientIp(req),
    });

    const updated = await db.queryOne(
      'SELECT user_id, username, full_name, email, role, is_active, failed_logins, locked_until, last_login_at, created_at FROM users WHERE user_id = ?',
      [id]
    );
    res.json({ user: updated });
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Failed to update user.' });
  }
});

router.patch('/users/:id/status', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (id === req.user!.user_id) {
      res.status(400).json({ error: 'You cannot deactivate your own active admin account.' });
      return;
    }

    const target = await db.queryOne<{ user_id: number; username: string; role: UserRole; is_active: number }>(
      'SELECT user_id, username, role, is_active FROM users WHERE user_id = ?',
      [id]
    );
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const isActive = req.body?.is_active ? 1 : 0;
    if (isActive === 0 && target.role === 'admin' && target.is_active === 1) {
      const activeAdmins = await countActiveAdmins();
      if (activeAdmins <= 1) {
        res.status(400).json({ error: 'Cannot deactivate the last remaining active Admin.' });
        return;
      }
    }

    const nowStr = toSqlDateTime(new Date());
    await db.execute(
      'UPDATE users SET is_active = ?, updated_at = ? WHERE user_id = ?',
      [isActive, nowStr, id]
    );

    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'USER_MANAGE',
      entityType: 'users',
      entityId: id,
      details: `${isActive ? 'Activated' : 'Deactivated'} user ${target.username}`,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, is_active: isActive });
  } catch (err) {
    console.error('Toggle user status error:', err);
    res.status(500).json({ error: 'Failed to update user status.' });
  }
});

router.delete('/users/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (id === req.user!.user_id) {
      res.status(400).json({ error: 'You cannot delete your own active account.' });
      return;
    }

    const target = await db.queryOne<{ user_id: number; username: string; full_name: string; role: UserRole; is_active: number }>(
      'SELECT user_id, username, full_name, role, is_active FROM users WHERE user_id = ?',
      [id]
    );
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (target.role === 'admin') {
      const totalAdmins = await countAllAdmins();
      const activeAdmins = await countActiveAdmins();
      if (totalAdmins <= 1 || (Number(target.is_active) === 1 && activeAdmins <= 1)) {
        res.status(400).json({ error: 'Cannot delete the last remaining Admin account.' });
        return;
      }
    }

    await db.execute('DELETE FROM users WHERE user_id = ?', [id]);

    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'USER_DELETE',
      entityType: 'users',
      entityId: id,
      details: `Deleted user ${target.username} (${target.full_name})`,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Failed to delete user.' });
  }
});

router.post('/users/:id/reset-password', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (!newPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }

    const hash = hashPassword(newPassword);
    const nowStr = toSqlDateTime(new Date());
    const result = await db.execute(
      'UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE user_id = ?',
      [hash, nowStr, id]
    );
    if (result.affectedRows === 0) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'USER_MANAGE',
      entityType: 'users',
      entityId: id,
      details: `Reset password and cleared lockouts for user ID ${id}`,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

router.post('/users/:id/unlock', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    await db.execute(
      'UPDATE users SET failed_logins = 0, locked_until = NULL, updated_at = ? WHERE user_id = ?',
      [toSqlDateTime(new Date()), id]
    );
    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'USER_MANAGE',
      entityType: 'users',
      entityId: id,
      details: `Unlocked user ID ${id}`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Unlock user error:', err);
    res.status(500).json({ error: 'Failed to unlock user.' });
  }
});

// Categories
router.get('/categories', async (_req, res) => {
  const rows = await db.query(
    `SELECT c.*, COUNT(p.property_id) AS property_count
     FROM categories c
     LEFT JOIN properties p ON p.category_id = c.category_id
     GROUP BY c.category_id
     ORDER BY c.category_name ASC`
  );
  res.json({ categories: rows });
});

router.post('/categories', async (req, res) => {
  try {
    const name = typeof req.body?.category_name === 'string' ? req.body.category_name.trim() : '';
    const desc = typeof req.body?.description === 'string' ? req.body.description.trim() : null;
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const existing = await db.queryOne('SELECT category_id FROM categories WHERE category_name = ?', [name]);
    if (existing) {
      res.status(409).json({ error: `Category "${name}" already exists.` });
      return;
    }
    const r = await db.execute(
      'INSERT INTO categories (category_name, description, created_at) VALUES (?, ?, ?)',
      [name, desc, toSqlDateTime(new Date())]
    );
    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'CATEGORY_MANAGE',
      entityType: 'categories',
      entityId: r.insertId,
      details: `Created category ${name}`,
      ipAddress: getClientIp(req),
    });
    const created = await db.queryOne('SELECT * FROM categories WHERE category_id = ?', [r.insertId]);
    res.status(201).json({ category: created });
  } catch (err) {
    console.error('Create category error:', err);
    res.status(500).json({ error: 'Failed to create category.' });
  }
});

router.delete('/categories/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const inUse = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM properties WHERE category_id = ?', [id]);
    if (Number(inUse?.cnt || 0) > 0) {
      res.status(409).json({ error: 'Cannot delete a category that still has assigned properties.' });
      return;
    }
    await db.execute('DELETE FROM categories WHERE category_id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete category error:', err);
    res.status(500).json({ error: 'Failed to delete category.' });
  }
});

// Locations
router.get('/locations', async (_req, res) => {
  const rows = await db.query(
    `SELECT l.*, COUNT(p.property_id) AS property_count
     FROM locations l
     LEFT JOIN properties p ON p.location_id = l.location_id
     GROUP BY l.location_id
     ORDER BY l.location_name ASC`
  );
  res.json({ locations: rows });
});

router.post('/locations', async (req, res) => {
  try {
    const name = typeof req.body?.location_name === 'string' ? req.body.location_name.trim() : '';
    const building = typeof req.body?.building === 'string' && req.body.building.trim()
      ? req.body.building.trim()
      : 'CICS Building';
    const room = typeof req.body?.room_number === 'string' ? req.body.room_number.trim() : null;
    const desc = typeof req.body?.description === 'string' ? req.body.description.trim() : null;
    if (!name) {
      res.status(400).json({ error: 'Location name is required.' });
      return;
    }
    const existing = await db.queryOne('SELECT location_id FROM locations WHERE location_name = ?', [name]);
    if (existing) {
      res.status(409).json({ error: `Location "${name}" already exists.` });
      return;
    }
    const r = await db.execute(
      'INSERT INTO locations (location_name, building, room_number, description, created_at) VALUES (?, ?, ?, ?, ?)',
      [name, building, room, desc, toSqlDateTime(new Date())]
    );
    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'LOCATION_MANAGE',
      entityType: 'locations',
      entityId: r.insertId,
      details: `Created location ${name}`,
      ipAddress: getClientIp(req),
    });
    const created = await db.queryOne('SELECT * FROM locations WHERE location_id = ?', [r.insertId]);
    res.status(201).json({ location: created });
  } catch (err) {
    console.error('Create location error:', err);
    res.status(500).json({ error: 'Failed to create location.' });
  }
});

router.delete('/locations/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const inUse = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM properties WHERE location_id = ?', [id]);
    if (Number(inUse?.cnt || 0) > 0) {
      res.status(409).json({ error: 'Cannot delete a location that still has assigned properties.' });
      return;
    }
    await db.execute('DELETE FROM locations WHERE location_id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete location error:', err);
    res.status(500).json({ error: 'Failed to delete location.' });
  }
});

router.get('/audit-logs', async (_req, res) => {
  try {
    const auditLogs = await db.query(
      'SELECT * FROM audit_logs ORDER BY created_at DESC, audit_id DESC LIMIT 100'
    );
    const scanLogs = await db.query(
      `SELECT sl.*, p.property_code, p.property_name, u.username
       FROM scan_logs sl
       LEFT JOIN properties p ON p.property_id = sl.property_id
       LEFT JOIN users u ON u.user_id = sl.scanned_by
       ORDER BY sl.scanned_at DESC, sl.scan_id DESC LIMIT 100`
    );
    res.json({ audit_logs: auditLogs, scan_logs: scanLogs });
  } catch (err) {
    console.error('Audit logs error:', err);
    res.status(500).json({ error: 'Failed to load audit and scan logs.' });
  }
});

// CSV Exports (Users without passwords, Items with Barcode ID)
router.get('/export/users.csv', async (req, res) => {
  try {
    const users = await db.query<{
      user_id: number;
      full_name: string;
      username: string;
      email: string | null;
      role: UserRole;
      is_active: number;
      last_login_at: string | null;
      created_at: string;
    }>(
      'SELECT user_id, full_name, username, email, role, is_active, last_login_at, created_at FROM users ORDER BY user_id ASC'
    );

    const roleLabel = (role: string) =>
      role === 'admin' ? 'Admin' : role === 'property_custodian' ? 'Property Custodian' : 'Office Staff';

    const lines = [
      ['User ID', 'Full Name', 'Username', 'Email', 'Role', 'Status', 'Last Login', 'Created At']
        .map(csvCell)
        .join(','),
      ...users.map((u) =>
        [
          u.user_id,
          u.full_name,
          u.username,
          u.email || '',
          roleLabel(u.role),
          u.is_active ? 'Active' : 'Inactive',
          u.last_login_at || '',
          u.created_at || '',
        ]
          .map(csvCell)
          .join(',')
      ),
    ];

    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'EXPORT_USERS_CSV',
      entityType: 'users',
      details: `Exported ${users.length} users to CSV (passwords excluded)`,
      ipAddress: getClientIp(req),
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="cics_users_export.csv"');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (err) {
    console.error('Export users CSV error:', err);
    res.status(500).json({ error: 'Failed to export users CSV.' });
  }
});

router.get('/export/items.csv', async (req, res) => {
  try {
    const items = await db.query<Record<string, any>>(
      `SELECT p.property_code, COALESCE(q.barcode_value, '') AS barcode_value, p.property_name,
              c.category_name, COALESCE(p.brand, '') AS brand, COALESCE(p.model, '') AS model,
              COALESCE(p.serial_number, '') AS serial_number, p.property_condition, p.property_status,
              l.location_name, COALESCE(p.assigned_personnel, '') AS assigned_personnel,
              COALESCE(p.acquisition_date, '') AS acquisition_date, p.acquisition_cost,
              COALESCE(p.description, '') AS description
       FROM properties p
       INNER JOIN categories c ON c.category_id = p.category_id
       INNER JOIN locations l ON l.location_id = p.location_id
       LEFT JOIN qr_codes q ON q.property_id = p.property_id
       ORDER BY p.property_id ASC`
    );

    const headers = [
      'property_code',
      'barcode_id',
      'property_name',
      'category',
      'brand',
      'model',
      'serial_number',
      'condition',
      'status',
      'location',
      'assigned_personnel',
      'acquisition_date',
      'acquisition_cost',
      'description',
    ];

    const lines = [
      headers.map(csvCell).join(','),
      ...items.map((item) =>
        [
          item.property_code,
          item.barcode_value,
          item.property_name,
          item.category_name,
          item.brand,
          item.model,
          item.serial_number,
          item.property_condition,
          item.property_status,
          item.location_name,
          item.assigned_personnel,
          item.acquisition_date,
          item.acquisition_cost,
          item.description,
        ]
          .map(csvCell)
          .join(',')
      ),
    ];

    await writeAuditLog({
      userId: req.user!.user_id,
      username: req.user!.username,
      action: 'EXPORT_ITEMS_CSV',
      entityType: 'properties',
      details: `Exported ${items.length} inventory items to CSV`,
      ipAddress: getClientIp(req),
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="cics_items_export.csv"');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (err) {
    console.error('Export items CSV error:', err);
    res.status(500).json({ error: 'Failed to export items CSV.' });
  }
});

router.get('/import/items-template.csv', async (_req, res) => {
  try {
    const firstCat = await db.queryOne<{ category_name: string }>(
      'SELECT category_name FROM categories ORDER BY category_id ASC LIMIT 1'
    );
    const firstLoc = await db.queryOne<{ location_name: string }>(
      'SELECT location_name FROM locations ORDER BY location_id ASC LIMIT 1'
    );
    const catName = firstCat?.category_name || 'Laptops';
    const locName = firstLoc?.location_name || 'CICS Faculty Room';

    const headers = [
      'property_code',
      'barcode_id',
      'property_name',
      'category',
      'brand',
      'model',
      'serial_number',
      'condition',
      'status',
      'location',
      'assigned_personnel',
      'acquisition_date',
      'acquisition_cost',
      'description',
    ];
    const sample1 = [
      'CICS-PRP-9001',
      'BC-2026-9001',
      'Dell Latitude 5440 Laptop',
      catName,
      'Dell',
      'Latitude 5440',
      'SN-DELL-9001',
      'Good',
      'Available',
      locName,
      'Engr. Ramon Villanueva',
      '2026-02-15',
      '58500',
      'Faculty instruction laptop',
    ];
    const sample2 = [
      'CICS-PRP-9002',
      'BC-2026-9002',
      'Epson EB-X51 Multimedia Projector',
      catName,
      'Epson',
      'EB-X51',
      'SN-EPSON-9002',
      'Good',
      'Available',
      locName,
      'Property Custodian Office',
      '2026-03-01',
      '29500',
      'Portable lecture projector',
    ];

    const lines = [headers, sample1, sample2].map((row) => row.map(csvCell).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="cics_items_import_template.csv"');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (err) {
    console.error('Import template CSV error:', err);
    res.status(500).json({ error: 'Failed to generate CSV template.' });
  }
});

const IMPORT_VALID_CONDITIONS = ['Good', 'Fair', 'Needs Repair', 'Damaged', 'Condemned'] as const;
const IMPORT_VALID_STATUSES = ['Available', 'Borrowed', 'Under Maintenance', 'Missing', 'Disposed'] as const;

interface EvaluatedImportRow {
  row_number: number;
  property_code: string;
  barcode_value: string;
  property_name: string;
  category_name: string;
  category_id: number | null;
  brand: string | null;
  model: string | null;
  serial_number: string | null;
  property_condition: string;
  property_status: string;
  location_name: string;
  location_id: number | null;
  assigned_personnel: string | null;
  acquisition_date: string | null;
  acquisition_cost: number;
  description: string | null;
  import_state: 'ready' | 'skip_duplicate' | 'invalid';
  reason: string;
}

function normalizeHeader(h: string): string {
  return h
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-/]+/g, '_');
}

async function evaluateCsvImport(csvText: string): Promise<{
  summary: { total: number; ready: number; skipped_duplicates: number; invalid: number };
  rows: EvaluatedImportRow[];
  error?: string;
}> {
  const matrix = parseCsvText(csvText);
  if (matrix.length < 2) {
    return {
      summary: { total: 0, ready: 0, skipped_duplicates: 0, invalid: 0 },
      rows: [],
      error: 'CSV file must contain a header row and at least one data row.',
    };
  }

  const rawHeaders = matrix[0].map(normalizeHeader);
  const colIndex = (aliases: string[]) => rawHeaders.findIndex((h) => aliases.includes(h));

  const idxCode = colIndex(['property_code', 'property_id', 'prop_id']);
  const idxBarcode = colIndex(['barcode_id', 'barcode_value', 'barcode']);
  const idxName = colIndex(['property_name', 'name', 'item_name']);
  const idxCat = colIndex(['category', 'category_name']);
  const idxBrand = colIndex(['brand']);
  const idxModel = colIndex(['model']);
  const idxSerial = colIndex(['serial_number', 'serial_no', 'serial']);
  const idxCond = colIndex(['condition', 'property_condition']);
  const idxStatus = colIndex(['status', 'property_status']);
  const idxLoc = colIndex(['location', 'location_name']);
  const idxPers = colIndex(['assigned_personnel', 'personnel', 'assignee']);
  const idxDate = colIndex(['acquisition_date', 'date_acquired']);
  const idxCost = colIndex(['acquisition_cost', 'cost']);
  const idxDesc = colIndex(['description', 'remarks']);

  if (idxBarcode === -1 || idxName === -1 || idxCat === -1 || idxLoc === -1) {
    return {
      summary: { total: 0, ready: 0, skipped_duplicates: 0, invalid: 0 },
      rows: [],
      error:
        'Missing required CSV columns. Expected headers: barcode_id, property_name, category, and location (download the Sample Template to see exact headers).',
    };
  }

  const categories = await db.query<{ category_id: number; category_name: string }>(
    'SELECT category_id, category_name FROM categories'
  );
  const locations = await db.query<{ location_id: number; location_name: string }>(
    'SELECT location_id, location_name FROM locations'
  );
  const existingBarcodes = new Set(
    (await db.query<{ barcode_value: string | null }>('SELECT barcode_value FROM qr_codes WHERE barcode_value IS NOT NULL'))
      .map((r) => String(r.barcode_value).trim().toLowerCase())
      .filter(Boolean)
  );
  const existingPropCodes = new Set(
    (await db.query<{ property_code: string }>('SELECT property_code FROM properties'))
      .map((r) => String(r.property_code).trim().toUpperCase())
      .filter(Boolean)
  );

  // Determine next sequential property code fallback
  const propCountRow = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM properties');
  let autoSeq = Number(propCountRow?.cnt || 0) + 1;
  const nextAutoCode = () => {
    while (existingPropCodes.has(`CICS-PRP-${String(autoSeq).padStart(4, '0')}`)) {
      autoSeq++;
    }
    const code = `CICS-PRP-${String(autoSeq).padStart(4, '0')}`;
    autoSeq++;
    return code;
  };

  const catMap = new Map(categories.map((c) => [c.category_name.trim().toLowerCase(), c]));
  const locMap = new Map(locations.map((l) => [l.location_name.trim().toLowerCase(), l]));
  const seenBarcodesInFile = new Set<string>();
  const seenCodesInFile = new Set<string>();

  const evaluated: EvaluatedImportRow[] = [];
  const dataRows = matrix.slice(1, 501);

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i];
    const get = (idx: number) => (idx >= 0 && idx < r.length ? r[idx].replace(/^'/, '').trim() : '');

    const rawCode = get(idxCode).toUpperCase();
    const barcodeValue = get(idxBarcode);
    const propertyName = get(idxName);
    const rawCat = get(idxCat);
    const rawLoc = get(idxLoc);
    const brand = get(idxBrand) || null;
    const model = get(idxModel) || null;
    const serialNumber = get(idxSerial) || null;
    const rawCond = get(idxCond) || 'Good';
    const rawStatus = get(idxStatus) || 'Available';
    const assignedPersonnel = get(idxPers) || null;
    const acquisitionDate = get(idxDate) || null;
    const rawCost = get(idxCost);
    const acquisitionCost = rawCost ? Number(rawCost) : 0;
    const description = get(idxDesc) || null;

    const matchedCat = catMap.get(rawCat.toLowerCase());
    const matchedLoc = locMap.get(rawLoc.toLowerCase());
    const matchedCond =
      IMPORT_VALID_CONDITIONS.find((c) => c.toLowerCase() === rawCond.toLowerCase()) || '';
    const matchedStatus =
      IMPORT_VALID_STATUSES.find((s) => s.toLowerCase() === rawStatus.toLowerCase()) || '';

    const propertyCode = rawCode || nextAutoCode();

    let importState: 'ready' | 'skip_duplicate' | 'invalid' = 'ready';
    let reason = 'Ready to import';

    if (!barcodeValue) {
      importState = 'invalid';
      reason = 'Barcode ID is required';
    } else if (
      existingBarcodes.has(barcodeValue.toLowerCase()) ||
      seenBarcodesInFile.has(barcodeValue.toLowerCase())
    ) {
      importState = 'skip_duplicate';
      reason = `Duplicate Barcode ID (${barcodeValue}) — skipped`;
    } else if (
      existingPropCodes.has(propertyCode) ||
      seenCodesInFile.has(propertyCode)
    ) {
      importState = 'skip_duplicate';
      reason = `Duplicate Property ID (${propertyCode}) — skipped`;
    } else if (!propertyName) {
      importState = 'invalid';
      reason = 'Item name is required';
    } else if (!matchedCat) {
      importState = 'invalid';
      reason = `Unknown category "${rawCat || '(empty)'}"`;
    } else if (!matchedLoc) {
      importState = 'invalid';
      reason = `Unknown location "${rawLoc || '(empty)'}"`;
    } else if (!matchedCond) {
      importState = 'invalid';
      reason = `Invalid condition "${rawCond}"`;
    } else if (!matchedStatus) {
      importState = 'invalid';
      reason = `Invalid status "${rawStatus}"`;
    } else if (!Number.isFinite(acquisitionCost) || acquisitionCost < 0) {
      importState = 'invalid';
      reason = 'Acquisition cost must be a valid non-negative number';
    }

    if (barcodeValue) seenBarcodesInFile.add(barcodeValue.toLowerCase());
    seenCodesInFile.add(propertyCode);

    evaluated.push({
      row_number: i + 2,
      property_code: propertyCode,
      barcode_value: barcodeValue,
      property_name: propertyName,
      category_name: matchedCat?.category_name || rawCat,
      category_id: matchedCat?.category_id || null,
      brand,
      model,
      serial_number: serialNumber,
      property_condition: matchedCond || rawCond,
      property_status: matchedStatus || rawStatus,
      location_name: matchedLoc?.location_name || rawLoc,
      location_id: matchedLoc?.location_id || null,
      assigned_personnel: assignedPersonnel,
      acquisition_date: acquisitionDate,
      acquisition_cost: Number.isFinite(acquisitionCost) ? acquisitionCost : 0,
      description,
      import_state: importState,
      reason,
    });
  }

  return {
    summary: {
      total: evaluated.length,
      ready: evaluated.filter((x) => x.import_state === 'ready').length,
      skipped_duplicates: evaluated.filter((x) => x.import_state === 'skip_duplicate').length,
      invalid: evaluated.filter((x) => x.import_state === 'invalid').length,
    },
    rows: evaluated,
  };
}

router.post('/import/items-preview', async (req, res) => {
  try {
    const csvText = typeof req.body?.csv_text === 'string' ? req.body.csv_text : '';
    if (!csvText.trim()) {
      res.status(400).json({ error: 'Please select a non-empty CSV file.' });
      return;
    }
    const result = await evaluateCsvImport(csvText);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  } catch (err) {
    console.error('CSV preview error:', err);
    res.status(500).json({ error: 'Failed to parse CSV file.' });
  }
});

router.post('/import/items-commit', async (req, res) => {
  try {
    const csvText = typeof req.body?.csv_text === 'string' ? req.body.csv_text : '';
    if (!csvText.trim()) {
      res.status(400).json({ error: 'Please upload a valid CSV file.' });
      return;
    }
    const evaluated = await evaluateCsvImport(csvText);
    if (evaluated.error) {
      res.status(400).json({ error: evaluated.error });
      return;
    }

    const readyRows = evaluated.rows.filter((r) => r.import_state === 'ready');
    if (readyRows.length === 0) {
      res.status(400).json({
        error: 'No valid new items to import. Duplicates and invalid rows were skipped.',
      });
      return;
    }

    const qrList = await Promise.all(
      readyRows.map((row) =>
        QRCode.toDataURL(row.property_code, {
          width: 320,
          margin: 2,
          color: { dark: '#0F172A', light: '#FFFFFF' },
          errorCorrectionLevel: 'M',
        })
      )
    );

    const nowStr = toSqlDateTime(new Date());
    await withTransaction(async (tx) => {
      for (let i = 0; i < readyRows.length; i++) {
        const row = readyRows[i];
        const insertRes = await tx.execute(
          `INSERT INTO properties (
            property_code, property_name, description, category_id, brand, model,
            serial_number, acquisition_date, acquisition_cost, location_id,
            assigned_personnel, property_condition, property_status, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            row.property_code,
            row.property_name,
            row.description,
            row.category_id,
            row.brand,
            row.model,
            row.serial_number,
            row.acquisition_date,
            row.acquisition_cost,
            row.location_id,
            row.assigned_personnel,
            row.property_condition,
            row.property_status,
            req.user!.user_id,
            nowStr,
            nowStr,
          ]
        );

        await tx.execute(
          `INSERT INTO qr_codes (property_id, qr_value, barcode_value, qr_image_data, generated_by, generated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [insertRes.insertId, row.property_code, row.barcode_value, qrList[i], req.user!.user_id, nowStr]
        );
      }

      await writeAuditLog(
        {
          userId: req.user!.user_id,
          username: req.user!.username,
          action: 'IMPORT_ITEMS',
          entityType: 'properties',
          details: `Imported ${readyRows.length} items from CSV (skipped ${evaluated.summary.skipped_duplicates} duplicates, ${evaluated.summary.invalid} invalid)`,
          ipAddress: getClientIp(req),
        },
        tx
      );
    });

    res.status(201).json({
      imported_count: readyRows.length,
      skipped_count: evaluated.summary.skipped_duplicates,
      invalid_count: evaluated.summary.invalid,
    });
  } catch (err) {
    console.error('CSV commit error:', err);
    res.status(500).json({ error: 'Failed to import CSV items.' });
  }
});

// Plain-language About This System metadata
router.get('/about-info', async (_req, res) => {
  try {
    const mode = getDbMode();
    const counts = await Promise.all([
      db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users'),
      db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM properties'),
      db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM qr_codes'),
      db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM categories'),
      db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM locations'),
      db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM borrow_transactions'),
      db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM audit_logs'),
    ]);

    res.json({
      db_mode: mode,
      db_engine_label:
        mode === 'mysql'
          ? 'MySQL / MariaDB Server (XAMPP LAN Database)'
          : 'Embedded SQLite Database (data/cics_preview.db)',
      database_name: mode === 'mysql' ? process.env.DB_NAME || 'cics_inventory' : 'cics_preview.db',
      tables: [
        { name: 'users', purpose: 'Stores staff accounts, roles, and protected password hashes', count: Number(counts[0]?.cnt || 0) },
        { name: 'properties', purpose: 'Stores every CICS equipment item, serial number, condition, and status', count: Number(counts[1]?.cnt || 0) },
        { name: 'qr_codes', purpose: 'Stores each item’s unique Barcode ID and generated QR code image', count: Number(counts[2]?.cnt || 0) },
        { name: 'categories', purpose: 'Groups items into types such as Laptops, Projectors, and Chairs', count: Number(counts[3]?.cnt || 0) },
        { name: 'locations', purpose: 'Tracks rooms, laboratories, and offices inside the CICS building', count: Number(counts[4]?.cnt || 0) },
        { name: 'borrow_transactions', purpose: 'Records equipment requests, releases, due dates, and returns', count: Number(counts[5]?.cnt || 0) },
        { name: 'audit_logs', purpose: 'Keeps a permanent activity trail of logins, edits, deletes, and imports', count: Number(counts[6]?.cnt || 0) },
      ],
    });
  } catch (err) {
    console.error('About info error:', err);
    res.status(500).json({ error: 'Failed to load system storage overview.' });
  }
});

export default router;
