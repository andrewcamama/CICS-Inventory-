import React, { useEffect, useState } from 'react';
import { Database, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface TableOverview {
  name: string;
  purpose: string;
  count: number;
}

interface AboutInfo {
  db_mode: 'mysql' | 'sqlite';
  db_engine_label: string;
  database_name: string;
  tables: TableOverview[];
}

export function AboutSystemPage({ embedded = false }: { embedded?: boolean }) {
  const [info, setInfo] = useState<AboutInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<AboutInfo>('/api/admin/about-info')
      .then((data) => setInfo(data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6 max-w-4xl">
      {!embedded && (
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">About This System</h2>
          <p className="text-sm text-slate-600 mt-1">
            A plain-language guide to how the CICS Inventory &amp; Asset Tracking System stores records,
            protects passwords, and controls user access.
          </p>
        </div>
      )}

      {/* 1. Where Data Is Stored */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">1. Where Data Is Stored</h3>
            <p className="text-xs text-slate-500">
              Active storage:{' '}
              <span className="font-medium text-slate-700">
                {loading ? 'Checking database...' : info?.db_engine_label || 'Relational SQL Database'}
              </span>{' '}
              {info?.database_name ? (
                <span className="font-mono text-slate-600">({info.database_name})</span>
              ) : null}
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-700 leading-relaxed">
          All inventory records, user accounts, QR labels, and borrowing transactions are saved in a
          structured relational database inside the college’s local server. On the CICS office network
          (XAMPP), it runs on a <strong>MySQL / MariaDB</strong> database named{' '}
          <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">cics_inventory</code>. When
          previewed offline without a MySQL server running, it safely falls back to a local database file
          named <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">data/cics_preview.db</code>.
        </p>

        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                <th className="py-2.5 px-4">Table Name</th>
                <th className="py-2.5 px-4">What It Holds</th>
                <th className="py-2.5 px-4 text-right">Current Records</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td className="py-4 px-4 text-slate-500 text-xs" colSpan={3}>
                    Loading table summary...
                  </td>
                </tr>
              ) : (
                (info?.tables || []).map((t) => (
                  <tr key={t.name}>
                    <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900">
                      {t.name}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">{t.purpose}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                      {t.count}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. How Passwords Are Protected */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <h3 className="font-display text-base font-bold text-slate-900">
            2. How Passwords Are Protected
          </h3>
        </div>

        <p className="text-sm text-slate-700 leading-relaxed">
          Passwords are <strong>never saved as plain, readable text</strong> anywhere in the database or in
          exported CSV files. Whenever a user account is created or a password is reset, the server scrambles
          the password using a strong one-way cryptographic formula called <strong>scrypt</strong> combined
          with a unique random salt for every account.
        </p>
        <p className="text-sm text-slate-700 leading-relaxed">
          When someone logs in, the server scrambles what they typed and checks if it matches the stored
          hash using a safe comparison method. If someone enters the wrong password 5 times in a row, the
          account automatically locks for 15 minutes to prevent guessing attacks. Once signed in, the user
          receives a digitally signed session token that expires after 8 hours.
        </p>
      </section>

      {/* 3. How Roles Control Access */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <h3 className="font-display text-base font-bold text-slate-900">
            3. How User Roles Control Access
          </h3>
        </div>

        <p className="text-sm text-slate-700 leading-relaxed">
          Every person who logs in belongs to one of three roles. Both the navigation menu and the backend
          server verify the user’s role before allowing any action:
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-1.5">
            <div className="font-display text-sm font-bold text-slate-900">Admin</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Full access to the entire system. Can manage user accounts, import/export CSV files, manage
              categories and locations, review audit logs, and perform all inventory and borrowing tasks.
            </p>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-1.5">
            <div className="font-display text-sm font-bold text-slate-900">Property Custodian</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Manages CICS equipment records—adding, editing, deleting items, generating QR labels,
              monitoring scans, approving and releasing borrowed items, and recording returns.
            </p>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-1.5">
            <div className="font-display text-sm font-bold text-slate-900">Office Staff</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Read-only operational access. Can check the Dashboard summary, scan or search items under
              Property Monitoring, and view Inventory Reports—without changing users or deleting assets.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
