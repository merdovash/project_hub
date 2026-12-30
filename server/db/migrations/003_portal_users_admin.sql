-- Администратор portal видит логи и управляет ролями пользователей.
ALTER TABLE users ADD COLUMN IF NOT EXISTS admin BOOLEAN NOT NULL DEFAULT FALSE;
