-- Assistant accounts (staff with limited admin access). Safe to re-run.
-- The server also applies this itself the first time an assistant is created.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','assistant','student'));
