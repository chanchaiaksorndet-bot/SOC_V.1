import type { LanguageCode } from '../types/soc';

export interface SampleCardSpec {
  id: string;
  label: string;
  language: LanguageCode;
  area: string;
  shift: 'Day' | 'Night';
  observation: string;
  immediateAction: string;
  noteLine: string;
}

export const SAMPLE_CARD_SPECS: SampleCardSpec[] = [
  {
    id: 'sample-th-sling',
    label: 'ตัวอย่างไทย — สลิงชำรุด (เคสหลักพิมพ์เขียว)',
    language: 'th',
    area: 'Rig / Pipe Deck (PD-02)',
    shift: 'Night',
    observation: 'ยังไม่ได้เปลี่ยนสลิงที่ชำรุด บริเวณ Pipe Deck ฝั่งตะวันออก พบเส้นลวดแตก 3 เส้น',
    immediateAction: 'ติดป้าย Do Not Use และกั้นเขตชั่วคราวแล้ว',
    noteLine: 'ผู้สังเกต: กะกลางคืน • บัตรทดสอบคำปฏิเสธ',
  },
  {
    id: 'sample-en-derrick',
    label: 'ตัวอย่างอังกฤษ — Shackle Pin on Derrick',
    language: 'en',
    area: 'Rig / Derrick Floor (DR-01)',
    shift: 'Day',
    observation: 'Safety pin on 6.5T shackle at Derrick monkey board is missing cotter pin. Not yet secured.',
    immediateAction: 'Stopped lifting work and notified crane operator immediately.',
    noteLine: 'Observer: Day Shift • Dropped Object Risk',
  },
  {
    id: 'sample-ms-vessel',
    label: 'ตัวอย่างมลายู — Supply Vessel Deck',
    language: 'ms',
    area: 'Supply Vessel / Aft Deck (SV-01)',
    shift: 'Day',
    observation: 'Tumpahan minyak hidraulik di dek belakang Supply Vessel belum dibersihkan. Permukaan licin.',
    immediateAction: 'Letak kon keselamatan dan serbuk penyerap sementara.',
    noteLine: 'Pemerhati: Syif Siang • Slip Hazard',
  },
];

/**
 * Generates a realistic paper Safety Observation Card PNG data URL via Canvas
 * so users can test real Gemini Multimodal Vision OCR immediately without external URLs.
 */
export function renderSampleCardDataUrl(spec: SampleCardSpec): string {
  if (typeof document === 'undefined') return '';

  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Subtle off-white field paper background
  ctx.fillStyle = '#F8F6F0';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle paper border & grid lines
  ctx.strokeStyle = '#D6D1C4';
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, canvas.width - 44, canvas.height - 44);

  // Header band (Offshore SSHE paper card style)
  ctx.fillStyle = '#0F2942';
  ctx.fillRect(22, 22, canvas.width - 44, 74);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px "Plus Jakarta Sans", "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('OFFSHORE SSHE — SAFETY OBSERVATION CARD (SOC)', 46, 66);

  ctx.fillStyle = '#F59E0B';
  ctx.font = '600 16px "IBM Plex Mono", monospace';
  ctx.fillText(`SHIFT: ${spec.shift.toUpperCase()}  |  LANG: ${spec.language.toUpperCase()}`, 665, 65);

  // Metadata row
  ctx.fillStyle = '#1E293B';
  ctx.font = '600 18px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText(`Location / พื้นที่: ${spec.area}`, 48, 134);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(46, 152);
  ctx.lineTo(canvas.width - 46, 152);
  ctx.stroke();

  // Observation label
  ctx.fillStyle = '#475569';
  ctx.font = '600 17px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('Observation Details / รายละเอียดข้อสังเกต:', 48, 188);

  // Ruled lines
  for (let y = 236; y <= 368; y += 44) {
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(46, y);
    ctx.lineTo(canvas.width - 46, y);
    ctx.stroke();
  }

  // Simulated dark blue ballpoint ink handwriting
  ctx.save();
  ctx.fillStyle = '#1B3B6F';
  ctx.font = '500 26px "IBM Plex Sans Thai", "Plus Jakarta Sans", sans-serif';
  wrapCanvasText(ctx, spec.observation, 54, 226, canvas.width - 110, 44);
  ctx.restore();

  // Immediate Action section
  ctx.fillStyle = '#475569';
  ctx.font = '600 17px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('Immediate Action Taken / การแก้ไขเบื้องต้น:', 48, 412);

  for (let y = 458; y <= 506; y += 44) {
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(46, y);
    ctx.lineTo(canvas.width - 46, y);
    ctx.stroke();
  }

  ctx.save();
  ctx.fillStyle = '#1B3B6F';
  ctx.font = '500 23px "IBM Plex Sans Thai", "Plus Jakarta Sans", sans-serif';
  wrapCanvasText(ctx, spec.immediateAction, 54, 448, canvas.width - 110, 44);
  ctx.restore();

  // Footer note
  ctx.fillStyle = '#64748B';
  ctx.font = '500 15px "IBM Plex Sans Thai", monospace';
  ctx.fillText(spec.noteLine, 48, 552);

  return canvas.toDataURL('image/png');
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
) {
  const words = text.split(' ');
  let line = '';
  let currentY = y;

  for (let n = 0; n < words.length; n++) {
    const testLine = line ? `${line} ${words[n]}` : words[n];
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = words[n];
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
  }
}
