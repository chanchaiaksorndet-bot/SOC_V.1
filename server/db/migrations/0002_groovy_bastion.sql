CREATE TABLE "background_jobs" (
	"job_id" text PRIMARY KEY NOT NULL,
	"dedupe_key" text,
	"job_type" text NOT NULL,
	"soc_id" text,
	"site_id" text DEFAULT 'RIG-ALPHA' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"result" jsonb,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"next_run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"duration_ms" integer,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_bg_jobs_status_next_run" ON "background_jobs" USING btree ("status","next_run_at");--> statement-breakpoint
CREATE INDEX "idx_bg_jobs_soc_id" ON "background_jobs" USING btree ("soc_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_bg_jobs_dedupe_key" ON "background_jobs" USING btree ("dedupe_key");