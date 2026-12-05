import React, { useRef, useState } from 'react';
import {
  Download,
  Upload,
  FileSpreadsheet,
  Users,
  Package,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';

interface PreviewRow {
  row_number: number;
  property_code: string;
  barcode_value: string;
  property_name: string;
  category_name: string;
  location_name: string;
  property_condition: string;
  property_status: string;
  import_state: 'ready' | 'skip_duplicate' | 'invalid';
  reason: string;
}

interface PreviewResult {
  summary: {
    total: number;
    ready: number;
    skipped_duplicates: number;
    invalid: number;
  };
  rows: PreviewRow[];
}

export function ImportExportPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyExport, setBusyExport] = useState<string | null>(null);

  const [selectedFileName, setSelectedFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);

  async function handleExport(type: 'users' | 'items' | 'template') {
    setBanner(null);
    setBusyExport(type);
    try {
      if (type === 'users') {
        await downloadAuthenticatedFile('/api/admin/export/users.csv', 'cics_users_export.csv');
        setBanner({ type: 'success', text: 'Users CSV downloaded (passwords excluded).' });
      } else if (type === 'items') {
        await downloadAuthenticatedFile('/api/admin/export/items.csv', 'cics_items_export.csv');
        setBanner({ type: 'success', text: 'Items CSV downloaded.' });
      } else {
        await downloadAuthenticatedFile(
          '/api/admin/import/items-template.csv',
          'cics_items_import_template.csv'
        );
        setBanner({ type: 'success', text: 'Sample CSV template downloaded.' });
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Download failed.' });
    } finally {
      setBusyExport(null);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBanner(null);
    setPreview(null);
    setSelectedFileName(file.name);
    setLoadingPreview(true);

    try {
      const text = await file.text();
      setCsvText(text);
      const result = await apiRequest<PreviewResult>('/api/admin/import/items-preview', {
        method: 'POST',
        body: JSON.stringify({ csv_text: text }),
      });
      setPreview(result);
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Could not read CSV file.' });
      setCsvText('');
    } finally {
      setLoadingPreview(false);
    }
  }

  function resetImport() {
    setSelectedFileName('');
    setCsvText('');
    setPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  async function handleCommitImport() {
    if (!csvText || !preview || preview.summary.ready === 0) return;
    setBanner(null);
    setCommitting(true);
    try {
      const result = await apiRequest<{
        imported_count: number;
        skipped_count: number;
        invalid_count: number;
      }>('/api/admin/import/items-commit', {
        method: 'POST',
        body: JSON.stringify({ csv_text: csvText }),
      });

      setBanner({
        type: 'success',
        text: `Imported ${result.imported_count} new item(s) and generated their QR codes. Skipped ${result.skipped_count} duplicate(s).`,
      });
      resetImport();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to save imported items.' });
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-slate-900">Import &amp; Export</h2>
        <p className="text-sm text-slate-600 mt-1">
          Back up users or equipment lists as CSV spreadsheets, or bulk-import new equipment items.
        </p>
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
          role="status"
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-current opacity-70 hover:opacity-100 p-1"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Section 1: Export to CSV */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <h3 className="font-display text-base font-bold text-slate-900">Export Users to CSV</h3>
            </div>
            <p className="text-sm text-slate-600">
              Downloads a list of all staff accounts (Full Name, Username, Email, Role, and Active Status).
              Passwords are never included.
            </p>
          </div>
          <div>
            <button
              type="button"
              disabled={busyExport !== null}
              onClick={() => handleExport('users')}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{busyExport === 'users' ? 'Exporting...' : 'Export Users to CSV'}</span>
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                <Package className="w-4 h-4" />
              </div>
              <h3 className="font-display text-base font-bold text-slate-900">Export Items to CSV</h3>
            </div>
            <p className="text-sm text-slate-600">
              Downloads all registered CICS equipment items including Property ID, Barcode ID, Category,
              Condition, Status, Location, and Assignee.
            </p>
          </div>
          <div>
            <button
              type="button"
              disabled={busyExport !== null}
              onClick={() => handleExport('items')}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{busyExport === 'items' ? 'Exporting...' : 'Export Items to CSV'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Section 2: Import Items from CSV */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">Import Items from CSV</h3>
            <p className="text-sm text-slate-600 mt-0.5">
              Upload a CSV file to preview rows before saving. Duplicate Barcode IDs are automatically skipped.
            </p>
          </div>
          <button
            type="button"
            disabled={busyExport !== null}
            onClick={() => handleExport('template')}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{busyExport === 'template' ? 'Downloading...' : 'Download Sample Template'}</span>
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50/60">
            <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-800">
              {selectedFileName ? `Selected file: ${selectedFileName}` : 'Choose a CSV file to preview'}
            </p>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Required columns: <span className="font-mono">barcode_id</span>,{' '}
              <span className="font-mono">property_name</span>, <span className="font-mono">category</span>,{' '}
              <span className="font-mono">location</span>
            </p>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <label className="cursor-pointer px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-2">
                <Upload className="w-3.5 h-3.5" />
                <span>{loadingPreview ? 'Checking CSV...' : 'Select CSV File'}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
              {selectedFileName && (
                <button
                  type="button"
                  onClick={resetImport}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {preview && (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="border border-slate-200 rounded-lg p-3 bg-slate-50">
                  <div className="text-xs text-slate-500">Total Rows</div>
                  <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                    {preview.summary.total}
                  </div>
                </div>
                <div className="border border-emerald-200 rounded-lg p-3 bg-emerald-50">
                  <div className="text-xs text-emerald-700">Ready to Import</div>
                  <div className="font-mono text-xl font-bold text-emerald-800 tabular-nums mt-0.5">
                    {preview.summary.ready}
                  </div>
                </div>
                <div className="border border-amber-200 rounded-lg p-3 bg-amber-50">
                  <div className="text-xs text-amber-800">Skipped Duplicates</div>
                  <div className="font-mono text-xl font-bold text-amber-900 tabular-nums mt-0.5">
                    {preview.summary.skipped_duplicates}
                  </div>
                </div>
                <div className="border border-red-200 rounded-lg p-3 bg-red-50">
                  <div className="text-xs text-red-700">Invalid Rows</div>
                  <div className="font-mono text-xl font-bold text-red-800 tabular-nums mt-0.5">
                    {preview.summary.invalid}
                  </div>
                </div>
              </div>

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-96">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                      <tr>
                        <th className="py-2.5 px-3">Row</th>
                        <th className="py-2.5 px-3">Property ID</th>
                        <th className="py-2.5 px-3">Barcode ID</th>
                        <th className="py-2.5 px-3">Item Name</th>
                        <th className="py-2.5 px-3">Category</th>
                        <th className="py-2.5 px-3">Location</th>
                        <th className="py-2.5 px-3">Preview Check</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {preview.rows.map((row) => (
                        <tr
                          key={row.row_number}
                          className={
                            row.import_state === 'skip_duplicate'
                              ? 'bg-amber-50/40'
                              : row.import_state === 'invalid'
                              ? 'bg-red-50/40'
                              : ''
                          }
                        >
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                            #{row.row_number}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums font-medium text-slate-800">
                            {row.property_code}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                            {row.barcode_value || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900">
                            {row.property_name || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">{row.category_name || '—'}</td>
                          <td className="py-2.5 px-3 text-slate-700">{row.location_name || '—'}</td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border font-medium ${
                                row.import_state === 'ready'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : row.import_state === 'skip_duplicate'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              {row.reason}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={resetImport}
                  disabled={committing}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                >
                  Cancel Import
                </button>
                <button
                  type="button"
                  disabled={committing || preview.summary.ready === 0}
                  onClick={handleCommitImport}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-40"
                >
                  {committing
                    ? 'Importing...'
                    : `Import ${preview.summary.ready} Ready Item${preview.summary.ready === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
