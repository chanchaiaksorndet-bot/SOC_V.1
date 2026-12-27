import { GoogleGenAI } from '@google/genai';

export const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
export const AI_TIMEOUT_MS = Math.max(5000, Number(process.env.AI_TIMEOUT_MS || 25_000));

export const ALLOWED_OCR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

export class AiTimeoutError extends Error {
  constructor(ms: number) {
    super(`บริการ AI ใช้เวลาตอบสนองเกินกำหนด (${Math.round(ms / 1000)} วินาที) กรุณาลองใหม่หรือส่งคิวคนช่วยอ่าน`);
    this.name = 'AiTimeoutError';
  }
}

export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new AiTimeoutError(ms)), ms);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function isAiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY;
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

export function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'smart-soc-platform' } },
  });
}

export function estimateCostThb(inputChars: number, outputChars: number, hasImage: boolean): number {
  const imageTokens = hasImage ? 260 : 0;
  const inTokens = Math.ceil(inputChars / 3.5) + imageTokens;
  const outTokens = Math.ceil(outputChars / 3.5);
  const usd = (inTokens * 0.15 + outTokens * 0.6) / 1_000_000;
  return Number(Math.max(0.04, usd * 35).toFixed(3));
}

export interface GlossaryPromptEntry {
  term: string;
  th: string;
  en: string;
  ms: string;
  context?: string;
}

export interface OcrResult {
  raw_text: string;
  immediate_action_detected: string;
  detected_language: string;
  illegible_flag: boolean;
  blur_warning: boolean;
  quality_note: string;
  model_version: string;
  duration_ms: number;
  cost_thb: number;
}

export interface TranslateResult {
  translation_draft: string;
  immediate_action_en: string;
  suggested_category: string;
  suggested_severity: string;
  negation_terms_found: string[];
  glossary_terms_applied: string[];
  reviewer_note: string;
  model_version: string;
  duration_ms: number;
  cost_thb: number;
}

export async function runGeminiOcr(params: {
  mimeType: string;
  base64Data: string;
  language?: string;
  glossary?: GlossaryPromptEntry[];
}): Promise<OcrResult> {
  const startedAt = Date.now();
  const ai = getAiClient();
  const safeGlossary = Array.isArray(params.glossary) ? params.glossary.slice(0, 100) : [];
  const glossaryText =
    safeGlossary.length > 0
      ? safeGlossary.map((g) => `- ${g.term}: TH="${g.th}", EN="${g.en}", MS="${g.ms}"`).join('\n')
      : '- sling, shackle, derrick, LOTO, PTW, BOP, H2S';

  const systemInstruction = [
    'You are an Offshore Drilling SSHE Safety Observation Card (SOC) OCR specialist.',
    'Read the handwritten or printed text in the image accurately in its original language (Thai, English, or Malay).',
    'CRITICAL SAFETY RULES:',
    '1. NEVER invent or guess missing/illegible text. NEVER interpret illegible fields as "no hazard" or "safe".',
    '2. If any word or phrase is illegible, mark it as "[อ่านไม่ออก]" (or "[illegible]") and set illegible_flag=true.',
    '3. PRESERVE ALL NEGATION WORDS EXACTLY (e.g., "ยังไม่ได้", "ไม่", "ห้าม", "not yet", "no", "belum", "tidak").',
    '4. Preserve all equipment names, numbers, tag IDs, and measurements verbatim.',
    '5. If the image is too blurry, dark, or shows multiple SOC cards in one photo, set blur_warning=true and explain in quality_note.',
    'Approved SSHE Glossary:\n' + glossaryText,
  ].join('\n');

  const prompt = `Target language hint: ${params.language || 'th'}. Extract the safety observation text and any immediate action written on this Offshore SOC card image. Return strictly valid JSON.`;

  const mediaInput =
    params.mimeType === 'application/pdf'
      ? {
          type: 'document' as const,
          mime_type: 'application/pdf' as const,
          data: params.base64Data,
        }
      : {
          type: 'image' as const,
          mime_type: params.mimeType,
          data: params.base64Data,
        };

  const interaction = await withTimeout(
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: systemInstruction,
      input: [
        mediaInput,
        {
          type: 'text',
          text: prompt,
        },
      ],
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            raw_text: { type: 'string' },
            immediate_action_detected: { type: 'string' },
            detected_language: { type: 'string' },
            illegible_flag: { type: 'boolean' },
            blur_warning: { type: 'boolean' },
            quality_note: { type: 'string' },
          },
          required: [
            'raw_text',
            'immediate_action_detected',
            'detected_language',
            'illegible_flag',
            'blur_warning',
            'quality_note',
          ],
        },
      },
      store: false,
    }),
    AI_TIMEOUT_MS
  );

  const rawOutput = interaction.output_text?.trim();
  if (!rawOutput) {
    throw new Error('EMPTY_OUTPUT');
  }

  const parsed = JSON.parse(rawOutput);
  const durationMs = Date.now() - startedAt;
  const costThb = estimateCostThb(prompt.length + glossaryText.length, rawOutput.length, true);

  return {
    ...parsed,
    model_version: MODEL_NAME,
    duration_ms: durationMs,
    cost_thb: costThb,
  };
}

