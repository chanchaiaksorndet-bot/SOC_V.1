import React, { useState } from 'react';
import { BookOpen, MapPin, Plus, RotateCcw, Shield, Trash2, Users } from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { DEMO_USERS } from '../data/seedData';
import type { ReportCadence } from '../types/soc';

export default function AdminSettingsPage() {
  const {
    activeUser,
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
          <h2 className="text-lg font-semibold text-slate-900">ตั้งค่าระบบ คลังศัพท์ SSHE พื้นที่ และสิทธิ์บัญชี</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            สิทธิ์ดูแลบัญชีไม่ให้สิทธิ์อ่านข้อความบัตรทุกใบโดยอัตโนมัติ · การเพิ่มคลังศัพท์จะมีผลทันทีกับ Gemini AI OCR และ Translation
          </p>
        </div>

        <button
          type="button"
          onClick={resetDemoData}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          รีเซ็ตชุดสาธิต 30 ใบ
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {(
          [
            { id: 'glossary', label: `คลังศัพท์ SSHE (${glossary.length})`, icon: BookOpen },
            { id: 'locations', label: `พื้นที่แท่น (${locations.length})`, icon: MapPin },
            { id: 'recipients', label: `ผู้รับรายงาน (${recipients.length})`, icon: Users },
            { id: 'accounts', label: 'บัญชีและขอบเขตสิทธิ์', icon: Shield },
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
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-xs font-semibold text-slate-900">
            ตารางบัญชีสาธิตและขอบเขตสิทธิ์ตามพิมพ์เขียวหน้า 3 (Separation of Duties & Multi-Rig Scope)
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">ชื่อบัญชี</th>
                <th className="py-2.5 px-4">บทบาท</th>
                <th className="py-2.5 px-4">ขอบเขตแท่น</th>
                <th className="py-2.5 px-4">ข้อจำกัดสิทธิ์</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {DEMO_USERS.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{u.name}</td>
                  <td className="py-2.5 px-4 text-slate-700">{u.roleLabelTh}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-700">{u.siteId}</td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {u.role === 'crew' && 'ดูและยืนยันได้เฉพาะบัตรของตนเองในแท่นที่สังกัด'}
                    {u.role === 'sshe_reviewer' && 'ตรวจรับรองบัตรและติดตาม Actions เฉพาะแท่นที่ได้รับสิทธิ์'}
                    {u.role === 'sshe_admin' && 'ตรวจรับรองบัตร สร้าง/อนุมัติส่งรายงาน และตั้งค่าคลังศัพท์'}
                    {u.role === 'executive' && 'ดู Dashboard ทุกแท่น (ซ่อนชื่อผู้เขียนและภาพต้นฉบับโดยค่าเริ่มต้น)'}
                    {u.role === 'it_settings' && 'จัดการบัญชี/สิทธิ์เท่านั้น — ไม่ได้รับสิทธิ์อ่านข้อความบัตร SOC อัตโนมัติ'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
