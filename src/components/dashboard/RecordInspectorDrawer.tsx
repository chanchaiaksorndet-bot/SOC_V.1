import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  X,
} from 'lucide-react';
import { badgeClass, type FeedTab, type RealtimeDashboardLabels } from './realtimeTypes';

interface RecordInspectorDrawerProps {
  activeDetailRow: Record<string, unknown>;
  activeDetailId: string;
  selectedRecordIdx: number;
  totalFilteredRows: number;
  isDetailOverdue: boolean;
  canManageOps: boolean;
  feedTab: FeedTab;
  crudBusy: boolean;
  copiedId: boolean;
  labels: RealtimeDashboardLabels;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onCopyId: () => void;
  onOpenInReview: (socId: string) => void;
  onUpdateStatus: (kind: 'ptw' | 'audit', id: string, status: string) => void;
}

export function RecordInspectorDrawer({
  activeDetailRow,
  activeDetailId,
  selectedRecordIdx,
  totalFilteredRows,
  isDetailOverdue,
  canManageOps,
  feedTab,
  crudBusy,
  copiedId,
  labels: L,
  onClose,
  onPrev,
  onNext,
  onCopyId,
  onOpenInReview,
  onUpdateStatus,
}: RecordInspectorDrawerProps) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]">
      <button
        type="button"
        aria-label="Close backdrop"
        className="flex-1 cursor-default"
        onClick={onClose}
      />
      <aside className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Drawer Header */}
        <div className="bg-[#0B1E33] text-white px-5 py-4 flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-[11px] text-amber-300 font-semibold uppercase tracking-wide">
              <span>{L.detailTitle}</span>
              <span className="font-mono text-slate-400">
                ({selectedRecordIdx + 1} / {totalFilteredRows})
              </span>
            </div>
            <div className="font-mono text-lg font-bold text-white truncate">
              {activeDetailId}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
            aria-label="Close inspector"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isDetailOverdue && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-900 flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{L.overdueAlert}</span>
            </div>
          )}

          {/* Primary Description Box */}
          {Boolean(
            activeDetailRow.Work_Description ||
              activeDetailRow.Observation_Summary ||
              activeDetailRow.Finding_Description ||
              activeDetailRow.summary
          ) && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Description / Observation
              </div>
              <p className="text-sm text-slate-900 leading-relaxed">
                {String(
                  activeDetailRow.Work_Description ||
                    activeDetailRow.Observation_Summary ||
                    activeDetailRow.Finding_Description ||
                    activeDetailRow.summary
                )}
              </p>
            </div>
          )}

          {/* Quick Inline PostgreSQL Status Transition (PTW / Audit) */}
          {canManageOps && (feedTab === 'ptw' || feedTab === 'audit_list') && activeDetailId && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Update Live Status (PostgreSQL + SSE Push)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(feedTab === 'ptw'
                  ? ['Approved', 'Active', 'Suspended', 'Closed']
                  : ['Open', 'In Progress', 'Pending Verify', 'Closed']
                ).map((nextSt) => {
                  const isCurrent = String(activeDetailRow.Status || '') === nextSt;
                  return (
                    <button
                      key={nextSt}
                      type="button"
                      disabled={crudBusy || isCurrent}
                      onClick={() =>
                        onUpdateStatus(
                          feedTab === 'ptw' ? 'ptw' : 'audit',
                          activeDetailId,
                          nextSt
                        )
                      }
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all disabled:opacity-45 ${
                        isCurrent
                          ? 'bg-[#005CA9] text-white border-[#005CA9]'
                          : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {nextSt}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Structured Key-Value Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {Object.entries(activeDetailRow)
              .filter(
                ([k]) =>
                  ![
                    'Work_Description',
                    'Observation_Summary',
                    'Finding_Description',
                    'summary',
                  ].includes(k)
              )
              .map(([key, value]) => {
                const strVal = String(value ?? '—') || '—';
                const isBadgeField = /status|severity|risk|finding|stage|simops/i.test(key);
                return (
                  <div
                    key={key}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 space-y-1"
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      {key.replace(/_/g, ' ')}
                    </div>
                    <div className="text-xs font-medium text-slate-900 break-words">
                      {isBadgeField ? (
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClass(
                            strVal
                          )}`}
                        >
                          {strVal}
                        </span>
                      ) : (
                        <span className={/id|date|no|ref/i.test(key) ? 'font-mono' : ''}>
                          {strVal}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        {/* Drawer Footer Controls */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={selectedRecordIdx <= 0}
              onClick={onPrev}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              {L.prevRecord}
            </button>
            <button
              type="button"
              disabled={selectedRecordIdx >= totalFilteredRows - 1}
              onClick={onNext}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              {L.nextRecord}
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCopyId}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              {copiedId ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  {L.copied}
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  {L.copyId}
                </>
              )}
            </button>

            {feedTab === 'soc_live' && activeDetailId && (
              <button
                type="button"
                onClick={() => onOpenInReview(activeDetailId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#005CA9] text-white text-xs font-semibold hover:bg-[#004A88]"
              >
                <span>{L.openInReview}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
