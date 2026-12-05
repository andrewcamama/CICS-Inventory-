import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Pencil,
  KeyRound,
  UserCheck,
  UserX,
  Trash2,
  Search,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth, type UserRole } from '../context/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface UserRecord {
  user_id: number;
  username: string;
  full_name: string;
  email: string | null;
  role: UserRole;
  is_active: number;
  failed_logins: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  property_custodian: 'Property Custodian',
  staff: 'Office Staff',
};

export function ManageUsersPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Reset Password modal state
  const [resetTarget, setResetTarget] = useState<UserRecord | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetting, setResetting] = useState(false);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<UserRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ users: UserRecord[] }>('/api/admin/users');
      setUsers(data.users || []);
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Unable to load user accounts.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const activeAdminCount = useMemo(
    () => users.filter((u) => u.role === 'admin' && Number(u.is_active) === 1).length,
    [users]
  );

  const totalAdminCount = useMemo(
    () => users.filter((u) => u.role === 'admin').length,
    [users]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  function openAddModal() {
    setEditingUser(null);
    setFullName('');
    setUsername('');
    setEmail('');
    setRole('staff');
    setPassword('');
    setFormError('');
    setFormOpen(true);
  }

  function openEditModal(u: UserRecord) {
    setEditingUser(u);
    setFullName(u.full_name);
    setUsername(u.username);
    setEmail(u.email || '');
    setRole(u.role);
    setPassword('');
    setFormError('');
    setFormOpen(true);
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    const trimmedName = fullName.trim();
    const trimmedUser = username.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      setFormError('Full name is required.');
      return;
    }
    if (trimmedUser.length < 3) {
      setFormError('Username must be at least 3 characters.');
      return;
    }
    if (!editingUser && password.length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }

    setSaving(true);
    try {
      if (editingUser) {
        await apiRequest(`/api/admin/users/${editingUser.user_id}`, {
          method: 'PUT',
          body: JSON.stringify({
            full_name: trimmedName,
            username: trimmedUser,
            email: trimmedEmail || null,
            role,
          }),
        });
        setBanner({ type: 'success', text: `User "${trimmedName}" saved.` });
      } else {
        await apiRequest('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            full_name: trimmedName,
            username: trimmedUser,
            email: trimmedEmail || null,
            role,
            password,
          }),
        });
        setBanner({ type: 'success', text: `User "${trimmedName}" added.` });
      }
      setFormOpen(false);
      await loadUsers();
    } catch (err: any) {
      setFormError(err.message || 'Unable to save user.');
    } finally {
      setSaving(false);
    }
  }

  function openResetModal(u: UserRecord) {
    setResetTarget(u);
    setNewPassword('');
    setConfirmPassword('');
    setResetError('');
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError('');

    if (newPassword.length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }

    setResetting(true);
    try {
      await apiRequest(`/api/admin/users/${resetTarget.user_id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newPassword }),
      });
      setBanner({
        type: 'success',
        text: `Password updated for ${resetTarget.full_name}.`,
      });
      setResetTarget(null);
      await loadUsers();
    } catch (err: any) {
      setResetError(err.message || 'Failed to reset password.');
    } finally {
      setResetting(false);
    }
  }

  async function handleToggleStatus(u: UserRecord) {
    setBanner(null);
    const nextActive = Number(u.is_active) === 1 ? 0 : 1;
    try {
      await apiRequest(`/api/admin/users/${u.user_id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: nextActive }),
      });
      setBanner({
        type: 'success',
        text: `${u.full_name} is now ${nextActive ? 'Active' : 'Inactive'}.`,
      });
      await loadUsers();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to update user status.' });
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setBanner(null);
    try {
      await apiRequest(`/api/admin/users/${deleteTarget.user_id}`, {
        method: 'DELETE',
      });
      setBanner({
        type: 'success',
        text: `User "${deleteTarget.full_name}" was deleted.`,
      });
      setDeleteTarget(null);
      await loadUsers();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Unable to delete user.' });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  function isLastActiveAdmin(u: UserRecord) {
    return u.role === 'admin' && Number(u.is_active) === 1 && activeAdminCount <= 1;
  }

  function isLastAdminRecord(u: UserRecord) {
    return u.role === 'admin' && (totalAdminCount <= 1 || isLastActiveAdmin(u));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">Manage Users</h2>
          <p className="text-sm text-slate-600 mt-1">
            Add staff accounts, edit roles, reset forgotten passwords, or deactivate unused accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add User</span>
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

      {/* Search & Role Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by full name, username, or email..."
            aria-label="Search users"
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div className="flex items-center gap-3">
          <label htmlFor="role-filter" className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Filter Role:
          </label>
          <select
            id="role-filter"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">All Roles</option>
            <option value="admin">Admin</option>
            <option value="property_custodian">Property Custodian</option>
            <option value="staff">Office Staff</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Username</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td className="py-3 px-4" colSpan={5}>
                      <div className="h-5 bg-slate-100 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td className="py-10 px-4 text-center text-slate-500" colSpan={5}>
                    <p className="font-medium text-slate-700">No matching users found.</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Try clearing your search filter or click Add User to create an account.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = currentUser?.user_id === u.user_id;
                  const isActive = Number(u.is_active) === 1;
                  const blockDeactivate = isSelf || (isActive && isLastActiveAdmin(u));
                  const blockDelete = isSelf || isLastAdminRecord(u);

                  return (
                    <tr key={u.user_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{u.full_name}</div>
                        {u.email && <div className="text-xs text-slate-500">{u.email}</div>}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {u.username}
                        {isSelf && (
                          <span className="ml-2 px-1.5 py-0.5 text-[11px] font-sans font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded">
                            You
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 text-xs font-medium rounded border ${
                            u.role === 'admin'
                              ? 'bg-slate-100 text-slate-800 border-slate-300'
                              : u.role === 'property_custodian'
                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {ROLE_LABELS[u.role] || u.role}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 text-xs font-medium rounded border ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-300'
                          }`}
                        >
                          {isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openResetModal(u)}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reset Password</span>
                          </button>
                          <button
                            type="button"
                            disabled={blockDeactivate}
                            title={
                              isSelf
                                ? 'You cannot deactivate your own account'
                                : blockDeactivate
                                ? 'Cannot deactivate the last remaining active Admin'
                                : undefined
                            }
                            onClick={() => handleToggleStatus(u)}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                              isActive
                                ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                                : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            {isActive ? (
                              <>
                                <UserX className="w-3.5 h-3.5" />
                                <span>Deactivate</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Activate</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={blockDelete}
                            title={
                              isSelf
                                ? 'You cannot delete your own account'
                                : blockDelete
                                ? 'Cannot delete the last remaining Admin'
                                : undefined
                            }
                            onClick={() => setDeleteTarget(u)}
                            className="px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit User Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-form-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="user-form-title" className="font-display text-base font-bold text-slate-900">
                {editingUser ? 'Edit User Account' : 'Add New User'}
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

            <form onSubmit={handleSaveUser} className="p-5 space-y-4">
              {formError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-xs">
                  {formError}
                </div>
              )}

              <div>
                <label htmlFor="user-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="user-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g., Prof. Maria Clara Santos"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="user-username" className="block text-xs font-medium text-slate-700 mb-1">
                  Username *
                </label>
                <input
                  id="user-username"
                  type="text"
                  required
                  minLength={3}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g., mcsantos"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="user-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email Address (Optional)
                </label>
                <input
                  id="user-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@msumain.edu.ph"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="user-role" className="block text-xs font-medium text-slate-700 mb-1">
                  Role *
                </label>
                <select
                  id="user-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="admin">Admin</option>
                  <option value="property_custodian">Property Custodian</option>
                  <option value="staff">Office Staff</option>
                </select>
              </div>

              {!editingUser && (
                <div>
                  <label htmlFor="user-password" className="block text-xs font-medium text-slate-700 mb-1">
                    Initial Password *
                  </label>
                  <input
                    id="user-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <p className="text-xs text-slate-500 mt-1">
                    Stored securely as a one-way cryptographic hash.
                  </p>
                </div>
              )}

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
                  {saving ? 'Saving...' : editingUser ? 'Save Changes' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-pw-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="reset-pw-title" className="font-display text-base font-bold text-slate-900">
                Reset Password — {resetTarget.full_name}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="p-5 space-y-4">
              {resetError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-xs">
                  {resetError}
                </div>
              )}

              <p className="text-xs text-slate-600">
                Set a new password for <strong className="font-mono">{resetTarget.username}</strong>. This
                will also clear any login lockout on the account.
              </p>

              <div>
                <label htmlFor="reset-new-pw" className="block text-xs font-medium text-slate-700 mb-1">
                  New Password *
                </label>
                <input
                  id="reset-new-pw"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="reset-confirm-pw" className="block text-xs font-medium text-slate-700 mb-1">
                  Confirm New Password *
                </label>
                <input
                  id="reset-confirm-pw"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  disabled={resetting}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
                >
                  {resetting ? 'Updating...' : 'Save New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete User Account"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.full_name}" (${deleteTarget.username})? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete User"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
