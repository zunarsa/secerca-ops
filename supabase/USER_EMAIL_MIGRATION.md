# Case-insensitive user email uniqueness

Before applying `0001_users_email_lower_unique`, back up the database and run this read-only audit as a role that can see all users (including rows hidden by RLS):

```sql
SELECT lower(email) AS normalized_email, array_agg(id ORDER BY id) AS user_ids, count(*)
FROM public.users
WHERE email IS NOT NULL
GROUP BY lower(email)
HAVING count(*) > 1;
```

Investigate each group and resolve account ownership and linked credentials/sessions manually using an approved procedure. Do not automatically merge or delete users; the index migration intentionally fails if conflicts remain. NULL emails are allowed multiple times. The rule matches PostgreSQL `lower(email)`, not trimming, Unicode normalization, or provider-specific email equivalence; investigate legacy whitespace separately.

The migration creates a regular unique index, not a concurrent one: it blocks writes to `users` while building and can take time on a large table. Schedule a maintenance window and verify disk space. The index build itself checks for duplicates atomically even if writes occur after the audit. Apply through the normal migration runner, and verify the index exists and is valid afterward. No live database was inspected by this change.
