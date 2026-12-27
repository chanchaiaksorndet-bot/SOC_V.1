CREATE TABLE "action_items" (
	"action_id" text PRIMARY KEY NOT NULL,
	"soc_id" text NOT NULL,
	"description" text NOT NULL,
	"owner" text NOT NULL,
	"due_date" text NOT NULL,
	"status" text DEFAULT 'Open' NOT NULL,
	"evidence" text,
	"verified_by" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "glossary_terms" (
	"id" text PRIMARY KEY NOT NULL,
	"term" text NOT NULL,
	"th" text NOT NULL,
	"en" text NOT NULL,
	"ms" text NOT NULL,
	"context" text DEFAULT '' NOT NULL,
	"approved_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" text PRIMARY KEY NOT NULL,
	"site_id" text NOT NULL,
	"zone_group" text NOT NULL,
	"sub_area_th" text NOT NULL,
	"sub_area_en" text NOT NULL,
	"sub_area_ms" text NOT NULL,
	"code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipients" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"email" text NOT NULL,
	"site_id" text NOT NULL,
	"cadences" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_packages" (
	"report_id" text PRIMARY KEY NOT NULL,
	"cadence" text NOT NULL,
	"site_id" text NOT NULL,
	"period_label" text NOT NULL,
	"report_version" integer DEFAULT 1 NOT NULL,
	"included_soc_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recipient_list" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary_note" text DEFAULT '' NOT NULL,
	"include_pdf_attachment" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"approval_hash" text,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"provider_id" text,
	"provider_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "soc_cards" (
	"soc_id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"site_id" text NOT NULL,
	"location_id" text NOT NULL,
	"shift" text NOT NULL,
	"report_date" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone,
	"author_id" text NOT NULL,
	"author_name" text NOT NULL,
	"language" text NOT NULL,
	"input_method" text NOT NULL,
	"status" text NOT NULL,
	"file_id" text,
	"file_count" integer DEFAULT 0 NOT NULL,
	"raw_text" text DEFAULT '' NOT NULL,
	"confirmed_text" text DEFAULT '' NOT NULL,
	"immediate_action" text DEFAULT '' NOT NULL,
	"model_version" text,
	"illegible_flag" boolean DEFAULT false NOT NULL,
	"needs_human_transcribe" boolean DEFAULT false NOT NULL,
	"blur_warning" boolean DEFAULT false NOT NULL,
	"translation_draft" text DEFAULT '' NOT NULL,
	"immediate_action_en" text,
	"approved_en" text DEFAULT '' NOT NULL,
	"suggested_category" text,
	"category" text,
	"suggested_severity" text,
	"severity" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"reviewer_id" text,
	"reviewer_name" text,
	"reviewed_at" timestamp with time zone,
	"return_reason" text,
	"return_field" text,
	"negation_alert" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ai_translation_accurate" boolean,
	"ai_category_accurate" boolean,
	"critical_error_caught" boolean,
	"sync_status" text DEFAULT 'not_queued' NOT NULL,
	"synced_at" timestamp with time zone,
	"sync_attempts" integer DEFAULT 0 NOT NULL,
	"sync_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "soc_revisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"soc_id" text NOT NULL,
	"revision" integer NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"note" text,
	"timestamp" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"actor" text NOT NULL,
	"event_time" timestamp with time zone DEFAULT now() NOT NULL,
	"event_type" text NOT NULL,
	"soc_id" text,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"cost_thb" numeric(10, 3) DEFAULT '0' NOT NULL,
	"error_code" text
);
--> statement-breakpoint
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_soc_id_soc_cards_soc_id_fk" FOREIGN KEY ("soc_id") REFERENCES "public"."soc_cards"("soc_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soc_cards" ADD CONSTRAINT "soc_cards_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soc_revisions" ADD CONSTRAINT "soc_revisions_soc_id_soc_cards_soc_id_fk" FOREIGN KEY ("soc_id") REFERENCES "public"."soc_cards"("soc_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_action_items_soc_id" ON "action_items" USING btree ("soc_id");--> statement-breakpoint
CREATE INDEX "idx_locations_site" ON "locations" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "idx_recipients_site" ON "recipients" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "idx_reports_site_status" ON "report_packages" USING btree ("site_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_soc_cards_client_id" ON "soc_cards" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "idx_soc_cards_site_status" ON "soc_cards" USING btree ("site_id","status");--> statement-breakpoint
CREATE INDEX "idx_soc_cards_report_date" ON "soc_cards" USING btree ("report_date");--> statement-breakpoint
CREATE INDEX "idx_soc_cards_author" ON "soc_cards" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "idx_soc_revisions_soc_id" ON "soc_revisions" USING btree ("soc_id");--> statement-breakpoint
CREATE INDEX "idx_system_events_time" ON "system_events" USING btree ("event_time");