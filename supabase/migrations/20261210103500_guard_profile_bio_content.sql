-- No automatic suspension or data deletion. Legacy bios can be hidden or corrected.
create or replace function private.sathivo_guard_bio_content()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare
 normalized text;
begin
 if tg_table_name = 'companion_listings' then
  if not new.published then return new; end if;
  if tg_op = 'UPDATE' then
   if old.published and new.bio is not distinct from old.bio then return new; end if;
  end if;
 else
  if tg_op = 'UPDATE' then
   if new.bio is not distinct from old.bio then return new; end if;
  end if;
 end if;
 normalized := regexp_replace(lower(coalesce(new.bio,'')), '(^|[^a-z0-9])(non[ -]+sexual|no[ -]+sex|no[ -]+dating|not[ -]+dating)(?=$|[^a-z0-9])', ' ', 'g');
 if normalized ~ '(^|[^a-z0-9])(s[ ._-]*[e3€][ ._-]*x|sexual|sexy|escort|hook[ -]?up|dating|sugar[ -]+(daddy|baby)|(rental|rented|rent|temporary)[ -]+(boyfriend|girlfriend)|(boyfriend|girlfriend)[ -]+experience|romantic[ -]+(dating|moments|services?|conversations?)|happy[ -]+ending|adult[ -]+services?)(?=$|[^a-z0-9])' then
  raise exception using errcode='23514', message='SATHIVO_BIO_RESTRICTED: Your bio contains prohibited content. Sathivo allows strictly platonic companionship only. Please edit your bio.';
 end if;
 return new;
end;
$$;
create trigger sathivo_guard_member_bio before insert or update of bio on public.member_profiles for each row execute function private.sathivo_guard_bio_content();
create trigger sathivo_guard_listing_bio before insert or update of bio,published on public.companion_listings for each row execute function private.sathivo_guard_bio_content();
revoke execute on function private.sathivo_guard_bio_content() from public, anon, authenticated;
