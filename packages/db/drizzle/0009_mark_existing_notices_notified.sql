-- D-125: notices published before notifications existed are treated as already delivered.
UPDATE "notice" SET "notified_at" = now() WHERE "notified_at" IS NULL;
