-- D-123: accounts created before email verification existed count as verified.
UPDATE "user" SET "email_verified" = true WHERE "email_verified" = false;