export async function runGeminiTranslate(params: {
  confirmedText: string;
  immediateAction?: string;
  language?: string;
  glossary?: GlossaryPromptEntry[];
}): Promise<TranslateResult> {
  const startedAt = Date.now();
  const ai = getAiClient();
  const safeGlossary = Array.isArray(params.glossary) ? params.glossary.slice(0, 100) : [];
  const glossaryText =
    safeGlossary.length > 0
      ? safeGlossary
          .map(
            (g) =>
              `- ${g.term}: TH="${g.th}" -> EN="${g.en}" (MS="${g.ms}")${g.context ? ` [${g.context}]` : ''}`
          )
          .join('\n')
      : '- sling -> sling, shackle -> shackle, derrick -> derrick';

  const systemInstruction = [
    'You are an Offshore Drilling SSHE bilingual technical translator (Thai, Malay, English -> clear formal SSHE English).',
    'MANDATORY SAFETY TRANSLATION RULES:',
    '1. NEGATION PRESERVATION IS LIFE-CRITICAL. Never omit or invert negation words ("ยังไม่ได้" -> "has not yet been", "ไม่มี" -> "no / missing", "belum" -> "not yet", "tidak" -> "not").',
    '2. Keep exact equipment IDs, pressures, temperatures, heights, and locations unchanged.',
    '3. Use approved SSHE glossary terms consistently:',
    glossaryText,
    '4. Recommend one SSHE category from: ["Lifting & Rigging", "Working at Height", "Housekeeping & Slips", "Dropped Objects", "PPE & Behavior", "Equipment Integrity", "Permit & LOTO", "Positive Observation"].',
    '5. Recommend an ADVISORY severity from: ["Low", "Medium", "High", "Critical"] — note that SSHE human reviewer makes the final severity decision.',
  ].join('\n');

  const inputText = [
    `Source Language: ${params.language || 'th'}`,
    `Confirmed Observation: ${params.confirmedText}`,
    `Immediate Action: ${params.immediateAction || '(None provided)'}`,
  ].join('\n');

  const interaction = await withTimeout(
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: systemInstruction,
      input: inputText,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            translation_draft: { type: 'string' },
            immediate_action_en: { type: 'string' },
            suggested_category: { type: 'string' },
            suggested_severity: { type: 'string' },
            negation_terms_found: { type: 'array', items: { type: 'string' } },
            glossary_terms_applied: { type: 'array', items: { type: 'string' } },
            reviewer_note: { type: 'string' },
          },
          required: [
            'translation_draft',
            'immediate_action_en',
            'suggested_category',
            'suggested_severity',
            'negation_terms_found',
            'glossary_terms_applied',
            'reviewer_note',
          ],
        },
      },
      store: false,
    }),
    AI_TIMEOUT_MS
  );

  const rawOutput = interaction.output_text?.trim();
  if (!rawOutput) {
    throw new Error('EMPTY_OUTPUT');
  }

  const parsed = JSON.parse(rawOutput);
  const durationMs = Date.now() - startedAt;
  const costThb = estimateCostThb(inputText.length + glossaryText.length, rawOutput.length, false);

  return {
    ...parsed,
    model_version: MODEL_NAME,
    duration_ms: durationMs,
    cost_thb: costThb,
  };
}
