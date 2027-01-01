import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิดในหน้าจอ',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('[SMART SOC UI ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-900/[0.06] rounded-2xl shadow-[0_12px_32px_-8px_rgba(11,21,38,0.08)] p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-red-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-base font-semibold">เกิดข้อผิดพลาดในการแสดงผลหน้าจอ</h1>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              ระบบดักจับข้อผิดพลาดไว้เพื่อป้องกันหน้าจอค้าง ร่างออฟไลน์ที่บันทึกไว้ในอุปกรณ์ยังคงปลอดภัย กรุณารีโหลดหน้าเว็บเพื่อใช้งานต่อ
            </p>
            <div className="rounded bg-slate-50 border border-slate-200 px-3 py-2 font-mono text-[11px] text-slate-700 break-words">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="medco-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              โหลดหน้าใหม่
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
