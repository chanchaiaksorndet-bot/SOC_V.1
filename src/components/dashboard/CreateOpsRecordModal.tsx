import React from 'react';
import { X } from 'lucide-react';

export interface PtwFormState {
  permit_type: string;
  shift: string;
  site_id: string;
  location_id: string;
  work_description: string;
  performing_authority: string;
  simops_conflict: string;
  isolation_loto: string;
}

export interface AuditFormState {
  site_id: string;
  area_zone: string;
  audit_type: string;
  finding_type: string;
  finding_description: string;
  risk_rating: string;
  action_owner: string;
}

interface CreateOpsRecordModalProps {
  mode: 'ptw' | 'audit';
  crudBusy: boolean;
  ptwForm: PtwFormState;
  setPtwForm: React.Dispatch<React.SetStateAction<PtwFormState>>;
  auditForm: AuditFormState;
  setAuditForm: React.Dispatch<React.SetStateAction<AuditFormState>>;
  onSubmitPtw: (e: React.FormEvent) => void;
  onSubmitAudit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function CreateOpsRecordModal({
  mode,
  crudBusy,
  ptwForm,
  setPtwForm,
  auditForm,
  setAuditForm,
  onSubmitPtw,
  onSubmitAudit,
  onClose,
}: CreateOpsRecordModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="bg-[#0C1D30] text-white px-5 py-3.5 flex items-center justify-between">
          <h3 className="text-sm font-semibold">
            {mode === 'ptw' ? 'New Permit to Work (PTW)' : 'New SSHE Audit Finding'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'ptw' ? (
          <form onSubmit={onSubmitPtw} className="p-5 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Permit Type</label>
                <select
                  value={ptwForm.permit_type}
                  onChange={(e) => setPtwForm((f) => ({ ...f, permit_type: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                >
                  {[
                    'Cold Work',
                    'Hot Work',
                    'Working at Height',
                    'Lifting Operations',
                    'Electrical / LOTO',
                    'Confined Space',
                    'Pressure Testing',
                  ].map((pt) => (
                    <option key={pt} value={pt}>
                      {pt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Shift</label>
                <select
                  value={ptwForm.shift}
                  onChange={(e) => setPtwForm((f) => ({ ...f, shift: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                >
                  <option value="Day">Day</option>
                  <option value="Night">Night</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Site ID</label>
                <select
                  value={ptwForm.site_id}
                  onChange={(e) => setPtwForm((f) => ({ ...f, site_id: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                >
                  <option value="MM-434">MM-434</option>
                  <option value="RIG-BRAVO">RIG-BRAVO</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Location ID</label>
                <input
                  type="text"
                  required
                  value={ptwForm.location_id}
                  onChange={(e) => setPtwForm((f) => ({ ...f, location_id: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Work Description</label>
              <textarea
                required
                rows={3}
                value={ptwForm.work_description}
                onChange={(e) => setPtwForm((f) => ({ ...f, work_description: e.target.value }))}
                placeholder="Describe scope of work and barriers..."
                className="w-full rounded-md border border-slate-300 px-2.5 py-2"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Performing Auth.</label>
                <input
                  type="text"
                  required
                  value={ptwForm.performing_authority}
                  onChange={(e) =>
                    setPtwForm((f) => ({ ...f, performing_authority: e.target.value }))
                  }
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">SIMOPS</label>
                <select
                  value={ptwForm.simops_conflict}
                  onChange={(e) => setPtwForm((f) => ({ ...f, simops_conflict: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                >
                  <option value="No">No</option>
                  <option value="Checked / Mitigated">Checked / Mitigated</option>
                  <option value="Hold - Review">Hold - Review</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Isolation / LOTO</label>
                <select
                  value={ptwForm.isolation_loto}
                  onChange={(e) => setPtwForm((f) => ({ ...f, isolation_loto: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                >
                  <option value="Not Required">Not Required</option>
                  <option value="Required & Verified">Required & Verified</option>
                  <option value="Pending Verification">Pending Verification</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-md border border-slate-300 text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={crudBusy}
                className="px-4 py-2 rounded-md bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {crudBusy ? 'Saving...' : 'Create PTW'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={onSubmitAudit} className="p-5 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Audit Type</label>
                <input
                  type="text"
                  required
                  value={auditForm.audit_type}
                  onChange={(e) => setAuditForm((f) => ({ ...f, audit_type: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Area / Zone</label>
                <input
                  type="text"
                  required
                  value={auditForm.area_zone}
                  onChange={(e) => setAuditForm((f) => ({ ...f, area_zone: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Finding Type</label>
                <select
                  value={auditForm.finding_type}
                  onChange={(e) => setAuditForm((f) => ({ ...f, finding_type: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                >
                  <option value="Compliant">Compliant</option>
                  <option value="Observation">Observation</option>
                  <option value="Minor Non-Conformance">Minor Non-Conformance</option>
                  <option value="Major Non-Conformance">Major Non-Conformance</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Risk Rating</label>
                <select
                  value={auditForm.risk_rating}
                  onChange={(e) => setAuditForm((f) => ({ ...f, risk_rating: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Action Owner</label>
                <input
                  type="text"
                  required
                  value={auditForm.action_owner}
                  onChange={(e) => setAuditForm((f) => ({ ...f, action_owner: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Finding Description</label>
              <textarea
                required
                rows={3}
                value={auditForm.finding_description}
                onChange={(e) =>
                  setAuditForm((f) => ({ ...f, finding_description: e.target.value }))
                }
                placeholder="Record objective audit evidence..."
                className="w-full rounded-md border border-slate-300 px-2.5 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-md border border-slate-300 text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={crudBusy}
                className="px-4 py-2 rounded-md bg-teal-600 text-white font-semibold hover:bg-teal-700 disabled:opacity-50"
              >
                {crudBusy ? 'Saving...' : 'Create Audit'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
