-- Profile photo for employees, stored as a small resized data URL.
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "avatarUrl" text;
