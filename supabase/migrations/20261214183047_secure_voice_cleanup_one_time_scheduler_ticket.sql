-- Short-lived single-use cleanup tickets. No reusable scheduler secret in source or request queue.
create table if not exists sathivo_voice_internal.cleanup_ticket (
 singleton boolean primary key default true check(singleton),
 token_hash bytea not null,
 expires_at timestamptz not null,
 dry_run boolean not null default true
);
alter table sathivo_voice_internal.cleanup_ticket enable row level security;
revoke all on sathivo_voice_internal.cleanup_ticket from public,anon,authenticated,service_role;

create or replace function sathivo_voice_internal.consume_cleanup_ticket(p_token text)
returns text language plpgsql security definer set search_path to '' as $$
declare mode text;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null;end if;
 delete from sathivo_voice_internal.cleanup_ticket
 where singleton and expires_at>now() and token_hash=extensions.digest(p_token,'sha256')
 returning case when dry_run then 'dry_run' else 'cleanup' end into mode;
 return mode;
end $$;
revoke all on function sathivo_voice_internal.consume_cleanup_ticket(text) from public,anon,authenticated;
grant execute on function sathivo_voice_internal.consume_cleanup_ticket(text) to service_role;
create or replace function public.consume_voice_cleanup_ticket(p_token text)
returns text language sql security invoker set search_path to '' as $$
 select sathivo_voice_internal.consume_cleanup_ticket(p_token)
$$;
revoke all on function public.consume_voice_cleanup_ticket(text) from public,anon,authenticated;
grant execute on function public.consume_voice_cleanup_ticket(text) to service_role;

create or replace function sathivo_voice_internal.issue_cleanup_request(p_dry_run boolean default true)
returns bigint language plpgsql security invoker set search_path to '' as $$
declare token text:=encode(extensions.gen_random_bytes(32),'hex'); jwt text;
begin
 select decrypted_secret into jwt from vault.decrypted_secrets where name='sathivo_voice_cleanup_anon_jwt_v1';
 if jwt is null then raise exception 'Voice cleanup scheduler credential missing';end if;
 insert into sathivo_voice_internal.cleanup_ticket(singleton,token_hash,expires_at,dry_run)
 values(true,extensions.digest(token,'sha256'),now()+interval '2 minutes',coalesce(p_dry_run,true))
 on conflict(singleton) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at,dry_run=excluded.dry_run;
 return net.http_post(url:='https://ujutlzjsgbqtlisecpnh.supabase.co/functions/v1/cleanup-booking-voice',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||jwt,'x-sathivo-cleanup-ticket',token),
 body:='{}'::jsonb,timeout_milliseconds:=30000);
end $$;
revoke all on function sathivo_voice_internal.issue_cleanup_request(boolean) from public,anon,authenticated,service_role;
