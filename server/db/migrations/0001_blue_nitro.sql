CREATE TABLE "soc_files" (
	"file_id" text PRIMARY KEY NOT NULL,
	"soc_id" text,
	"site_id" text NOT NULL,
	"uploader_id" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"sha256" text NOT NULL,
	"storage_backend" text NOT NULL,
	"storage_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"site_id" text NOT NULL,
	"shift" text DEFAULT 'Day' NOT NULL,
	"password_hash" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "soc_files" ADD CONSTRAINT "soc_files_soc_id_soc_cards_soc_id_fk" FOREIGN KEY ("soc_id") REFERENCES "public"."soc_cards"("soc_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_soc_files_site" ON "soc_files" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "idx_soc_files_soc_id" ON "soc_files" USING btree ("soc_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_users_email" ON "users" USING btree ("email");