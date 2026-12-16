-- This deliberately fails if existing non-NULL emails collide case-insensitively.
-- Resolve duplicates manually before retrying; never merge or delete accounts here.
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" (lower("email"));
