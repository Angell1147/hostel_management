CREATE TABLE "guest_meal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mess_id" uuid NOT NULL,
	"meal" "meal" NOT NULL,
	"guest_name" text NOT NULL,
	"guest_phone" text,
	"payer_type" text DEFAULT 'outside' NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"recorded_by_id" text,
	"served_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guest_meal" ADD CONSTRAINT "guest_meal_mess_id_mess_id_fk" FOREIGN KEY ("mess_id") REFERENCES "public"."mess"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_meal" ADD CONSTRAINT "guest_meal_recorded_by_id_user_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_meal_mess_served_idx" ON "guest_meal" USING btree ("mess_id","served_at");