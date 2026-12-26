SET LOCAL lock_timeout='2s';
-- Server-side fixed-window marketplace spam protection.
-- One private row per account/scope (not one row per request/window).
CREATE TABLE private.marketplace_write_limits (
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('booking_hour','booking_day','message_minute','message_hour')),
  window_start timestamptz NOT NULL,
  hits integer NOT NULL CHECK (hits > 0),
  PRIMARY KEY (actor_id, scope)
);
ALTER TABLE private.marketplace_write_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.marketplace_write_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.consume_marketplace_write_limit(p_actor uuid, p_scope text)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  window_seconds integer;
  max_hits integer;
  bucket timestamptz;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Invalid marketplace actor' USING ERRCODE='22023';
  END IF;
  CASE p_scope
    WHEN 'booking_hour' THEN window_seconds:=3600; max_hits:=30;
    WHEN 'booking_day' THEN window_seconds:=86400; max_hits:=60;
    WHEN 'message_minute' THEN window_seconds:=60; max_hits:=60;
    WHEN 'message_hour' THEN window_seconds:=3600; max_hits:=600;
    ELSE RAISE EXCEPTION 'Invalid marketplace scope' USING ERRCODE='22023';
  END CASE;
  bucket:=pg_catalog.to_timestamp(pg_catalog.floor(extract(epoch FROM pg_catalog.clock_timestamp())/window_seconds)*window_seconds);
  INSERT INTO private.marketplace_write_limits AS counter(actor_id,scope,window_start,hits)
  VALUES(p_actor,p_scope,bucket,1)
  ON CONFLICT(actor_id,scope) DO UPDATE
  SET window_start=greatest(counter.window_start,excluded.window_start),
      hits=CASE WHEN counter.window_start<excluded.window_start THEN 1 ELSE counter.hits+1 END
  WHERE counter.window_start<excluded.window_start OR counter.hits<max_hits;
  RETURN FOUND;
END;
$function$;
REVOKE ALL ON FUNCTION private.consume_marketplace_write_limit(uuid,text) FROM PUBLIC, anon, authenticated, service_role;

-- Runs after existing BEFORE guards and before notifications. RLS still applies.
-- Count the inserted actor (including server-verified voice inserts), never a client-supplied timestamp.
CREATE FUNCTION private.guard_marketplace_write_rate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Invalid marketplace rate trigger' USING ERRCODE='22023';
  END IF;
  IF TG_TABLE_NAME='booking_requests' THEN
    IF NOT private.consume_marketplace_write_limit(NEW.customer_id,'booking_hour') THEN
      RAISE EXCEPTION 'Sathivo: Too many booking requests. Please try again later.' USING ERRCODE='PT429';
    END IF;
    IF NOT private.consume_marketplace_write_limit(NEW.customer_id,'booking_day') THEN
      RAISE EXCEPTION 'Sathivo: Too many booking requests. Please try again later.' USING ERRCODE='PT429';
    END IF;
  ELSIF TG_TABLE_NAME='booking_messages' THEN
    IF NOT private.consume_marketplace_write_limit(NEW.sender_id,'message_minute') THEN
      RAISE EXCEPTION 'Sathivo: Too many messages. Please wait before sending again.' USING ERRCODE='PT429';
    END IF;
    IF NOT private.consume_marketplace_write_limit(NEW.sender_id,'message_hour') THEN
      RAISE EXCEPTION 'Sathivo: Too many messages. Please wait before sending again.' USING ERRCODE='PT429';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid marketplace rate trigger' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.guard_marketplace_write_rate() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER zz_marketplace_write_rate BEFORE INSERT ON public.booking_requests
FOR EACH ROW EXECUTE FUNCTION private.guard_marketplace_write_rate();
CREATE TRIGGER zz_marketplace_write_rate BEFORE INSERT ON public.booking_messages
FOR EACH ROW EXECUTE FUNCTION private.guard_marketplace_write_rate();
