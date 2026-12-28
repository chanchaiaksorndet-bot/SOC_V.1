# SMART SOC Card — Production Deployment & Pilot UAT Runbook

คู่มือการ Deploy, ตั้งค่าความปลอดภัย, ตรวจสอบระบบ และดำเนินการทดสอบ **Pilot UAT** สำหรับแพลตฟอร์ม **SMART SOC Card — Offshore SSHE Platform**

---

## 1. สถาปัตยกรรม Production (Split Deployment)

| Component | Platform | Role |
| :--- | :--- | :--- |
| **Source Code & CI** | GitHub (`chanchaiaksorndet-bot/SOC_V.1`) | GitHub Actions CI (`actions/checkout@v7`, `actions/setup-node@v7`, Node 22): `npm ci` → `npm run lint` (`strict: true`) → `npm test` → `npm run build` |
| **Frontend (PWA)** | **Vercel** | React 19 + Vite SPA + Offline IndexedDB + Service Worker (`/sw.js`, never caches `/api/*`) |
| **Backend API** | **Railway (Web Service)** | Express + TypeScript (`npm start`), Healthcheck `GET /api/health` |
| **Async Worker** | **Railway (Worker Service)** | Optional standalone worker (`npm run worker`, set `WORKER_EMBEDDED=false` on Web when scaled >1 replica) |
| **Primary Database** | **Railway PostgreSQL** | 13 tables via Drizzle ORM (`0000`–`0003_p2_ptw_audit.sql`), Single Source of Truth |
| **Cache & Rate Limit** | **Railway Redis** | Distributed rate limiter (`/api/*`, `/api/ai/*`, `/api/auth/login`) & Real-time Dashboard cache (`REDIS_URL`) |
| **Private File Storage** | **Cloudflare R2 / AWS S3 / Railway Bucket** | Private raw card photos & handwriting PNGs served via 60s signed URLs (`S3_*`) |

---

## 2. Production Environment Variables Checklist

### 2.1 Railway (Backend + Database + Redis)

| Variable | Required | Production Recommended Value | Purpose |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Yes | `production` | Enables HSTS, fail-closed webhook & JWT secret guard, disables auto demo seed |
| `DATABASE_URL` | Yes | `${{Postgres.DATABASE_URL}}` | Primary PostgreSQL connection |
| `REDIS_URL` | Recommended | `${{Redis.REDIS_URL}}` | Distributed rate limiting & real-time dashboard cache |
| `GEMINI_API_KEY` | Yes | *(Secret)* | Google Gemini Multimodal OCR & SSHE contextual translation |
| `GEMINI_MODEL` | Optional | `gemini-2.5-flash` | Default fast & cost-efficient multimodal model |
| `AUTH_REQUIRED` | Yes (Prod) | `true` | Enforces cryptographic JWT / HttpOnly cookie auth on all protected APIs |
| `AUTH_JWT_SECRET` | Yes (Prod) | `openssl rand -hex 32` | HS256 JWT & short-lived file download signing secret (fails fast if missing) |
| `ALLOWED_ORIGIN` | Yes (Split) | `https://<your-vercel-domain>` | Strict CORS origin allowlist (comma-separated, no trailing slash) |
| `API_ACCESS_PASSCODE` | Optional | *(Team passcode)* | Extra gate on `/api/ai/*` |
| `ALLOW_DEMO_SEED` | Yes (Prod) | `false` | Prevents auto-seeding demo users/200 mockup cards on clean production DB |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Recommended | *(Private bucket credentials)* | Durable private object storage (survives container restarts) |
| `GOOGLE_SHEETS_ID` + `GOOGLE_SERVICE_ACCOUNT_JSON` | Optional | *(Railway Secrets only)* | Live Google Sheets v4 idempotent upsert (`SOC_Approved` & `Actions`) |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional | *(Resend verified sender)* | Approved HTML report email delivery |
| `EMAIL_WEBHOOK_SECRET` | Yes (if Email on) | `openssl rand -hex 24` | Fail-closed verification for `POST /api/webhooks/email` |
| `EMAIL_SENDING_ENABLED` | **Safety Gate** | Keep `false` during Staging/DR; set `true` only after T06 sign-off | Prevents duplicate emails on DB restore |

