-- 停止の確認と書き込みの間に停止されても、停止した利用者のログインの記録は
-- 増やさない。
CREATE TRIGGER trg_auth_users_refuse_blocked BEFORE INSERT ON auth_users
WHEN EXISTS (SELECT 1 FROM users WHERE id = NEW.id AND access_status = 'blocked')
BEGIN
  SELECT RAISE(ABORT, 'blocked user');
END;

CREATE TRIGGER trg_auth_accounts_refuse_blocked BEFORE INSERT ON auth_accounts
WHEN EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND access_status = 'blocked')
BEGIN
  SELECT RAISE(ABORT, 'blocked user');
END;

CREATE TRIGGER trg_auth_sessions_refuse_blocked BEFORE INSERT ON auth_sessions
WHEN EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND access_status = 'blocked')
BEGIN
  SELECT RAISE(ABORT, 'blocked user');
END;
