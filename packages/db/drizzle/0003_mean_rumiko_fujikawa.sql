CREATE TABLE "complaint_attachment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"complaint_id" uuid NOT NULL,
	"file_url" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "complaint" ADD COLUMN "room_id" uuid;--> statement-breakpoint
ALTER TABLE "complaint" ADD COLUMN "author_id" text;--> statement-breakpoint
ALTER TABLE "complaint_attachment" ADD CONSTRAINT "complaint_attachment_complaint_id_complaint_id_fk" FOREIGN KEY ("complaint_id") REFERENCES "public"."complaint"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "complaint_attachment_complaint_idx" ON "complaint_attachment" USING btree ("complaint_id");--> statement-breakpoint
ALTER TABLE "complaint" ADD CONSTRAINT "complaint_room_id_room_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."room"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaint" ADD CONSTRAINT "complaint_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;