-- Only the public copy is suppressed. The member keeps the original in the editor.
set local lock_timeout = '2s';
create table private.bio_correction_notices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  notice_id uuid unique not null default gen_random_uuid(),
  kind text not null check (kind in ('immediate','content','privacy')),
  flagged_hash text not null,
  issued_at timestamptz not null default now(),
  first_shown_at timestamptz,
  hidden_at timestamptz,
  resolved_at timestamptz
);
alter table private.bio_correction_notices enable row level security;
revoke all on private.bio_correction_notices from public,anon,authenticated;

-- A read never starts the grace period. A rendered notice can be marked once by its recipient.
create function private.my_bio_notice(p_seen uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
    'deadline',case when n.kind <> 'immediate' then n.first_shown_at + interval '24 hours' end,
    'shown',n.first_shown_at is not null);
end;
$$;
create function public.my_bio_notice(p_seen uuid default null)
returns jsonb language sql security invoker set search_path = ''
return private.my_bio_notice(p_seen);
revoke all on function private.my_bio_notice(uuid), public.my_bio_notice(uuid) from public, anon;
grant execute on function private.my_bio_notice(uuid), public.my_bio_notice(uuid) to authenticated;

-- The normal publication and content guards still apply. Never republish a stale hidden draft.
create function private.check_bio_correction()
returns trigger language plpgsql security definer set search_path = 'pg_catalog' as $$
declare
  n private.bio_correction_notices;
begin
  if tg_op='UPDATE' and new.bio is not distinct from old.bio then return new; end if;
  select * into n from private.bio_correction_notices where user_id=new.user_id;
  if tg_table_name='companion_listings' and new.bio='' then
    if tg_op='UPDATE' and n.resolved_at is null and n.hidden_at is not null
       and md5(old.bio)=n.flagged_hash then return new; end if;
    raise exception using errcode='23514',message='A public bio must have at least 20 characters.';
  end if;
  if n.user_id is null or coalesce(new.bio,'')='' then return new; end if;
  if md5(new.bio)=n.flagged_hash and (n.hidden_at is not null or n.resolved_at is not null) then
    raise exception using errcode='23514',message='SATHIVO_BIO_CORRECTION: Please update your bio before publishing.';
  end if;
  if n.resolved_at is null and normalize(new.bio,NFKC) ~* '([0-9][[:space:]()+.−_-]*){10}|[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}' then
    raise exception using errcode='23514',message='SATHIVO_BIO_CONTACT: Remove phone numbers and email addresses from your bio.';
  end if;
  return new;
end;
$$;

-- Clear only after a successful public write, never on a draft or an unrelated update.
create function private.resolve_bio_correction()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.bio <> '' and (tg_op='INSERT' or new.bio is distinct from old.bio) then
    update private.bio_correction_notices set resolved_at=now()
      where user_id=new.user_id and resolved_at is null and flagged_hash<>md5(new.bio);
  end if;
  return new;
end;
$$;

-- Lock the listing before the notice, as in the correction trigger. Skip stale snapshots.
create function private.hide_due_bios()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  candidate record;
  total integer := 0;
begin
  for candidate in
    select l.user_id from private.bio_correction_notices n
    join public.companion_listings l on l.user_id=n.user_id
    where n.hidden_at is null and n.resolved_at is null and md5(l.bio)=n.flagged_hash
      and (n.kind='immediate' or n.first_shown_at <= now()-interval '24 hours')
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
$$;
revoke all on function private.check_bio_correction(), private.resolve_bio_correction(),
  private.hide_due_bios() from public,anon,authenticated;

alter table public.companion_listings drop constraint companion_listings_bio_check,
  add constraint companion_listings_bio_check check (bio='' or char_length(trim(bio)) between 20 and 600);
create trigger bio_correction_listing before insert or update of bio on public.companion_listings
for each row execute function private.check_bio_correction();
create trigger bio_correction_profile before insert or update of bio on public.member_profiles
for each row execute function private.check_bio_correction();
create trigger bio_correction_resolved after insert or update of bio on public.companion_listings
for each row execute function private.resolve_bio_correction();
select cron.schedule('sathivo-bio-expiry','* * * * *','select private.hide_due_bios()');
notify pgrst, 'reload schema';
