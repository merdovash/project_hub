-- Отдельные права на просмотр. Администратору доступно всё независимо от этих флагов.
ALTER TABLE users ADD COLUMN IF NOT EXISTS can_view_logs BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS can_view_users BOOLEAN NOT NULL DEFAULT FALSE;
