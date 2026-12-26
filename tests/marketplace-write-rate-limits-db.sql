-- Run as a database administrator against a database with at least two accounts.
-- Temporary tables only; every counter update is rolled back. Never insert real bookings/messages.
BEGIN;
SET LOCAL statement_timeout='10s';
CREATE TEMP TABLE booking_requests(customer_id uuid NOT NULL);
CREATE TEMP TABLE booking_messages(sender_id uuid NOT NULL);
CREATE TRIGGER test_rate BEFORE INSERT ON pg_temp.booking_requests FOR EACH ROW EXECUTE FUNCTION private.guard_marketplace_write_rate();
CREATE TRIGGER test_rate BEFORE INSERT ON pg_temp.booking_messages FOR EACH ROW EXECUTE FUNCTION private.guard_marketplace_write_rate();
DO $test$
DECLARE
  a uuid; b uuid; n integer;
BEGIN
  SELECT u.id INTO a FROM auth.users u WHERE NOT EXISTS(SELECT 1 FROM private.marketplace_write_limits c WHERE c.actor_id=u.id) ORDER BY u.id LIMIT 1;
  SELECT u.id INTO b FROM auth.users u WHERE u.id<>a AND NOT EXISTS(SELECT 1 FROM private.marketplace_write_limits c WHERE c.actor_id=u.id) ORDER BY u.id LIMIT 1;
  IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Need two existing account identifiers for rollback-only counter test'; END IF;
  FOR n IN 1..30 LOOP INSERT INTO pg_temp.booking_requests VALUES(a); END LOOP;
  BEGIN INSERT INTO pg_temp.booking_requests VALUES(a); RAISE EXCEPTION 'Booking limit bypass'; EXCEPTION WHEN SQLSTATE 'PT429' THEN NULL; END;
  IF (SELECT hits FROM private.marketplace_write_limits WHERE actor_id=a AND scope='booking_hour')<>30 THEN RAISE EXCEPTION 'Booking count mismatch'; END IF;
  INSERT INTO pg_temp.booking_requests VALUES(b);
  UPDATE private.marketplace_write_limits SET window_start=window_start-interval '1 hour' WHERE actor_id=a AND scope='booking_hour';
  UPDATE private.marketplace_write_limits SET hits=60 WHERE actor_id=a AND scope='booking_day';
  BEGIN INSERT INTO pg_temp.booking_requests VALUES(a); RAISE EXCEPTION 'Daily limit bypass'; EXCEPTION WHEN SQLSTATE 'PT429' THEN NULL; END;
  IF (SELECT hits FROM private.marketplace_write_limits WHERE actor_id=a AND scope='booking_hour')<>30 THEN RAISE EXCEPTION 'Rejected booking did not roll back'; END IF;
  UPDATE private.marketplace_write_limits SET window_start=window_start-interval '1 day' WHERE actor_id=a AND scope='booking_day';
  INSERT INTO pg_temp.booking_requests VALUES(a);
  IF (SELECT hits FROM private.marketplace_write_limits WHERE actor_id=a AND scope='booking_hour')<>1 THEN RAISE EXCEPTION 'Window failed to reset'; END IF;
  FOR n IN 1..60 LOOP INSERT INTO pg_temp.booking_messages VALUES(a); END LOOP;
  BEGIN INSERT INTO pg_temp.booking_messages VALUES(a); RAISE EXCEPTION 'Message limit bypass'; EXCEPTION WHEN SQLSTATE 'PT429' THEN NULL; END;
  INSERT INTO pg_temp.booking_messages VALUES(b);
  UPDATE private.marketplace_write_limits SET window_start=window_start-interval '1 minute' WHERE actor_id=a AND scope='message_minute';
  UPDATE private.marketplace_write_limits SET hits=600 WHERE actor_id=a AND scope='message_hour';
  BEGIN INSERT INTO pg_temp.booking_messages VALUES(a); RAISE EXCEPTION 'Hourly message limit bypass'; EXCEPTION WHEN SQLSTATE 'PT429' THEN NULL; END;
  IF (SELECT hits FROM private.marketplace_write_limits WHERE actor_id=a AND scope='message_minute')<>60 THEN RAISE EXCEPTION 'Rejected message did not roll back'; END IF;
  IF has_table_privilege('authenticated','private.marketplace_write_limits','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('anon','private.marketplace_write_limits','SELECT,INSERT,UPDATE,DELETE') OR has_function_privilege('authenticated','private.consume_marketplace_write_limit(uuid,text)','EXECUTE') OR has_function_privilege('anon','private.guard_marketplace_write_rate()','EXECUTE') THEN RAISE EXCEPTION 'Rate limit internals are exposed'; END IF;
END $test$;
SELECT 'limits, independent actors, reset, rollback and grants verified' AS result;
ROLLBACK;
