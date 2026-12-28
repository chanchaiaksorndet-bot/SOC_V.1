import type { LanguageCode } from '../types/soc';

export interface FieldQuickTemplate {
  id: string;
  label: Record<LanguageCode, string>;
  observation: Record<LanguageCode, string>;
  immediateAction: Record<LanguageCode, string>;
  tone: 'hazard' | 'positive';
}

export const FIELD_QUICK_TEMPLATES: FieldQuickTemplate[] = [
  {
    id: 'sling-damaged',
    tone: 'hazard',
    label: {
      th: 'สลิง/อุปกรณ์ยกชำรุด',
      en: 'Damaged Sling / Rigging',
      ms: 'Sling / Rigging Rosak',
    },
    observation: {
      th: 'พบสลิงยกท่อมีรอยชำรุด ยังไม่ได้ติดป้ายห้ามใช้งานและยังไม่ได้เปลี่ยนใหม่',
      en: 'Damaged lifting sling found; Do Not Use tag has not yet been attached and sling has not been replaced.',
      ms: 'Sling angkat didapati rosak; tanda larangan guna belum dipasang dan belum diganti.',
    },
    immediateAction: {
      th: 'ติดป้าย Do Not Use กั้นเขตชั่วคราว และแจ้ง Deck Foreman',
      en: 'Attached Do Not Use tag, barricaded area, and notified Deck Foreman.',
      ms: 'Memasang tanda Do Not Use, menghadang kawasan dan memaklumkan Deck Foreman.',
    },
  },
  {
    id: 'oil-spill',
    tone: 'hazard',
    label: {
      th: 'คราบน้ำมัน / พื้นลื่น',
      en: 'Oil Spill / Slip Hazard',
      ms: 'Tumpahan Minyak / Licin',
    },
    observation: {
      th: 'พบคราบน้ำมันไฮดรอลิกรั่วบนทางเดิน ยังไม่ได้ทำความสะอาด เสี่ยงลื่นล้ม',
      en: 'Hydraulic oil leak on walkway has not yet been cleaned; slip hazard present.',
      ms: 'Tumpahan minyak hidraulik di laluan belum dibersihkan; risiko tergelincir.',
    },
    immediateAction: {
      th: 'วางแผ่นซับน้ำมัน กั้นกรวยเตือน และแจ้งช่างตรวจสอบจุดรั่ว',
      en: 'Placed absorbent pads, set warning cones, and reported leak to mechanic.',
      ms: 'Meletakkan pad penyerap, kon amaran dan melaporkan kebocoran kepada mekanik.',
    },
  },
  {
    id: 'drops-height',
    tone: 'hazard',
    label: {
      th: 'งานที่สูง / DROPS',
      en: 'Work at Height / DROPS',
      ms: 'Kerja Tempat Tinggi / DROPS',
    },
    observation: {
      th: 'พบเครื่องมือช่างบนพื้นที่สูงยังไม่ได้ผูกเชือกกันตก (Tool Lanyard) เสี่ยงของตกหล่น',
      en: 'Hand tools at elevated work area are not yet secured with tool lanyards (DROPS hazard).',
      ms: 'Alatan kerja di tempat tinggi belum diikat dengan tali keselamatan (risiko DROPS).',
    },
    immediateAction: {
      th: 'แจ้งหยุดงานชั่วคราว (Stop Work) และให้ผูกเชือกกันตกก่อนทำงานต่อ',
      en: 'Initiated Stop Work and secured all tools with lanyards before resuming.',
      ms: 'Menghentikan kerja sementara dan mengikat semua alatan sebelum meneruskan kerja.',
    },
  },
  {
    id: 'loto-missing',
    tone: 'hazard',
    label: {
      th: 'LOTO / ใบอนุญาตงาน',
      en: 'LOTO / Permit Control',
      ms: 'LOTO / Permit Kerja',
    },
    observation: {
      th: 'ยังไม่ได้ติดป้าย LOTO และแม่กุญแจแยกพลังงานที่ตู้ควบคุมก่อนเริ่มงานซ่อมบำรุง',
      en: 'LOTO tag and personal isolation padlock have not yet been applied at control panel prior to maintenance.',
      ms: 'Tanda LOTO dan mangga pengasingan belum dipasang di panel kawalan sebelum penyelenggaraan.',
    },
    immediateAction: {
      th: 'หยุดงานทันทีและประสาน Electrical / Area Authority ตรวจล็อก LOTO ให้ครบ',
      en: 'Stopped job immediately and coordinated with Electrical/Area Authority to verify LOTO.',
      ms: 'Hentikan kerja segera dan selaras dengan pihak Elektrik/Area Authority untuk pengesahan LOTO.',
    },
  },
  {
    id: 'positive-ppe',
    tone: 'positive',
    label: {
      th: 'ชมเชย (Positive SOC)',
      en: 'Positive Observation',
      ms: 'Pemerhatian Positif',
    },
    observation: {
      th: 'ทีมงานทำ Toolbox Talk ครบถ้วน สวม PPE ถูกต้อง และตรวจสอบจุดหนีบก่อนเริ่มงานยก',
      en: 'Crew conducted thorough Toolbox Talk, wore full PPE, and checked pinch points before lifting.',
      ms: 'Kru menjalankan Toolbox Talk dengan lengkap, memakai PPE penuh dan memeriksa titik bahaya sebelum mengangkat.',
    },
    immediateAction: {
      th: 'กล่าวชมเชยทีมงานหน้างานเพื่อส่งเสริมวัฒนธรรมความปลอดภัย',
      en: 'Recognized crew on site to reinforce positive safety culture.',
      ms: 'Memberi penghargaan kepada kru di lokasi untuk budaya keselamatan positif.',
    },
  },
];

export const QUICK_IMMEDIATE_ACTIONS: Record<LanguageCode, string[]> = {
  th: [
    'ติดป้าย Do Not Use และกั้นเขตแล้ว',
    'แจ้ง Foreman / Area Authority แล้ว',
    'หยุดงานชั่วคราว (Stop Work) จนกว่าจะแก้ไข',
    'ทำความสะอาดและเก็บพื้นที่เรียบร้อยแล้ว',
  ],
  en: [
    'Tagged Do Not Use and barricaded area',
    'Notified Foreman / Area Authority',
    'Initiated Stop Work until rectified',
    'Cleaned and restored housekeeping',
  ],
  ms: [
    'Pasang tanda Do Not Use dan hadang kawasan',
    'Maklumkan Foreman / Area Authority',
    'Hentikan kerja sementara (Stop Work)',
    'Kawasan telah dibersihkan dan selamat',
  ],
};

export function speechLocaleForLanguage(lang: LanguageCode): string {
  if (lang === 'th') return 'th-TH';
  if (lang === 'ms') return 'ms-MY';
  return 'en-US';
}
