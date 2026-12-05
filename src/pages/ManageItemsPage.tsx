import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  QrCode,
  Printer,
  Download,
  CheckCircle2,
  AlertCircle,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface CategoryOption {
  category_id: number;
  category_name: string;
}

interface LocationOption {
  location_id: number;
  location_name: string;
  building: string;
  room_number: string | null;
}

interface ItemRecord {
  property_id: number;
  property_code: string;
  barcode_value: string | null;
  qr_value?: string | null;
  qr_image_data?: string | null;
  property_name: string;
  description: string | null;
  category_id: number;
  category_name: string;
  brand: string | null;
  model: string | null;
  serial_number: string | null;
  acquisition_date: string | null;
  acquisition_cost: number;
  location_id: number;
  location_name: string;
  assigned_personnel: string | null;
  property_condition: string;
  property_status: string;
}

interface MetaResponse {
  categories: CategoryOption[];
  locations: LocationOption[];
  suggested_property_code: string;
  suggested_barcode_value: string;
  conditions: string[];
  statuses: string[];
}

export function ManageItemsPage() {
  const [items, setItems] = useState<ItemRecord[]>([]);
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState('');
  const [locationId, setLocationId] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemRecord | null>(null);
  const [propertyCode, setPropertyCode] = useState('');
  const [barcodeValue, setBarcodeValue] = useState('');
  const [propertyName, setPropertyName] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [condition, setCondition] = useState('Good');
  const [itemStatus, setItemStatus] = useState('Available');
  const [itemLocationId, setItemLocationId] = useState('');
  const [assignedPersonnel, setAssignedPersonnel] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // QR Preview Modal (shown on View QR or right after Save/Regenerate)
  const [qrPreview, setQrPreview] = useState<{
    property_code: string;
    barcode_value: string | null;
    property_name: string;
    location_name: string;
    qr_image_data: string;
    justSaved?: boolean;
  } | null>(null);

  // Delete confirmation dialog
  const [deleteTarget, setDeleteTarget] = useState<ItemRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadMeta = useCallback(async () => {
    const data = await apiRequest<MetaResponse>('/api/properties/meta');
    setMeta(data);
    return data;
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('page', String(page));
      qs.set('limit', '15');
      if (search.trim()) qs.set('search', search.trim());
      if (categoryId) qs.set('category_id', categoryId);
      if (status) qs.set('status', status);
      if (locationId) qs.set('location_id', locationId);

      const data = await apiRequest<{
        items: ItemRecord[];
        pagination: { total: number; page: number; limit: number; total_pages: number };
      }>(`/api/properties?${qs.toString()}`);

      setItems(data.items || []);
      setTotalPages(data.pagination?.total_pages || 1);
      setTotalItems(data.pagination?.total || 0);
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to load inventory items.' });
    } finally {
      setLoading(false);
    }
  }, [page, search, categoryId, status, locationId]);

  useEffect(() => {
    loadMeta().catch(() => {});
  }, [loadMeta]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  async function openAddModal() {
    setBanner(null);
    setFormError('');
    try {
      const latestMeta = await loadMeta();
      setEditingItem(null);
      setPropertyCode(latestMeta.suggested_property_code);
      setBarcodeValue(latestMeta.suggested_barcode_value);
      setPropertyName('');
      setItemCategoryId(latestMeta.categories[0] ? String(latestMeta.categories[0].category_id) : '');
      setBrand('');
      setModel('');
      setSerialNumber('');
      setCondition('Good');
      setItemStatus('Available');
      setItemLocationId(latestMeta.locations[0] ? String(latestMeta.locations[0].location_id) : '');
      setAssignedPersonnel('');
      setFormOpen(true);
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Unable to load form defaults.' });
    }
  }

  function openEditModal(item: ItemRecord) {
    setBanner(null);
    setFormError('');
    setEditingItem(item);
    setPropertyCode(item.property_code);
    setBarcodeValue(item.barcode_value || '');
    setPropertyName(item.property_name);
    setItemCategoryId(String(item.category_id));
    setBrand(item.brand || '');
    setModel(item.model || '');
    setSerialNumber(item.serial_number || '');
    setCondition(item.property_condition);
    setItemStatus(item.property_status);
    setItemLocationId(String(item.location_id));
    setAssignedPersonnel(item.assigned_personnel || '');
    setFormOpen(true);
  }

  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    if (!propertyCode.trim()) {
      setFormError('Property ID is required.');
      return;
    }
    if (!barcodeValue.trim()) {
      setFormError('Barcode ID is required and must be unique.');
      return;
    }
    if (!propertyName.trim()) {
      setFormError('Item name is required.');
      return;
    }
    if (!itemCategoryId) {
      setFormError('Please select a category.');
      return;
    }
    if (!itemLocationId) {
      setFormError('Please select a location.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        property_code: propertyCode.trim().toUpperCase(),
        barcode_value: barcodeValue.trim(),
        property_name: propertyName.trim(),
        category_id: Number(itemCategoryId),
        brand: brand.trim() || null,
        model: model.trim() || null,
        serial_number: serialNumber.trim() || null,
        property_condition: condition,
        property_status: itemStatus,
        location_id: Number(itemLocationId),
        assigned_personnel: assignedPersonnel.trim() || null,
      };

      const res = editingItem
        ? await apiRequest<{ property: ItemRecord }>(`/api/properties/${editingItem.property_id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiRequest<{ property: ItemRecord }>('/api/properties', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      setFormOpen(false);
      setBanner({
        type: 'success',
        text: 'Item saved. QR code has been regenerated automatically.',
      });
      await loadItems();
      await loadMeta();

      if (res.property?.qr_image_data) {
        setQrPreview({
          property_code: res.property.property_code,
          barcode_value: res.property.barcode_value,
          property_name: res.property.property_name,
          location_name: res.property.location_name,
          qr_image_data: res.property.qr_image_data,
          justSaved: true,
        });
      }
    } catch (err: any) {
      setFormError(err.message || 'Unable to save item.');
    } finally {
      setSaving(false);
    }
  }

  async function handleViewQr(item: ItemRecord) {
    setBanner(null);
    try {
      const data = await apiRequest<{
        property_code: string;
        property_name: string;
        location_name: string;
        qr_image_data: string;
      }>(`/api/properties/${item.property_id}/qr`);
      setQrPreview({
        property_code: data.property_code,
        barcode_value: item.barcode_value,
        property_name: data.property_name,
        location_name: data.location_name,
        qr_image_data: data.qr_image_data,
        justSaved: false,
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to load QR code.' });
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setBanner(null);
    try {
      await apiRequest(`/api/properties/${deleteTarget.property_id}`, {
        method: 'DELETE',
      });
      setBanner({
        type: 'success',
        text: `Item "${deleteTarget.property_code}" (${deleteTarget.property_name}) deleted.`,
      });
      setDeleteTarget(null);
      await loadItems();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Unable to delete item.' });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  function clearFilters() {
    setSearch('');
    setCategoryId('');
    setStatus('');
    setLocationId('');
    setPage(1);
  }

  function statusTagStyle(s: string) {
    if (s === 'Available') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (s === 'Borrowed') return 'bg-blue-50 text-blue-700 border-blue-200';
    if (s === 'Under Maintenance') return 'bg-amber-50 text-amber-800 border-amber-200';
    if (s === 'Missing') return 'bg-red-50 text-red-700 border-red-200';
    return 'bg-slate-100 text-slate-700 border-slate-300';
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">Manage Items</h2>
          <p className="text-sm text-slate-600 mt-1">
            Add, edit, filter, or delete CICS equipment. QR codes are automatically regenerated on save.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Item</span>
        </button>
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

      {/* Search and Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search Property ID, Barcode ID, name, or serial..."
            aria-label="Search items"
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <select
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by category"
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">All Categories</option>
          {(meta?.categories || []).map((c) => (
            <option key={c.category_id} value={c.category_id}>
              {c.category_name}
            </option>
          ))}
        </select>

        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">All Statuses</option>
          {(meta?.statuses || []).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <select
            value={locationId}
            onChange={(e) => {
              setLocationId(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by location"
            className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">All Locations</option>
            {(meta?.locations || []).map((l) => (
              <option key={l.location_id} value={l.location_id}>
                {l.location_name}
              </option>
            ))}
          </select>
          {(search || categoryId || status || locationId) && (
            <button
              type="button"
              onClick={clearFilters}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Items Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">Property ID</th>
                <th className="py-3 px-4">Barcode ID</th>
                <th className="py-3 px-4">Item Name / Brand</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Condition</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Location & Assignee</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx}>
                    <td className="py-3 px-4" colSpan={8}>
                      <div className="h-5 bg-slate-100 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td className="py-10 px-4 text-center text-slate-500" colSpan={8}>
                    <p className="font-medium text-slate-700">No inventory items match your filters.</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Adjust your search or filters, or click Add Item to register a new asset.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.property_id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {item.property_code}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {item.barcode_value || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{item.property_name}</div>
                      <div className="text-xs text-slate-500">
                        {[item.brand, item.model].filter(Boolean).join(' ') || 'No brand/model'}
                        {item.serial_number ? ` · S/N: ${item.serial_number}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{item.category_name}</td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {item.property_condition}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-xs font-medium rounded border ${statusTagStyle(
                          item.property_status
                        )}`}
                      >
                        {item.property_status}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-medium text-slate-800">{item.location_name}</div>
                      <div className="text-xs text-slate-500">
                        {item.assigned_personnel || 'Unassigned'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleViewQr(item)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md inline-flex items-center gap-1"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span className="tabular-nums">
            Showing page {page} of {totalPages} ({totalItems} total items)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Add / Edit Item Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="item-form-title"
        >
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="item-form-title" className="font-display text-base font-bold text-slate-900">
                {editingItem ? `Edit Item — ${editingItem.property_code}` : 'Add New Item'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="p-5 space-y-4">
              {formError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-xs">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="item-prop-code" className="block text-xs font-medium text-slate-700 mb-1">
                    Property ID *
                  </label>
                  <input
                    id="item-prop-code"
                    type="text"
                    required
                    value={propertyCode}
                    onChange={(e) => setPropertyCode(e.target.value)}
                    placeholder="CICS-PRP-0001"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="item-barcode" className="block text-xs font-medium text-slate-700 mb-1">
                    Barcode ID (Unique) *
                  </label>
                  <input
                    id="item-barcode"
                    type="text"
                    required
                    value={barcodeValue}
                    onChange={(e) => setBarcodeValue(e.target.value)}
                    placeholder="BC-2026-0001"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="item-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Item Name *
                  </label>
                  <input
                    id="item-name"
                    type="text"
                    required
                    value={propertyName}
                    onChange={(e) => setPropertyName(e.target.value)}
                    placeholder="e.g., Lenovo ThinkPad E14 Laptop"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="item-category" className="block text-xs font-medium text-slate-700 mb-1">
                    Category *
                  </label>
                  <select
                    id="item-category"
                    required
                    value={itemCategoryId}
                    onChange={(e) => setItemCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Select category...</option>
                    {(meta?.categories || []).map((c) => (
                      <option key={c.category_id} value={c.category_id}>
                        {c.category_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="item-location" className="block text-xs font-medium text-slate-700 mb-1">
                    Location *
                  </label>
                  <select
                    id="item-location"
                    required
                    value={itemLocationId}
                    onChange={(e) => setItemLocationId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Select location...</option>
                    {(meta?.locations || []).map((l) => (
                      <option key={l.location_id} value={l.location_id}>
                        {l.location_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="item-brand" className="block text-xs font-medium text-slate-700 mb-1">
                    Brand
                  </label>
                  <input
                    id="item-brand"
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="e.g., Lenovo"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="item-model" className="block text-xs font-medium text-slate-700 mb-1">
                    Model
                  </label>
                  <input
                    id="item-model"
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="e.g., ThinkPad E14 Gen 5"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="item-serial" className="block text-xs font-medium text-slate-700 mb-1">
                    Serial Number
                  </label>
                  <input
                    id="item-serial"
                    type="text"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="e.g., SN-987654321"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="item-personnel" className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Personnel
                  </label>
                  <input
                    id="item-personnel"
                    type="text"
                    value={assignedPersonnel}
                    onChange={(e) => setAssignedPersonnel(e.target.value)}
                    placeholder="e.g., Prof. Juan Dela Cruz"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="item-condition" className="block text-xs font-medium text-slate-700 mb-1">
                    Condition *
                  </label>
                  <select
                    id="item-condition"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {(meta?.conditions || ['Good', 'Fair', 'Needs Repair', 'Damaged', 'Condemned']).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="item-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Status *
                  </label>
                  <select
                    id="item-status"
                    value={itemStatus}
                    onChange={(e) => setItemStatus(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {(meta?.statuses || ['Available', 'Borrowed', 'Under Maintenance', 'Missing', 'Disposed']).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-600">
                Saving this item will automatically generate or refresh its QR code label.
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingItem ? 'Save Changes & Regenerate QR' : 'Save Item & Generate QR'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Code Preview Modal */}
      {qrPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-preview-title"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="qr-preview-title" className="font-display text-base font-bold text-slate-900">
                {qrPreview.justSaved ? 'Item Saved · QR Regenerated' : 'Asset QR Label'}
              </h3>
              <button
                type="button"
                onClick={() => setQrPreview(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex flex-col items-center text-center space-y-3">
              <div id="qr-print-area" className="border border-slate-300 rounded-lg p-4 bg-white w-full flex flex-col items-center">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  MSU Main · CICS Property
                </p>
                <img
                  src={qrPreview.qr_image_data}
                  alt={`QR Code for ${qrPreview.property_code}`}
                  className="w-44 h-44 my-2"
                />
                <p className="font-mono text-sm font-bold text-slate-900">{qrPreview.property_code}</p>
                {qrPreview.barcode_value && (
                  <p className="font-mono text-xs text-slate-600">Barcode: {qrPreview.barcode_value}</p>
                )}
                <p className="text-sm font-medium text-slate-800 mt-1">{qrPreview.property_name}</p>
                <p className="text-xs text-slate-500">{qrPreview.location_name}</p>
              </div>

              <div className="w-full flex items-center justify-end gap-2 pt-2 flex-wrap">
                <a
                  href={qrPreview.qr_image_data}
                  download={`QR_${qrPreview.property_code}.png`}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PNG</span>
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Label</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQrPreview(null)}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Item Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Inventory Item"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.property_name}" (${deleteTarget.property_code})? Its QR code and update history will also be removed.`
            : ''
        }
        confirmLabel="Delete Item"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
