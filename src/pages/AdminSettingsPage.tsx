import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, MapPin, Plus, RotateCcw, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { DEMO_USERS } from '../data/seedData';
import { apiUrl, getApiHeaders } from '../lib/api';
import { useUiLanguage } from '../lib/i18n';
import type { ReportCadence, ShiftCode, UserRole } from '../types/soc';

interface DbUserDto {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  roleLabelTh: string;
  siteId: string;
  shift: ShiftCode;
  isActive: boolean;
  lastLoginAt?: string;
}

export default function AdminSettingsPage() {
  const { t } = useUiLanguage();
  const {
    activeUser,
    storageMode,
    glossary,
    locations,
    recipients,
    addGlossaryEntry,
    removeGlossaryEntry,
    addLocationNode,
    addRecipient,
    removeRecipient,
    resetDemoData,
  } = useSocStore();

  const [tab, setTab] = useState<'glossary' | 'locations' | 'recipients' | 'accounts'>('glossary');

  // Glossary form
  const [term, setTerm] = useState('');
  const [th, setTh] = useState('');
  const [en, setEn] = useState('');
  const [ms, setMs] = useState('');
  const [context, setContext] = useState('');

  // Location form
  const [zoneGroup, setZoneGroup] = useState<'Rig' | 'รอบแท่น' | 'Supply Vessel'>('Rig');
  const [code, setCode] = useState('');
  const [subTh, setSubTh] = useState('');
  const [subEn, setSubEn] = useState('');
  const [subMs, setSubMs] = useState('');

  // Recipient form
  const [recName, setRecName] = useState('');
  const [recRole, setRecRole] = useState('');
  const [recEmail, setRecEmail] = useState('');
  const [recCadence, setRecCadence] = useState<ReportCadence>('Daily');

  // Real PostgreSQL User Account Management (Phase 2)
  const [dbUsers, setDbUsers] = useState<DbUserDto[]>([]);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('crew');
  const [newUserSite, setNewUserSite] = useState('RIG-ALPHA');
  const [newUserShift, setNewUserShift] = useState<ShiftCode>('Day');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [accountNotice, setAccountNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const actorHeaders = useMemo(
    () => getApiHeaders({ id: activeUser.id, name: activeUser.name, role: activeUser.role, siteId: activeUser.siteId }),
    [activeUser.id, activeUser.name, activeUser.role, activeUser.siteId]
  );

  const loadDbUsers = async () => {
    if (storageMode !== 'postgres') return;
    try {
      const res = await fetch(apiUrl('/api/auth/users'), { headers: actorHeaders, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.users)) setDbUsers(data.users);
      }
    } catch {
      // ignore network error
    }
  };

  useEffect(() => {
    if (tab === 'accounts' && storageMode === 'postgres') {
      void loadDbUsers();
    }
  }, [tab, storageMode, activeUser.id]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountNotice(null);
    if (!newUserEmail.trim() || !newUserName.trim() || newUserPassword.length < 8) {
      setAccountNotice({ type: 'error', text: 'กรุณากรอกอีเมล ชื่อ และรหัสผ่านอย่างน้อย 8 ตัวอักษร' });
      return;
    }
    const res = await fetch(apiUrl('/api/auth/users'), {
      method: 'POST',
      headers: actorHeaders,
      credentials: 'include',
      body: JSON.stringify({
        email: newUserEmail.trim(),
        name: newUserName.trim(),
        role: newUserRole,
        site_id: newUserSite,
        shift: newUserShift,
        password: newUserPassword,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAccountNotice({ type: 'error', text: data.error || 'สร้างบัญชีไม่สำเร็จ' });
      return;
    }
    setNewUserEmail('');
    setNewUserName('');
    setNewUserPassword('');
    setAccountNotice({ type: 'success', text: `สร้างบัญชี ${data.user.email} (${data.user.roleLabelTh}) ลง PostgreSQL เรียบร้อย` });
    await loadDbUsers();
  };

  const handleToggleUserStatus = async (userId: string, nextActive: boolean) => {
    const res = await fetch(apiUrl(`/api/auth/users/${encodeURIComponent(userId)}/status`), {
      method: 'PATCH',
      headers: actorHeaders,
      credentials: 'include',
      body: JSON.stringify({ is_active: nextActive }),
    });
    if (res.ok) {
      setAccountNotice({
        type: 'success',
        text: nextActive ? 'เปิดใช้งานบัญชีแล้ว' : 'ระงับการใช้งานบัญชีแล้ว',
      });
      await loadDbUsers();
    }
  };

  if (activeUser.role !== 'sshe_admin' && activeUser.role !== 'it_settings') {
    return (
      <div className="max-w-3xl bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">หน้านี้สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin / IT Settings)</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          สลับบทบาทด้านบนเป็น &ldquo;ผู้ดูแลรายงาน SSHE&rdquo; หรือ &ldquo;ผู้ดูแลบัญชี (Settings เท่านั้น)&rdquo; เพื่อจัดการคลังศัพท์ พื้นที่ และบัญชีผู้ใช้
        </p>
      </div>
    );
  }

  const handleAddGlossary = (e: React.FormEvent) => {
    e.preventDefault();
    if (!term.trim() || !en.trim()) return;
    addGlossaryEntry({
      term: term.trim(),
      th: th.trim() || term.trim(),
      en: en.trim(),
      ms: ms.trim() || term.trim(),
      context: context.trim() || 'ศัพท์มาตรฐานที่รับรองโดย SSHE',
      approvedBy: activeUser.name,
    });
    setTerm('');
    setTh('');
    setEn('');
    setMs('');
    setContext('');
  };

  const handleAddLocation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !subTh.trim()) return;
    addLocationNode({
      siteId: activeUser.siteId === 'ALL' ? 'RIG-ALPHA' : activeUser.siteId,
      zoneGroup,
      code: code.trim().toUpperCase(),
      subAreaTh: subTh.trim(),
      subAreaEn: subEn.trim() || subTh.trim(),
      subAreaMs: subMs.trim() || subTh.trim(),
    });
    setCode('');
    setSubTh('');
    setSubEn('');
    setSubMs('');
  };

  const handleAddRecipient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!recName.trim() || !recEmail.trim()) return;
    addRecipient({
      name: recName.trim(),
      role: recRole.trim() || 'SSHE Stakeholder',
      email: recEmail.trim(),
      site_id: activeUser.siteId === 'ALL' ? 'RIG-ALPHA' : activeUser.siteId,
      cadences: [recCadence],
    });
    setRecName('');
    setRecRole('');
    setRecEmail('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{t.pages.adminSettings.title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{t.pages.adminSettings.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={resetDemoData}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {t.pages.adminSettings.resetDemoBtn}
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {(
          [
            { id: 'glossary', label: `${t.pages.adminSettings.tabGlossary} (${glossary.length})`, icon: BookOpen },
            { id: 'locations', label: `${t.pages.adminSettings.tabLocations} (${locations.length})`, icon: MapPin },
            { id: 'recipients', label: `${t.pages.adminSettings.tabRecipients} (${recipients.length})`, icon: Users },
            { id: 'accounts', label: t.pages.adminSettings.tabAccounts, icon: Shield },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Glossary Tab */}
      {tab === 'glossary' && (
        <div className="space-y-5">
          <form onSubmit={handleAddGlossary} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-xs font-semibold text-slate-900">เพิ่มคำศัพท์ที่ SSHE รับรอง (ส่งเข้า Prompt AI อัตโนมัติ)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <input
                type="text"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="คำหลัก (เช่น tag line)"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                value={th}
                onChange={(e) => setTh(e.target.value)}
                placeholder="คำไทย (เช่น เชือกประคอง)"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                value={en}
                onChange={(e) => setEn(e.target.value)}
                placeholder="คำอังกฤษรับรอง"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                value={ms}
                onChange={(e) => setMs(e.target.value)}
                placeholder="คำมลายู"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#0F2942] text-white text-xs font-semibold py-1.5 hover:bg-[#163858]"
              >
                <Plus className="w-3.5 h-3.5" />
                เพิ่มศัพท์
              </button>
            </div>
            <input
              type="text"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="คำอธิบายบริบทและข้อควรระวังในการแปล (ไม่บังคับ)"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Term</th>
                    <th className="py-2.5 px-4">ไทย (TH)</th>
                    <th className="py-2.5 px-4">English (Approved)</th>
                    <th className="py-2.5 px-4">Melayu (MS)</th>
                    <th className="py-2.5 px-4">บริบท SSHE</th>
                    <th className="py-2.5 px-4 text-right">ลบ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {glossary.map((g) => (
                    <tr key={g.id}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#0F2942] whitespace-nowrap">{g.term}</td>
                      <td className="py-2.5 px-4 text-slate-800">{g.th}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{g.en}</td>
                      <td className="py-2.5 px-4 text-slate-700">{g.ms}</td>
                      <td className="py-2.5 px-4 text-slate-500 max-w-xs">{g.context}</td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => removeGlossaryEntry(g.id)}
                          className="text-slate-400 hover:text-red-700"
                          aria-label={`ลบ ${g.term}`}
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Locations Tab */}
      {tab === 'locations' && (
        <div className="space-y-5">
          <form onSubmit={handleAddLocation} className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-6 gap-3">
            <select
              value={zoneGroup}
              onChange={(e) => setZoneGroup(e.target.value as 'Rig' | 'รอบแท่น' | 'Supply Vessel')}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="Rig">Rig</option>
              <option value="รอบแท่น">รอบแท่น</option>
              <option value="Supply Vessel">Supply Vessel</option>
            </select>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="รหัส (เช่น SH-01)"
              className="rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
            />
            <input
              type="text"
              value={subTh}
              onChange={(e) => setSubTh(e.target.value)}
              placeholder="ชื่อพื้นที่ไทย"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={subEn}
              onChange={(e) => setSubEn(e.target.value)}
              placeholder="English Name"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={subMs}
              onChange={(e) => setSubMs(e.target.value)}
              placeholder="Nama Melayu"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="rounded-md bg-[#0F2942] text-white text-xs font-semibold py-1.5 hover:bg-[#163858]"
            >
              เพิ่มพื้นที่
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">แท่น / กลุ่ม</th>
                  <th className="py-2.5 px-4">รหัสพื้นที่</th>
                  <th className="py-2.5 px-4">ภาษาไทย</th>
                  <th className="py-2.5 px-4">English</th>
                  <th className="py-2.5 px-4">Bahasa Melayu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {locations.map((loc) => (
                  <tr key={loc.id}>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      <span className="font-mono text-[11px] text-slate-500">{loc.siteId}</span> · {loc.zoneGroup}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{loc.code}</td>
                    <td className="py-2.5 px-4 text-slate-800">{loc.subAreaTh}</td>
                    <td className="py-2.5 px-4 text-slate-700">{loc.subAreaEn}</td>
                    <td className="py-2.5 px-4 text-slate-700">{loc.subAreaMs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recipients Tab */}
      {tab === 'recipients' && (
        <div className="space-y-5">
          <form onSubmit={handleAddRecipient} className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              type="text"
              value={recName}
              onChange={(e) => setRecName(e.target.value)}
              placeholder="ชื่อผู้รับ / ตำแหน่ง"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={recRole}
              onChange={(e) => setRecRole(e.target.value)}
              placeholder="บทบาท"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
            <input
              type="email"
              value={recEmail}
              onChange={(e) => setRecEmail(e.target.value)}
              placeholder="email@offshore-ops.example"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
            <select
              value={recCadence}
              onChange={(e) => setRecCadence(e.target.value as ReportCadence)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="Daily">Daily</option>
              <option value="Weekly">Weekly</option>
              <option value="Monthly">Monthly</option>
            </select>
            <button
              type="submit"
              className="rounded-md bg-[#0F2942] text-white text-xs font-semibold py-1.5 hover:bg-[#163858]"
            >
              เพิ่มผู้รับ
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">ชื่อผู้รับ</th>
                  <th className="py-2.5 px-4">บทบาท</th>
                  <th className="py-2.5 px-4">อีเมล</th>
                  <th className="py-2.5 px-4">แท่น / รอบส่ง</th>
                  <th className="py-2.5 px-4 text-right">ลบ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recipients.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{r.name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{r.role}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-800">{r.email}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {r.site_id} · {r.cadences.join(', ')}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => removeRecipient(r.id)}
                        className="text-slate-400 hover:text-red-700"
                        aria-label={`ลบ ${r.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Accounts & RBAC Policy Tab */}
      {tab === 'accounts' && (
        <div className="space-y-5">
          {accountNotice && (
            <div
              className={`rounded-lg px-4 py-2.5 text-xs border ${
                accountNotice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-red-50 border-red-200 text-red-950'
              }`}
            >
              {accountNotice.text}
            </div>
          )}

          {storageMode === 'postgres' && (
            <form onSubmit={handleCreateUser} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <UserPlus className="w-4 h-4 text-[#0F2942]" />
                สร้างบัญชีผู้ใช้ใหม่ลง PostgreSQL (เข้ารหัสรหัสผ่านด้วย scrypt)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                <input
                  type="email"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="อีเมล (user@rig.local)"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="ชื่อ-สกุล / ตำแหน่ง"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="crew">พนักงานหน้างาน (Crew)</option>
                  <option value="sshe_reviewer">ผู้ตรวจ SSHE</option>
                  <option value="sshe_admin">SSHE Admin</option>
                  <option value="executive">ผู้บริหาร (OIM)</option>
                  <option value="it_settings">IT Settings เท่านั้น</option>
                </select>
                <select
                  value={newUserSite}
                  onChange={(e) => setNewUserSite(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                >
                  <option value="RIG-ALPHA">RIG-ALPHA</option>
                  <option value="RIG-BRAVO">RIG-BRAVO</option>
                  <option value="ALL">ALL</option>
                </select>
                <input
                  type="password"
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="รหัสผ่าน (≥ 8 ตัวอักษร)"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 rounded-md bg-[#0F2942] text-white text-xs font-semibold py-1.5 hover:bg-[#163858]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  สร้างบัญชี
                </button>
              </div>
              <div className="flex items-center gap-4 text-[11px] text-slate-500">
                <span>กะเริ่มต้น:</span>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="new-user-shift"
                    checked={newUserShift === 'Day'}
                    onChange={() => setNewUserShift('Day')}
                  />
                  กะเช้า (Day)
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="new-user-shift"
                    checked={newUserShift === 'Night'}
                    onChange={() => setNewUserShift('Night')}
                  />
                  กะดึก (Night)
                </label>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 text-xs font-semibold text-slate-900">
              {storageMode === 'postgres' && dbUsers.length > 0
                ? `บัญชีผู้ใช้ใน PostgreSQL (${dbUsers.length} บัญชี) — Separation of Duties & Multi-Rig Scope`
                : 'ตารางบัญชีสาธิตและขอบเขตสิทธิ์ตามพิมพ์เขียวหน้า 3 (Separation of Duties & Multi-Rig Scope)'}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">ชื่อบัญชี / อีเมล</th>
                    <th className="py-2.5 px-4">บทบาท</th>
                    <th className="py-2.5 px-4">ขอบเขตแท่น</th>
                    <th className="py-2.5 px-4">ข้อจำกัดสิทธิ์</th>
                    {storageMode === 'postgres' && dbUsers.length > 0 && (
                      <th className="py-2.5 px-4 text-right">สถานะบัญชี</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(storageMode === 'postgres' && dbUsers.length > 0 ? dbUsers : DEMO_USERS).map((u) => {
                    const isDb = 'email' in u;
                    return (
                      <tr key={u.id}>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{u.name}</div>
                          {isDb && <div className="font-mono text-[11px] text-slate-500">{u.email}</div>}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{u.roleLabelTh}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-700">{u.siteId}</td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {u.role === 'crew' && 'ดูและยืนยันได้เฉพาะบัตรของตนเองในแท่นที่สังกัด'}
                          {u.role === 'sshe_reviewer' && 'ตรวจรับรองบัตรและติดตาม Actions เฉพาะแท่นที่ได้รับสิทธิ์'}
                          {u.role === 'sshe_admin' && 'ตรวจรับรองบัตร สร้าง/อนุมัติส่งรายงาน และตั้งค่าคลังศัพท์'}
                          {u.role === 'executive' && 'ดู Dashboard ทุกแท่น (ซ่อนชื่อผู้เขียนและภาพต้นฉบับโดยค่าเริ่มต้น)'}
                          {u.role === 'it_settings' && 'จัดการบัญชี/สิทธิ์เท่านั้น — ไม่ได้รับสิทธิ์อ่านข้อความบัตร SOC อัตโนมัติ'}
                        </td>
                        {storageMode === 'postgres' && isDb && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => void handleToggleUserStatus(u.id, !u.isActive)}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold border ${
                                u.isActive
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                              }`}
                            >
                              {u.isActive ? 'ใช้งานอยู่ (คลิกระงับ)' : 'ระงับแล้ว (คลิกเปิด)'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
