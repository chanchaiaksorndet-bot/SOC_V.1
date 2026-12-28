CREATE TABLE IF NOT EXISTS "audit_findings" (
	"audit_id" text PRIMARY KEY NOT NULL,
	"audit_date" text NOT NULL,
	"site_id" text DEFAULT 'MM-434' NOT NULL,
	"area_zone" text NOT NULL,
	"audit_type" text NOT NULL,
	"checklist_ref" text NOT NULL,
	"finding_type" text NOT NULL,
	"finding_description" text NOT NULL,
	"risk_rating" text DEFAULT 'Medium' NOT NULL,
	"auditor" text NOT NULL,
	"action_owner" text NOT NULL,
	"status" text DEFAULT 'Open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ptw_permits" (
	"ptw_no" text PRIMARY KEY NOT NULL,
	"issue_date" text NOT NULL,
	"shift" text DEFAULT 'Day' NOT NULL,
	"site_id" text DEFAULT 'MM-434' NOT NULL,
	"location_id" text DEFAULT 'LOC-A-PD01' NOT NULL,
	"permit_type" text NOT NULL,
	"work_description" text NOT NULL,
	"performing_authority" text NOT NULL,
	"area_authority" text NOT NULL,
	"simops_conflict" text DEFAULT 'No' NOT NULL,
	"isolation_loto" text DEFAULT 'Not Required' NOT NULL,
	"status" text DEFAULT 'Pending Sign-off' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "background_jobs" ALTER COLUMN "site_id" SET DEFAULT 'MM-434';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_audit_site_status" ON "audit_findings" USING btree ("site_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_audit_date" ON "audit_findings" USING btree ("audit_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ptw_site_status" ON "ptw_permits" USING btree ("site_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ptw_issue_date" ON "ptw_permits" USING btree ("issue_date");