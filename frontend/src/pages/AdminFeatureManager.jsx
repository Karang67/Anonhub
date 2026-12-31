/**
 * @file AdminFeatureManager.jsx
 * @description Centralized Feature Management & RBAC Administrator Dashboard.
 * Allows authorized admins and developers to manage feature flags, device rules (Desktop, Tablet, Mobile),
 * role permission matrices, maintenance modes, and audit trails without source code changes.
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { 
  Sliders, Shield, Users, History, Plus, Search, Filter, 
  Check, X, Wrench, AlertTriangle, Monitor, Tablet, Smartphone, 
  Trash2, Edit3, Save, RefreshCw, ChevronDown, ChevronRight, Lock, 
  Globe, Power, MessageSquare, ArrowLeft, Download, Upload
} from 'lucide-react';
import { getApiUrl } from '../config';
import { useFeatureAccess } from '../context/FeatureAccessContext';

const PERMISSION_ACTIONS = ['VIEW', 'USE', 'CREATE', 'UPDATE', 'DELETE', 'SHARE', 'EXPORT', 'MANAGE'];

const BTN_PRIMARY = 'flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-none bg-primary px-3 py-[7px] text-[0.8rem] font-semibold text-white transition-all duration-200 hover:brightness-115 sm:flex-none sm:px-3.5 sm:py-2 sm:text-[0.85rem] disabled:opacity-60';
const BTN_SECONDARY = 'flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-foreground/6 px-3 py-[7px] text-[0.8rem] font-semibold text-foreground transition-all duration-200 hover:bg-foreground/12 sm:flex-none sm:px-3.5 sm:py-2 sm:text-[0.85rem]';
const INPUT_CLASS = 'w-full rounded-md border border-border bg-canvas px-3 py-2 text-base text-foreground outline-none transition-colors focus:border-primary md:text-[0.85rem]';
const MODAL_BACKDROP = 'fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-[6px]';
const MODAL_CARD = 'm-2.5 w-[95vw] max-w-[480px] overflow-hidden rounded-xl border border-border bg-surface shadow-[0_20px_40px_rgba(0,0,0,0.6)] md:m-0 md:w-full md:max-w-[520px]';
const SWITCH_WRAP = 'relative inline-block h-[18px] w-[34px]';
const SWITCH_SLIDER = 'absolute inset-0 cursor-pointer rounded-[18px] bg-foreground/20 transition-colors duration-300 before:absolute before:bottom-[2px] before:left-[2px] before:h-[14px] before:w-[14px] before:rounded-full before:bg-white before:transition-transform before:duration-300 peer-checked:bg-emerald-500 peer-checked:before:translate-x-[16px]';
const TH_CLASS = 'border-b-[1.5px] border-border bg-canvas px-2.5 py-2 text-left text-[0.74rem] font-bold tracking-[0.04em] text-foreground uppercase md:px-3.5 md:py-3';
const TD_CLASS = 'border-b border-border/80 px-2.5 py-2 text-left text-[0.8rem] text-foreground md:px-3.5 md:py-3 md:text-[0.85rem]';
const KEY_BADGE = 'mt-1 inline-block rounded-md border border-slate-500/25 bg-slate-500/12 px-[7px] py-0.5 font-mono text-[0.72rem] text-foreground';

export default function AdminFeatureManager() {
  const navigate = useNavigate();
  const { currentRole, setRole, refreshConfig } = useFeatureAccess();

  // Tab state: 'features' | 'matrix' | 'roles' | 'audit' | 'killswitch'
  const [activeTab, setActiveTab] = useState('features');

  const [features, setFeatures] = useState([]);
  const [roles, setRoles] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toastMsg, setToastMsg] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedModule, setSelectedModule] = useState('all');
  const [collapsedModules, setCollapsedModules] = useState({});

  // Configure Modal State
  const [configuringFeature, setConfiguringFeature] = useState(null);
  const [editForm, setEditForm] = useState(null);

  // New Feature Modal State
  const [showAddFeatureModal, setShowAddFeatureModal] = useState(false);
  const [newFeatureForm, setNewFeatureForm] = useState({
    key: '',
    name: '',
    description: '',
    module: 'chat',
    parentKey: '',
    status: 'active',
    enabled: true,
    visible: true,
    devices: { desktop: true, tablet: true, mobile: true }
  });

  // New Role Modal State
  const [showAddRoleModal, setShowAddRoleModal] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({
    role: '',
    displayName: '',
    description: ''
  });

  // Toast Helper
  const showToast = (text, type = 'success') => {
    setToastMsg({ text, type });
    setTimeout(() => setToastMsg(null), 3000);
  };

  // Load Admin Data
  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [featRes, roleRes, auditRes] = await Promise.all([
        fetch(getApiUrl('/api/admin/features'), { credentials: 'include' }),
        fetch(getApiUrl('/api/admin/roles'), { credentials: 'include' }),
        fetch(getApiUrl('/api/admin/audit-logs'), { credentials: 'include' })
      ]);

      if (featRes.status === 401 || featRes.status === 403 || roleRes.status === 401 || roleRes.status === 403) {
        navigate('/admin/login');
        return;
      }

      if (!featRes.ok || !roleRes.ok) {
        throw new Error('Failed loading feature management data.');
      }

      const featData = await featRes.json();
      const roleData = await roleRes.json();
      const auditData = auditRes.ok ? await auditRes.json() : { logs: [] };

      setFeatures(featData);
      setRoles(roleData);
      setAuditLogs(auditData.logs || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  // Distinct Modules List
  const modulesList = useMemo(() => {
    const set = new Set();
    features.forEach(f => set.add(f.module));
    return Array.from(set);
  }, [features]);

  // Group Features by Module
  const groupedFeatures = useMemo(() => {
    const map = {};
    features.forEach(f => {
      if (selectedModule !== 'all' && f.module !== selectedModule) return;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches = f.name.toLowerCase().includes(q) || f.key.toLowerCase().includes(q) || f.module.toLowerCase().includes(q);
        if (!matches) return;
      }

      if (!map[f.module]) map[f.module] = [];
      map[f.module].push(f);
    });
    return map;
  }, [features, selectedModule, searchQuery]);

  // Toggle Module Collapse
  const toggleCollapse = (mod) => {
    setCollapsedModules(prev => ({ ...prev, [mod]: !prev[mod] }));
  };

  // Quick Feature Toggle (Enabled, Desktop, Tablet, Mobile)
  const handleQuickToggle = async (feature, field, subField = null) => {
    try {
      const updated = { ...feature };
      if (subField) {
        updated.devices = { ...updated.devices, [subField]: !updated.devices[subField] };
      } else {
        updated[field] = !updated[field];
        // Keep enabled and status synchronized
        if (field === 'enabled') {
          if (!updated.enabled && updated.status !== 'maintenance') {
            updated.status = 'disabled';
          } else if (updated.enabled && updated.status === 'disabled') {
            updated.status = 'active';
          }
        }
      }

      // Optimistic update
      setFeatures(prev => prev.map(f => f.key === feature.key ? updated : f));

      const res = await fetch(getApiUrl(`/api/admin/features/${feature.key}`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      });

      if (!res.ok) throw new Error('Failed to update feature');
      showToast(`Updated "${feature.name}"`);
      refreshConfig();
    } catch (err) {
      showToast(err.message, 'error');
      loadAdminData();
    }
  };

  // Status Dropdown Change (active / disabled / maintenance)
  const handleStatusChange = async (feature, newStatus) => {
    try {
      const updated = {
        ...feature,
        status: newStatus,
        enabled: newStatus === 'disabled' ? false : (newStatus === 'active' ? true : feature.enabled)
      };
      setFeatures(prev => prev.map(f => f.key === feature.key ? updated : f));

      const res = await fetch(getApiUrl(`/api/admin/features/${feature.key}`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      });

      if (!res.ok) throw new Error('Failed to change status');
      showToast(`Status changed for "${feature.name}" to ${newStatus.toUpperCase()}`);
      refreshConfig();
    } catch (err) {
      showToast(err.message, 'error');
      loadAdminData();
    }
  };

  // Open Configure Modal
  const openConfigureModal = (feat) => {
    setConfiguringFeature(feat);
    setEditForm({
      ...feat,
      devices: { ...(feat.devices || { desktop: true, tablet: true, mobile: true }) }
    });
  };

  // Save Configured Feature
  const handleSaveConfiguredFeature = async (e) => {
    e.preventDefault();
    if (!editForm) return;
    setSaving(true);

    try {
      const res = await fetch(getApiUrl(`/api/admin/features/${editForm.key}`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm)
      });

      if (!res.ok) throw new Error('Failed saving feature configuration');
      const saved = await res.json();
      setFeatures(prev => prev.map(f => f.key === saved.key ? saved : f));
      setConfiguringFeature(null);
      showToast(`Saved configuration for "${saved.name}"`);
      refreshConfig();
      loadAdminData();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Create New Feature Key
  const handleCreateFeature = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(getApiUrl('/api/admin/features'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newFeatureForm)
      });

      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed creating feature');
      }

      setShowAddFeatureModal(false);
      setNewFeatureForm({
        key: '',
        name: '',
        description: '',
        module: 'chat',
        parentKey: '',
        status: 'active',
        enabled: true,
        visible: true,
        devices: { desktop: true, tablet: true, mobile: true }
      });
      showToast('New feature registered successfully!');
      loadAdminData();
      refreshConfig();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Export Complete Feature & RBAC Configuration Backup
  const handleExportConfigBackup = () => {
    try {
      const backup = {
        version: '1.0',
        exportedAt: new Date().toISOString(),
        features,
        roles
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `anonhub-feature-config-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Configuration exported to JSON file!');
    } catch (err) {
      showToast('Export failed', 'error');
    }
  };

  // Import / Restore Configuration JSON
  const handleImportConfigFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const data = JSON.parse(event.target.result);
        if (!data.features && !data.roles) {
          throw new Error('Invalid configuration JSON format.');
        }

        setSaving(true);
        // Bulk update features
        if (Array.isArray(data.features)) {
          for (const feat of data.features) {
            await fetch(getApiUrl(`/api/admin/features/${feat.key}`), {
              method: 'PUT',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(feat)
            }).catch(() => {});
          }
        }

        // Bulk update roles
        if (Array.isArray(data.roles)) {
          for (const r of data.roles) {
            await fetch(getApiUrl(`/api/admin/roles/${r.role}`), {
              method: 'PUT',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(r)
            }).catch(() => {});
          }
        }

        showToast('Configuration successfully restored from backup!');
        loadAdminData();
        refreshConfig();
      } catch (err) {
        showToast(err.message || 'Failed to parse config file', 'error');
      } finally {
        setSaving(false);
      }
    };
    reader.readAsText(file);
  };

  // Bulk Enable / Disable for all features in a module
  const handleBulkToggleModule = async (moduleName, targetEnabled) => {
    const modFeatures = features.filter(f => f.module === moduleName);
    if (!confirm(`Are you sure you want to turn ${targetEnabled ? 'ON' : 'OFF'} all ${modFeatures.length} features in the ${moduleName.toUpperCase()} module?`)) return;

    // Optimistic update
    setFeatures(prev => prev.map(f => f.module === moduleName ? { ...f, enabled: targetEnabled } : f));

    try {
      for (const feat of modFeatures) {
        await fetch(getApiUrl(`/api/admin/features/${feat.key}`), {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...feat, enabled: targetEnabled })
        });
      }
      showToast(`All ${moduleName} features set to ${targetEnabled ? 'ENABLED' : 'DISABLED'}`);
      refreshConfig();
    } catch (err) {
      showToast('Error during bulk update', 'error');
      loadAdminData();
    }
  };

  // Delete Custom Feature
  const handleDeleteFeature = async (featureKey) => {
    if (!confirm(`Are you sure you want to permanently delete feature "${featureKey}"?`)) return;
    try {
      const res = await fetch(getApiUrl(`/api/admin/features/${featureKey}`), {
        method: 'DELETE',
        credentials: 'include'
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed deleting feature');
      }
      showToast(`Feature "${featureKey}" deleted.`);
      loadAdminData();
      refreshConfig();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Toggle Matrix Permission Checkbox
  const handleToggleMatrixPermission = async (roleName, featureKey, action) => {
    const roleDoc = roles.find(r => r.role === roleName);
    if (!roleDoc) return;

    const currentPerms = { ...(roleDoc.permissions || {}) };
    const allowed = Array.from(currentPerms[featureKey] || []);
    
    let nextAllowed;
    if (allowed.includes(action)) {
      nextAllowed = allowed.filter(a => a !== action);
    } else {
      nextAllowed = [...allowed, action];
    }
    currentPerms[featureKey] = nextAllowed;

    // Optimistic state
    setRoles(prev => prev.map(r => r.role === roleName ? { ...r, permissions: currentPerms } : r));

    try {
      const res = await fetch(getApiUrl(`/api/admin/roles/${roleName}`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: currentPerms })
      });
      if (!res.ok) throw new Error();
      showToast(`Updated ${roleName} permission for ${featureKey}`);
      refreshConfig();
    } catch (err) {
      showToast('Failed to update permission matrix', 'error');
      loadAdminData();
    }
  };

  // Create Role
  const handleCreateRole = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(getApiUrl('/api/admin/roles'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newRoleForm)
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed creating role');
      }
      setShowAddRoleModal(false);
      setNewRoleForm({ role: '', displayName: '', description: '' });
      showToast('Custom role created!');
      loadAdminData();
      refreshConfig();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto min-h-[calc(100dvh-80px)] w-full max-w-[1400px] px-3 pt-4 pb-[100px] font-sans text-foreground md:px-8 md:pt-6 lg:px-8">
      {/* Toast Notification */}
      {toastMsg && (
        <div
          className={`fixed right-3 bottom-[calc(75px+env(safe-area-inset-bottom,0px))] left-3 z-[10000] flex items-center gap-2 rounded-lg border border-border border-l-4 bg-surface px-3.5 py-2.5 text-[0.82rem] font-semibold shadow-[0_10px_25px_rgba(0,0,0,0.4)] md:right-6 md:bottom-6 md:left-auto md:px-5 md:py-3 md:text-[0.9rem] ${
            toastMsg.type === 'error' ? 'border-l-red-500 text-red-500' : 'border-l-emerald-500 text-emerald-500'
          }`}
        >
          {toastMsg.type === 'error' ? <AlertTriangle size={16} /> : <Check size={16} />}
          <span>{toastMsg.text}</span>
        </div>
      )}

      {/* Header Bar */}
      <header className="mb-6 flex flex-col items-stretch justify-between gap-3 md:flex-row md:flex-wrap md:items-center md:gap-4">
        <div className="flex items-center gap-2.5 md:gap-3.5">
          <button
            onClick={() => navigate('/admin/feedback')}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-foreground/6 text-muted transition-all duration-200 hover:bg-foreground/12 hover:text-foreground"
            title="Back to Admin Area"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <h1 className="m-0 text-[1.1rem] font-bold tracking-[-0.02em] sm:text-[1.25rem] md:text-[1.5rem]">Feature Management & Access Control</h1>
            <p className="m-0 mt-1 text-[0.78rem] text-muted sm:text-[0.85rem]">Centralized control for features, device visibility (Desktop/Tablet/Mobile), and RBAC matrices.</p>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center justify-start gap-2.5 md:w-auto">
          {/* Active Testing Role Selector */}
          <div className="flex min-w-[140px] flex-1 items-center gap-1.5 rounded-lg border border-border bg-foreground/5 px-2.5 py-1 md:flex-none" title="Simulate application role preview">
            <span className="text-[0.75rem] font-bold tracking-[0.05em] text-muted uppercase">Preview Role:</span>
            <select
              value={currentRole}
              onChange={(e) => {
                setRole(e.target.value);
                showToast(`Switched active test role to ${e.target.value}`);
              }}
              className="cursor-pointer border-none bg-transparent text-base font-bold text-primary outline-none md:text-[0.85rem] [&_option]:bg-slate-900 [&_option]:text-white"
            >
              {roles.map(r => (
                <option key={r.role} value={r.role}>{r.displayName} ({r.role})</option>
              ))}
            </select>
          </div>

          <button onClick={handleExportConfigBackup} className={BTN_SECONDARY} title="Export Configuration JSON Backup">
            <Download size={14} /> <span>Export JSON</span>
          </button>

          <label className={`${BTN_SECONDARY} m-0`} title="Restore Configuration from JSON File">
            <Upload size={14} /> <span>Import JSON</span>
            <input
              type="file"
              accept=".json"
              onChange={handleImportConfigFile}
              className="hidden"
            />
          </label>

          <button onClick={loadAdminData} className={BTN_SECONDARY} title="Refresh all configurations">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> <span>Refresh</span>
          </button>

          <button onClick={() => setShowAddFeatureModal(true)} className={BTN_PRIMARY}>
            <Plus size={15} /> <span>New Feature</span>
          </button>
        </div>
      </header>

      {/* Navigation Sub-Tabs */}
      <div className="mb-5 flex gap-2 overflow-x-auto border-b border-border">
        {[
          { id: 'features', label: 'Feature Controls', icon: <Sliders size={15} /> },
          { id: 'matrix', label: 'Role Permission Matrix', icon: <Shield size={15} /> },
          { id: 'roles', label: 'Role Definitions', icon: <Users size={15} /> },
          { id: 'audit', label: `Audit Trail Logs (${auditLogs.length})`, icon: <History size={15} /> },
          { id: 'killswitch', label: 'Global Kill Switches', icon: <Power size={15} /> }
        ].map(tab => (
          <button
            key={tab.id}
            className={`relative flex shrink-0 cursor-pointer items-center gap-2 border-x-0 border-t-0 border-b-2 bg-transparent px-2.5 py-2 text-[0.78rem] font-semibold transition-all duration-200 sm:px-4 sm:py-2.5 sm:text-[0.88rem] ${
              activeTab === tab.id
                ? 'border-b-primary text-primary'
                : 'border-b-transparent text-muted hover:text-foreground'
            }`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.icon} <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {loading && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">
          <RefreshCw size={18} className="animate-spin" /> Loading registry data...
        </div>
      )}
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-500">
          <AlertTriangle size={18} /> {error}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {/* TAB 1: FEATURE CONTROLS */}
      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {activeTab === 'features' && !loading && (
        <section>
          {/* Filter / Search Bar */}
          <div className="mb-4 flex flex-col gap-2 md:flex-row md:flex-wrap md:gap-3">
            <div className="relative flex w-full min-w-0 flex-1 items-center md:min-w-[260px]">
              <Search size={16} className="pointer-events-none absolute left-3 text-muted" />
              <input
                type="text"
                placeholder="Search features by name, key, or module..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface py-2 pr-3 pl-9 text-base text-foreground outline-none focus:border-primary md:text-[0.85rem]"
              />
            </div>

            <div className="flex w-full items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-muted md:w-auto md:py-0">
              <Filter size={15} />
              <select
                value={selectedModule}
                onChange={(e) => setSelectedModule(e.target.value)}
                className="w-full cursor-pointer border-none bg-transparent py-0 text-base font-semibold text-foreground outline-none md:w-auto md:py-2 md:text-[0.85rem] [&_option]:bg-slate-900 [&_option]:text-white"
              >
                <option value="all">All Modules ({features.length})</option>
                {modulesList.map(m => (
                  <option key={m} value={m}>{m.toUpperCase()} ({features.filter(f => f.module === m).length})</option>
                ))}
              </select>
            </div>
          </div>

          {/* Grouped Feature Sections */}
          <div className="flex flex-col gap-4">
            {Object.keys(groupedFeatures).length === 0 ? (
              <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">No matching features found in registry.</div>
            ) : (
              Object.entries(groupedFeatures).map(([modName, modFeatures]) => {
                const isCollapsed = collapsedModules[modName];
                const activeCount = modFeatures.filter(f => f.enabled && f.status === 'active').length;

                return (
                  <div key={modName} className="overflow-hidden rounded-xl border border-border bg-surface">
                    <div
                      className="flex cursor-pointer flex-col items-start justify-between gap-2.5 border-b border-border/60 bg-foreground/3 px-[18px] py-3 md:flex-row md:items-center"
                      onClick={() => toggleCollapse(modName)}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-muted">{isCollapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}</span>
                        <h3 className="m-0 text-[0.95rem] font-bold tracking-[0.04em]">{modName.toUpperCase()} MODULE</h3>
                        <span className="rounded-xl bg-emerald-500/15 px-2 py-0.5 text-[0.75rem] font-semibold text-emerald-500">{activeCount} / {modFeatures.length} Active</span>
                      </div>

                      <div className="flex w-full flex-wrap items-center justify-between gap-2 md:w-auto md:justify-end" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="cursor-pointer rounded-md border border-border bg-foreground/6 px-2 py-[3px] text-[0.72rem] font-semibold text-muted transition-all duration-150 hover:border-emerald-500/40 hover:bg-emerald-500/20 hover:text-emerald-500"
                          onClick={() => handleBulkToggleModule(modName, true)}
                          title={`Enable all ${modName} features`}
                        >
                          Enable All
                        </button>
                        <button
                          type="button"
                          className="cursor-pointer rounded-md border border-border bg-foreground/6 px-2 py-[3px] text-[0.72rem] font-semibold text-muted transition-all duration-150 hover:border-red-500/40 hover:bg-red-500/20 hover:text-red-500"
                          onClick={() => handleBulkToggleModule(modName, false)}
                          title={`Disable all ${modName} features`}
                        >
                          Disable All
                        </button>

                        <span className="ml-2 flex items-center gap-3 text-[0.8rem] text-muted">
                          <Monitor size={14} title="Desktop" />
                          <Tablet size={14} title="Tablet" />
                          <Smartphone size={14} title="Mobile" />
                        </span>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="overflow-x-auto rounded-lg md:rounded-none">
                        <table className="w-full min-w-[600px] border-collapse">
                          <thead>
                            <tr>
                              <th className={TH_CLASS} style={{ width: '28%' }}>Feature</th>
                              <th className={TH_CLASS} style={{ width: '16%' }}>Key</th>
                              <th className={TH_CLASS} style={{ width: '14%' }}>Status</th>
                              <th className={`${TH_CLASS} text-center`} style={{ width: '8%' }}>Global</th>
                              <th className={`${TH_CLASS} text-center`} style={{ width: '6%' }} title="Desktop Visibility"><Monitor size={14} className="mx-auto" /></th>
                              <th className={`${TH_CLASS} text-center`} style={{ width: '6%' }} title="Tablet Visibility"><Tablet size={14} className="mx-auto" /></th>
                              <th className={`${TH_CLASS} text-center`} style={{ width: '6%' }} title="Mobile Visibility"><Smartphone size={14} className="mx-auto" /></th>
                              <th className={`${TH_CLASS} text-right`} style={{ width: '16%' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {modFeatures.map(feat => {
                              const isChild = Boolean(feat.parentKey);
                              const statusColor = feat.status === 'disabled'
                                ? 'text-red-500'
                                : feat.status === 'maintenance'
                                  ? 'text-amber-500'
                                  : 'text-emerald-500';

                              return (
                                <tr
                                  key={feat.key}
                                  className={`transition-colors hover:bg-slate-500/6 ${!feat.enabled ? 'opacity-60' : ''} ${feat.status === 'maintenance' ? 'bg-amber-500/6' : ''}`}
                                >
                                  <td className={TD_CLASS}>
                                    <div className="flex items-start" style={{ paddingLeft: isChild ? '24px' : '0' }}>
                                      {isChild && <span className="mr-1.5 text-base text-muted">↳</span>}
                                      <div>
                                        <div className="leading-[1.3] font-semibold text-foreground">{feat.name}</div>
                                        {feat.description && <div className="mt-0.5 text-[0.75rem] text-muted">{feat.description}</div>}
                                      </div>
                                    </div>
                                  </td>

                                  <td className={TD_CLASS}>
                                    <code className={KEY_BADGE}>{feat.key}</code>
                                  </td>

                                  <td className={TD_CLASS}>
                                    <select
                                      value={feat.status || 'active'}
                                      onChange={(e) => handleStatusChange(feat, e.target.value)}
                                      className={`cursor-pointer rounded-md border border-border bg-canvas px-2 py-1 text-[0.75rem] font-bold outline-none ${statusColor}`}
                                    >
                                      <option value="active">Active</option>
                                      <option value="disabled">Disabled</option>
                                      <option value="maintenance">Maintenance</option>
                                    </select>
                                  </td>

                                  <td className={`${TD_CLASS} text-center`}>
                                    <label className={SWITCH_WRAP}>
                                      <input
                                        type="checkbox"
                                        className="peer h-0 w-0 opacity-0"
                                        checked={feat.enabled}
                                        onChange={() => handleQuickToggle(feat, 'enabled')}
                                      />
                                      <span className={SWITCH_SLIDER} />
                                    </label>
                                  </td>

                                  <td className={`${TD_CLASS} text-center`}>
                                    <input
                                      type="checkbox"
                                      checked={feat.devices?.desktop !== false}
                                      onChange={() => handleQuickToggle(feat, 'devices', 'desktop')}
                                      className="cursor-pointer accent-primary"
                                    />
                                  </td>

                                  <td className={`${TD_CLASS} text-center`}>
                                    <input
                                      type="checkbox"
                                      checked={feat.devices?.tablet !== false}
                                      onChange={() => handleQuickToggle(feat, 'devices', 'tablet')}
                                      className="cursor-pointer accent-primary"
                                    />
                                  </td>

                                  <td className={`${TD_CLASS} text-center`}>
                                    <input
                                      type="checkbox"
                                      checked={feat.devices?.mobile !== false}
                                      onChange={() => handleQuickToggle(feat, 'devices', 'mobile')}
                                      className="cursor-pointer accent-primary"
                                    />
                                  </td>

                                  <td className={`${TD_CLASS} text-right`}>
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        onClick={() => openConfigureModal(feat)}
                                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-foreground/6 px-2 py-[3px] text-[0.75rem] font-semibold text-foreground hover:bg-foreground/12"
                                        title="Configure deep permissions and maintenance message"
                                      >
                                        <Edit3 size={13} /> Configure
                                      </button>

                                      {!feat.isSystem && (
                                        <button
                                          onClick={() => handleDeleteFeature(feat.key)}
                                          className="cursor-pointer border-none bg-transparent p-1 text-red-500 hover:opacity-80"
                                          title="Delete custom feature"
                                        >
                                          <Trash2 size={13} />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {/* TAB 2: ROLE PERMISSION MATRIX */}
      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {activeTab === 'matrix' && !loading && (
        <section>
          <div className="mb-3.5 text-[0.86rem] text-muted">
            Click on permissions to toggle access per role. Changes apply immediately across the entire workspace.
          </div>

          <div className="overflow-auto rounded-[14px] border border-border bg-surface shadow-sm">
            <table className="w-full min-w-[600px] border-collapse">
              <thead>
                <tr>
                  <th className={`${TH_CLASS} sticky left-0 z-[3] min-w-[140px] max-w-[160px] border-r border-border md:min-w-[220px] md:max-w-none`}>Feature Key</th>
                  {roles.map(r => (
                    <th key={r.role} className={`${TH_CLASS} min-w-[150px] text-center`}>
                      <div className="flex flex-col items-center gap-[3px]">
                        <span>{r.displayName}</span>
                        <code className="font-mono text-[0.66rem] font-semibold text-primary">{r.role}</code>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {features.map(feat => (
                  <tr key={feat.key} className="transition-colors hover:bg-slate-500/6">
                    <td className={`${TD_CLASS} sticky left-0 z-[2] min-w-[140px] max-w-[160px] border-r border-border bg-surface md:min-w-[220px] md:max-w-none`}>
                      <div className="leading-[1.3] font-semibold text-foreground">{feat.name}</div>
                      <code className={KEY_BADGE}>{feat.key}</code>
                    </td>

                    {roles.map(r => {
                      const isSuper = r.role === 'SUPER_ADMIN' || r.role === 'ADMIN' || r.role === 'DEVELOPER';
                      const allowed = isSuper ? PERMISSION_ACTIONS : (r.permissions?.[feat.key] || []);

                      return (
                        <td key={r.role} className={`${TD_CLASS} text-center`}>
                          <div className="mx-auto grid max-w-[148px] grid-cols-[repeat(2,minmax(60px,1fr))] gap-[5px]">
                            {PERMISSION_ACTIONS.slice(0, 4).map(action => {
                              const isChecked = allowed.includes(action);
                              const pillClass = isSuper
                                ? 'cursor-not-allowed border-blue-500/35 bg-blue-500/12 text-blue-500'
                                : isChecked
                                  ? 'cursor-pointer border-emerald-500/45 bg-emerald-500/14 text-emerald-500'
                                  : 'cursor-pointer border-border bg-canvas text-muted hover:border-muted hover:text-foreground';

                              return (
                                <button
                                  key={action}
                                  disabled={isSuper}
                                  onClick={() => handleToggleMatrixPermission(r.role, feat.key, action)}
                                  className={`rounded-md border px-1.5 py-[5px] text-center text-[0.66rem] font-bold tracking-[0.02em] transition-colors duration-150 ${pillClass}`}
                                  title={isSuper ? 'Locked for Admin Role' : `${action} permission for ${r.displayName}`}
                                >
                                  {action}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {/* TAB 3: ROLE DEFINITIONS */}
      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {activeTab === 'roles' && !loading && (
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-[0.86rem] text-muted">Manage user roles and authorization hierarchies.</p>
            <button onClick={() => setShowAddRoleModal(true)} className={BTN_PRIMARY}>
              <Plus size={14} /> Add Custom Role
            </button>
          </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
            {roles.map(r => (
              <div key={r.role} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-[18px]">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
                    <Shield size={20} />
                  </div>
                  <div>
                    <h3 className="m-0 text-[0.95rem] font-bold">{r.displayName}</h3>
                    <code className="text-[0.75rem] text-muted">{r.role}</code>
                  </div>
                  {r.isSystem && <span className="ml-auto rounded bg-foreground/8 px-1.5 py-0.5 text-[0.65rem] font-bold text-foreground">SYSTEM</span>}
                </div>

                <p className="m-0 text-[0.8rem] leading-[1.4] text-muted">{r.description || 'Standard role permissions.'}</p>

                <div className="mt-auto border-t border-border/60 pt-2.5 text-[0.75rem] font-semibold text-emerald-500">
                  <span>
                    {r.role === 'SUPER_ADMIN' ? 'ALL PERMISSIONS' : `${Object.keys(r.permissions || {}).length} configured features`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {/* TAB 4: AUDIT TRAIL LOGS */}
      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {activeTab === 'audit' && !loading && (
        <section>
          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full min-w-[600px] border-collapse">
              <thead>
                <tr>
                  <th className={TH_CLASS} style={{ width: '18%' }}>Timestamp</th>
                  <th className={TH_CLASS} style={{ width: '16%' }}>Actor</th>
                  <th className={TH_CLASS} style={{ width: '18%' }}>Action</th>
                  <th className={TH_CLASS} style={{ width: '16%' }}>Target</th>
                  <th className={TH_CLASS}>Details</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length === 0 ? (
                  <tr><td colSpan={5} className="p-[30px] text-center text-sm text-muted">No audit history records found yet.</td></tr>
                ) : (
                  auditLogs.map((logItem, idx) => (
                    <tr key={logItem._id || idx} className="transition-colors hover:bg-slate-500/6">
                      <td className={TD_CLASS}>{new Date(logItem.createdAt).toLocaleString()}</td>
                      <td className={TD_CLASS}><strong>{logItem.actor}</strong></td>
                      <td className={TD_CLASS}><span className="rounded-md bg-primary/12 px-2 py-0.5 text-[0.72rem] font-bold text-primary">{logItem.action}</span></td>
                      <td className={TD_CLASS}><code className={KEY_BADGE}>{logItem.targetKey}</code></td>
                      <td className={`${TD_CLASS} text-muted`}>{logItem.details || '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {/* TAB 5: GLOBAL EMERGENCY KILL SWITCHES */}
      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {activeTab === 'killswitch' && !loading && (
        <section>
          <div className="mb-5 flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-[18px] py-3.5 text-red-500">
            <AlertTriangle size={20} className="shrink-0" />
            <div>
              <strong className="block text-[0.95rem]">Emergency Kill Switches</strong>
              <p className="m-0 mt-0.5 text-[0.85rem] text-red-400">Disabling a top-level module instantly shuts down all its child features, routes, and APIs across all users.</p>
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
            {features.filter(f => !f.parentKey).map(rootFeat => (
              <div
                key={rootFeat.key}
                className={`flex flex-col gap-3 rounded-xl border p-5 ${
                  !rootFeat.enabled ? 'border-red-500/40 bg-red-500/4' : 'border-border bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="m-0 text-base font-bold">{rootFeat.name}</h3>
                  <code className="text-[0.75rem] text-muted">{rootFeat.key}</code>
                </div>

                <p className="m-0 text-[0.8rem] text-muted">{rootFeat.description}</p>

                <div>
                  <button
                    onClick={() => handleQuickToggle(rootFeat, 'enabled')}
                    className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg p-2.5 text-[0.85rem] font-bold transition-all duration-200 ${
                      rootFeat.enabled
                        ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-500'
                        : 'border-none bg-red-500 text-white'
                    }`}
                  >
                    <Power size={15} />
                    <span>{rootFeat.enabled ? 'MODULE ENABLED' : 'MODULE DISABLED (KILLED)'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {/* CONFIGURE MODAL */}
      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {configuringFeature && editForm && (
        <div className={MODAL_BACKDROP} onClick={() => setConfiguringFeature(null)}>
          <div className={MODAL_CARD} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-2 text-base font-bold">
                <Sliders size={18} />
                <span>Configure Feature: {configuringFeature.name}</span>
              </div>
              <button className="cursor-pointer border-none bg-transparent text-muted hover:text-foreground" onClick={() => setConfiguringFeature(null)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveConfiguredFeature}>
              <div className="flex max-h-[70dvh] flex-col gap-3.5 overflow-y-auto p-3.5 md:p-5">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Display Name</label>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    required
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Description</label>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    value={editForm.description || ''}
                    onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[0.8rem] font-semibold text-muted">Global Status</label>
                    <select
                      className={INPUT_CLASS}
                      value={editForm.status}
                      onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    >
                      <option value="active">Active (Normal)</option>
                      <option value="disabled">Disabled (Hidden / Blocked)</option>
                      <option value="maintenance">Maintenance Mode</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[0.8rem] font-semibold text-muted">Enabled Switch</label>
                    <div className="mt-2">
                      <label className={SWITCH_WRAP}>
                        <input
                          type="checkbox"
                          className="peer h-0 w-0 opacity-0"
                          checked={editForm.enabled}
                          onChange={(e) => setEditForm({ ...editForm, enabled: e.target.checked })}
                        />
                        <span className={SWITCH_SLIDER} />
                      </label>
                    </div>
                  </div>
                </div>

                {editForm.status === 'maintenance' && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[0.8rem] font-semibold text-muted">Custom Maintenance Message</label>
                    <textarea
                      rows={2}
                      className={INPUT_CLASS}
                      value={editForm.maintenanceMessage || ''}
                      onChange={(e) => setEditForm({ ...editForm, maintenanceMessage: e.target.value })}
                    />
                  </div>
                )}

                {/* Device Access Checkboxes */}
                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Supported Device Platforms</label>
                  <div className="flex flex-wrap gap-2.5 rounded-md border border-border bg-canvas px-3.5 py-2.5 sm:gap-4">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[0.85rem] font-semibold">
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={editForm.devices?.desktop !== false}
                        onChange={(e) => setEditForm({
                          ...editForm,
                          devices: { ...editForm.devices, desktop: e.target.checked }
                        })}
                      />
                      <Monitor size={15} /> Desktop
                    </label>

                    <label className="flex cursor-pointer items-center gap-1.5 text-[0.85rem] font-semibold">
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={editForm.devices?.tablet !== false}
                        onChange={(e) => setEditForm({
                          ...editForm,
                          devices: { ...editForm.devices, tablet: e.target.checked }
                        })}
                      />
                      <Tablet size={15} /> Tablet
                    </label>

                    <label className="flex cursor-pointer items-center gap-1.5 text-[0.85rem] font-semibold">
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={editForm.devices?.mobile !== false}
                        onChange={(e) => setEditForm({
                          ...editForm,
                          devices: { ...editForm.devices, mobile: e.target.checked }
                        })}
                      />
                      <Smartphone size={15} /> Mobile
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-border px-5 py-3.5">
                <button type="button" className={BTN_SECONDARY} onClick={() => setConfiguringFeature(null)}>
                  Cancel
                </button>
                <button type="submit" className={BTN_PRIMARY} disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {/* NEW FEATURE MODAL */}
      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {showAddFeatureModal && (
        <div className={MODAL_BACKDROP} onClick={() => setShowAddFeatureModal(false)}>
          <div className={MODAL_CARD} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-2 text-base font-bold">
                <Plus size={18} />
                <span>Register New Feature Key</span>
              </div>
              <button className="cursor-pointer border-none bg-transparent text-muted hover:text-foreground" onClick={() => setShowAddFeatureModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateFeature}>
              <div className="flex max-h-[70dvh] flex-col gap-3.5 overflow-y-auto p-3.5 md:p-5">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Feature Key (e.g. <code>chat.polls</code>, <code>dashboard.analytics</code>)</label>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    placeholder="module.feature_name"
                    value={newFeatureForm.key}
                    onChange={(e) => setNewFeatureForm({ ...newFeatureForm, key: e.target.value })}
                    required
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Display Name</label>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    placeholder="Feature Name"
                    value={newFeatureForm.name}
                    onChange={(e) => setNewFeatureForm({ ...newFeatureForm, name: e.target.value })}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[0.8rem] font-semibold text-muted">Module</label>
                    <input
                      type="text"
                      className={INPUT_CLASS}
                      placeholder="chat, project, officeboard..."
                      value={newFeatureForm.module}
                      onChange={(e) => setNewFeatureForm({ ...newFeatureForm, module: e.target.value })}
                      required
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[0.8rem] font-semibold text-muted">Parent Key (Optional)</label>
                    <input
                      type="text"
                      className={INPUT_CLASS}
                      placeholder="e.g. chat"
                      value={newFeatureForm.parentKey}
                      onChange={(e) => setNewFeatureForm({ ...newFeatureForm, parentKey: e.target.value })}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Description</label>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    placeholder="Brief description of the feature"
                    value={newFeatureForm.description}
                    onChange={(e) => setNewFeatureForm({ ...newFeatureForm, description: e.target.value })}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-border px-5 py-3.5">
                <button type="button" className={BTN_SECONDARY} onClick={() => setShowAddFeatureModal(false)}>
                  Cancel
                </button>
                <button type="submit" className={BTN_PRIMARY} disabled={saving}>
                  {saving ? 'Registering...' : 'Register Feature'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {/* NEW ROLE MODAL */}
      {/* ─────────────────────────────────────────────────────────────────────────── */}
      {showAddRoleModal && (
        <div className={MODAL_BACKDROP} onClick={() => setShowAddRoleModal(false)}>
          <div className={MODAL_CARD} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-2 text-base font-bold">
                <Shield size={18} />
                <span>Create New Custom Role</span>
              </div>
              <button className="cursor-pointer border-none bg-transparent text-muted hover:text-foreground" onClick={() => setShowAddRoleModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateRole}>
              <div className="flex max-h-[70dvh] flex-col gap-3.5 overflow-y-auto p-3.5 md:p-5">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Role Identifier (e.g. <code>SUPPORT_AGENT</code>, <code>ANALYST</code>)</label>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    placeholder="ROLE_NAME"
                    value={newRoleForm.role}
                    onChange={(e) => setNewRoleForm({ ...newRoleForm, role: e.target.value })}
                    required
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Display Name</label>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    placeholder="Support Agent"
                    value={newRoleForm.displayName}
                    onChange={(e) => setNewRoleForm({ ...newRoleForm, displayName: e.target.value })}
                    required
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8rem] font-semibold text-muted">Description</label>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    placeholder="Role responsibilities and access scope"
                    value={newRoleForm.description}
                    onChange={(e) => setNewRoleForm({ ...newRoleForm, description: e.target.value })}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-border px-5 py-3.5">
                <button type="button" className={BTN_SECONDARY} onClick={() => setShowAddRoleModal(false)}>
                  Cancel
                </button>
                <button type="submit" className={BTN_PRIMARY} disabled={saving}>
                  {saving ? 'Creating...' : 'Create Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