### 2.2 Vercel (Frontend)

| Variable | Required | Value |
| :--- | :---: | :--- |
| `VITE_API_BASE_URL` | Yes (Split) | `https://<your-railway-backend-domain>` |

---

## 3. ขั้นตอนการ Deploy และตรวจสอบ (Pre-Go-Live Sequence)

1. **Verify CI Green:** ตรวจสอบ GitHub Actions workflow `CI — Lint, Test & Build` บน `main` ผ่านครบ 100%
2. **Database Migration:**
   * Drizzle migrations `0000` → `0003_p2_ptw_audit.sql` เป็น idempotent (`IF NOT EXISTS`)
   * ห้ามแก้ไข Production Database โดยตรงโดยไม่ได้รับอนุญาต — ใช้ `npm run db:generate` และรีวิว SQL migration เสมอ
3. **Create Real Production Users:**
   * ล็อกอินด้วย Admin หรือรันสคริปต์สร้างบัญชีผู้ใช้จริง (Crew, SSHE Reviewer, SSHE Admin, Executive/OIM, IT Settings) พร้อมรหัสผ่านเฉพาะบุคคล ≥ 8 ตัวอักษร
4. **Verify Health Endpoint (`GET /api/health`):**
   * ตรวจว่า `"status": "ok"`, `"database.connected": true`, `"redis.connected": true`, `"ai_configured": true`, `"auth.jwt_secret_configured": true`, `"storage.backend": "s3"`
5. **Run Load & DR Verification (Staging / Pre-Prod):**
   ```bash
   # T05 Load & Idempotency Burst Test (>=98% success, P95 <=2000ms, 0 duplicates)
   TARGET_URL=https://<staging-backend> TOTAL_CARDS=100 CONCURRENCY=20 npm run test:load

   # T06 Disaster Recovery Integrity Check (on restored DB with EMAIL_SENDING_ENABLED=false)
   DATABASE_URL=<restored_db_url> EMAIL_SENDING_ENABLED=false npm run test:dr
   ```

---

## 4. Pilot UAT & Go-Live Sign-Off Procedure

เข้าที่หน้า **Dashboard → แท็บ `Pilot UAT`** เพื่อติดตาม **6 Go-Live Acceptance Gates** แบบเรียลไทม์:

1. **OCR Accuracy (CER):** เก็บตัวอย่างหน้างานจริง (ภาพถ่าย / ลายมือบนจอ, ภาษา TH/EN/MS) → เป้าหมาย **CER ≤ 5.0%**
2. **Translation Accuracy:** ทีม SSHE ตรวจและอนุมัติในหน้า `/admin/review` → เป้าหมาย **≥ 96.0%** และ **0 กรณี** ที่คำปฏิเสธกลับความหมายหลุดผ่าน T02 Negation Guard
3. **Category Advisory:** เป้าหมาย **≥ 90.0%**
4. **AI Latency & Cost:** เป้าหมาย **P95 ≤ 15 วินาที** และ **≤ 1.00 บาท/ใบ**
5. **Infra & Security:** `PostgreSQL`, `Redis`, `Gemini AI`, `JWT Auth` ขึ้นสถานะสีเขียวครบ
6. **T06 DR Check:** กดปุ่ม **`รัน T06 DR Check`** บนแท็บ `Pilot UAT` (สิทธิ์ Admin / IT Settings) ให้ผ่าน **PASSED**

เมื่อครบทั้ง **6/6 Gates Passed (100%)** ให้กดปุ่ม **`Export UAT Sign-off CSV`** เพื่อแนบเป็นหลักฐานอนุมัติเปิดใช้งานจริง (Go-Live) และเปิด `EMAIL_SENDING_ENABLED=true` เฉพาะบน Production ครับ
