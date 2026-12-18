CREATE TRIGGER reject_payments BEFORE INSERT ON schema_migrations
WHEN NEW.version = 2
BEGIN
    SELECT RAISE(ABORT, 'cannot record payments migration');
END;
