-- One nonblank character is sufficient. The empty string remains reserved for
-- the existing moderation workflow, guarded by private.check_bio_correction.
set local lock_timeout = '2s';
set local statement_timeout = '10s';

alter table public.companion_listings
  drop constraint companion_listings_bio_check,
  add constraint companion_listings_bio_check check (
    bio = '' or (bio ~ '[^[:space:]]' and char_length(trim(bio)) between 1 and 600)
  );

-- Keep the existing trigger, owner, permissions and enforcement. Only the
-- empty-bio error message changes.
create or replace function private.check_bio_correction()
returns trigger language plpgsql security definer set search_path = 'pg_catalog' as $$
declare
  n private.bio_correction_notices;
begin
  if tg_op='UPDATE' and new.bio is not distinct from old.bio then return new; end if;
  select * into n from private.bio_correction_notices where user_id=new.user_id;
  if tg_table_name='companion_listings' and new.bio='' then
    if tg_op='UPDATE' and n.resolved_at is null and n.hidden_at is not null
       and md5(old.bio)=n.flagged_hash then return new; end if;
    raise exception using errcode='23514',message='Add a bio before publishing.';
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
