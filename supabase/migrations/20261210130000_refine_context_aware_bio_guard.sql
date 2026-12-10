create or replace function private.sathivo_guard_bio_content()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare normalized text;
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
 normalized := regexp_replace(lower(coalesce(new.bio,'')), '(^|[^a-z0-9])(non[ -]+sexual|no[ -]+(sexual[ -]+services?|sex|dating|romantic[ -]+services?|escort[ -]+services?|hookups?)|not[ -]+(dating|offering[ -]+sexual[ -]+services?)|(same|opposite)[ -]+sex|sex[ -]+education)(?=$|[^a-z0-9])', ' ', 'g');
 if normalized ~ '(^|[^a-z0-9])(s[ ._-]*[e3€][ ._-]*x|sexual|escort[ -]+(services?|for[ -]+hire)|hook[ -]?ups?|sugar[ -]+(daddy|baby)|happy[ -]+ending|adult[ -]+services?|boobs[ -]+sucking)(?=$|[^a-z0-9])' or normalized ~ '(^|[^a-z0-9])((rental|rented|rent|temporary|paid)[ -]+(boyfriend|girlfriend)|(boyfriend|girlfriend)[ -]+(experience|for[ -]+hire)|romantic[ -]+(dating|services?)|(paid|casual)[ -]+dating|dating[ -]+(with[ -]+me|services?|for[ -]+hire)|escort[ -]+booking)(?=$|[^a-z0-9])' then
  raise exception using errcode='23514', message='SATHIVO_BIO_RESTRICTED: Please update your bio. Sathivo allows strictly platonic companionship, not sexual or paid romantic services.';
 end if;
 return new;
end;
$$;
revoke execute on function private.sathivo_guard_bio_content() from public, anon, authenticated;
