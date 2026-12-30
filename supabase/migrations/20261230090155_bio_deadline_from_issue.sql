-- Anchor the grace period to issuance, including for members who never sign in.
-- Acknowledgement is recorded separately and cannot extend the deadline.
CREATE OR REPLACE FUNCTION private.hide_due_bios()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  candidate record;
  total integer := 0;
begin
  for candidate in
    select l.user_id from private.bio_correction_notices n
    join public.companion_listings l on l.user_id=n.user_id
    where n.hidden_at is null and n.resolved_at is null and md5(l.bio)=n.flagged_hash
      and (n.kind='immediate' or n.issued_at <= now()-interval '24 hours')
    for update of l skip locked
  loop
    update private.bio_correction_notices set hidden_at=now()
      where user_id=candidate.user_id and hidden_at is null and resolved_at is null;
    if found then
      update public.companion_listings set bio='' where user_id=candidate.user_id;
      total := total+1;
    end if;
  end loop;
  return total;
end;
$function$;

CREATE OR REPLACE FUNCTION private.my_bio_notice(p_seen uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  n private.bio_correction_notices;
begin
  if uid is null then return null; end if;
  if p_seen is not null then
    update private.bio_correction_notices set first_shown_at = now()
    where user_id=uid and notice_id=p_seen and resolved_at is null and first_shown_at is null;
  end if;
  select * into n from private.bio_correction_notices
    where user_id=uid and resolved_at is null and (p_seen is null or notice_id=p_seen);
  if not found then return null; end if;
  return jsonb_build_object('id',n.notice_id,'kind',n.kind,'hidden',n.hidden_at is not null,
    'deadline',case when n.kind <> 'immediate' then n.issued_at + interval '24 hours' end,
    'shown',n.first_shown_at is not null);
end;
$function$;
