-- Explicitly staged; not automatically applied with the production migrations.
-- No pilot rows or TURN credentials are provisioned by this script.
begin;
create schema sathivo_video_internal;
revoke all on schema sathivo_video_internal from public,anon,authenticated;
create table sathivo_video_internal.pilots (
 booking_id uuid primary key references public.booking_requests(id) on delete cascade,
 customer_id uuid not null references auth.users(id) on delete cascade,
 companion_id uuid not null references auth.users(id) on delete cascade,
 expires_at timestamptz not null
);
create table sathivo_video_internal.preferences (
 booking_id uuid not null references public.booking_requests(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 receive boolean not null default true,
 primary key(booking_id,user_id)
);
create table sathivo_video_internal.calls (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.booking_requests(id) on delete cascade,
 caller_id uuid not null references auth.users(id) on delete cascade,
 receiver_id uuid not null references auth.users(id) on delete cascade,
 caller_tab uuid not null, receiver_tab uuid,
 status text not null check(status in ('ringing','connecting','active','declined','missed','ended','failed','expired')),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 started_at timestamptz, ended_at timestamptz,
 caller_connected boolean not null default false, receiver_connected boolean not null default false,
 offer text, answer text
);
create unique index video_one_open_booking on sathivo_video_internal.calls(booking_id)
 where status in ('ringing','connecting','active');
create index video_calls_recent on sathivo_video_internal.calls(created_at desc);
create index video_calls_receiver on sathivo_video_internal.calls(receiver_id,created_at desc);
create index video_calls_caller on sathivo_video_internal.calls(caller_id,created_at desc);
alter table sathivo_video_internal.pilots enable row level security;
alter table sathivo_video_internal.preferences enable row level security;
alter table sathivo_video_internal.calls enable row level security;
revoke all on all tables in schema sathivo_video_internal from public,anon,authenticated;
-- Only a harmless invalidation token is published; never SDP, camera/audio or TURN credentials.
create table public.booking_video_updates (
 booking_id uuid primary key references public.booking_requests(id) on delete cascade,
 revision uuid not null default gen_random_uuid()
);
alter table public.booking_video_updates enable row level security;
revoke all on public.booking_video_updates from public,anon,authenticated;
grant select on public.booking_video_updates to authenticated;
create function sathivo_video_internal.eligible(p_booking uuid,p_actor uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.booking_requests b join sathivo_video_internal.pilots p on p.booking_id=b.id
  where b.id=p_booking and b.status='accepted' and p.expires_at>now()
    and p.customer_id=b.customer_id and p.companion_id=b.companion_id
    and p_actor in (b.customer_id,b.companion_id)
    and b.customer_id<>b.companion_id
    and not exists(select 1 from public.user_blocks x where
      (x.blocker_id=b.customer_id and x.blocked_id=b.companion_id) or
      (x.blocker_id=b.companion_id and x.blocked_id=b.customer_id))
    and not exists(select 1 from public.founder_member_restrictions x where x.restricted and x.user_id in(b.customer_id,b.companion_id))
    and 2=(select count(*) from public.member_profiles m where m.user_id in(b.customer_id,b.companion_id) and m.adult_confirmed and m.boundaries_accepted)
 );
$$;
create function public.booking_video_available(p_booking uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and sathivo_video_internal.eligible(p_booking,auth.uid());
$$;
revoke all on function public.booking_video_available(uuid) from public,anon,authenticated;
grant execute on function public.booking_video_available(uuid) to authenticated;
create policy "video updates for eligible booking members" on public.booking_video_updates
 for select to authenticated using(public.booking_video_available(booking_id));
alter publication supabase_realtime add table public.booking_video_updates;
create function sathivo_video_internal.notify(p_booking uuid) returns void
language sql set search_path='' as $$
 insert into public.booking_video_updates(booking_id) values(p_booking)
 on conflict(booking_id) do update set revision=gen_random_uuid();
$$;
-- Serialize actions on the booking row; database clock controls ring/setup/call deadlines.
create function public.booking_video_action(
 p_booking uuid,p_tab uuid,p_action text default 'state',p_call uuid default null,
 p_receive boolean default null,p_sdp text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); b public.booking_requests%rowtype;
 c sathivo_video_internal.calls%rowtype; peer uuid;
 my_receive boolean; peer_receive boolean; changed boolean:=false;
 t timestamptz:=clock_timestamp(); active_call jsonb:=null; owns boolean;
begin
 if actor is null or p_tab is null then return jsonb_build_object('available',false); end if;
 select * into b from public.booking_requests where id=p_booking and actor in(customer_id,companion_id) for update;
 if not found then return jsonb_build_object('available',false); end if;
 t:=clock_timestamp();
 if not sathivo_video_internal.eligible(p_booking,actor) then
  update sathivo_video_internal.calls set status='ended',ended_at=t,offer=null,answer=null
   where booking_id=p_booking and status in('ringing','connecting','active');
  if found then perform sathivo_video_internal.notify(p_booking); end if;
  return jsonb_build_object('available',false);
 end if;
 peer:=case when actor=b.customer_id then b.companion_id else b.customer_id end;
 update sathivo_video_internal.calls set status=case when status='ringing' then 'missed' when status='active' then 'expired' else 'failed' end,
  ended_at=expires_at,offer=null,answer=null where booking_id=p_booking and status in('ringing','connecting','active') and expires_at<=t;
 changed:=found;
 select coalesce((select receive from sathivo_video_internal.preferences where booking_id=p_booking and user_id=actor),true),
        coalesce((select receive from sathivo_video_internal.preferences where booking_id=p_booking and user_id=peer),true)
 into my_receive,peer_receive;
 select * into c from sathivo_video_internal.calls where booking_id=p_booking and status in('ringing','connecting','active');
 if p_action='receive' then
  if p_receive is null then raise exception 'Invalid preference'; end if;
  insert into sathivo_video_internal.preferences values(p_booking,actor,p_receive)
   on conflict(booking_id,user_id) do update set receive=excluded.receive;
  my_receive:=p_receive;changed:=true;
  if not p_receive and c.status='ringing' and c.receiver_id=actor then
   update sathivo_video_internal.calls set status='declined',ended_at=t,offer=null,answer=null where id=c.id;
  end if;
 elsif p_action='start' then
  if not peer_receive then raise exception 'Video calls are off'; end if;
  if c.id is not null then raise exception 'Call already in progress'; end if;
  if exists(select 1 from sathivo_video_internal.calls where booking_id=p_booking and caller_id=actor and created_at>t-interval '8 seconds') then raise exception 'Please wait before calling again'; end if;
  if p_sdp is null or length(p_sdp)>32000 or left(p_sdp,3)<>'v=0' then raise exception 'Invalid call offer'; end if;
  insert into sathivo_video_internal.calls(booking_id,caller_id,receiver_id,caller_tab,status,expires_at,offer)
   values(p_booking,actor,peer,p_tab,'ringing',t+interval '35 seconds',p_sdp);
  changed:=true;
 elsif p_action in('answer','decline','connected','end','failed') then
  if c.id is null or p_call is distinct from c.id then raise exception 'Call is no longer available'; end if;
  owns:=(actor=c.caller_id and p_tab=c.caller_tab) or (actor=c.receiver_id and p_tab=c.receiver_tab);
  if p_action='answer' then
   if c.status<>'ringing' or actor<>c.receiver_id or not my_receive then raise exception 'Call unavailable'; end if;
   if p_sdp is null or length(p_sdp)>32000 or left(p_sdp,3)<>'v=0' then raise exception 'Invalid answer'; end if;
   update sathivo_video_internal.calls set receiver_tab=p_tab,status='connecting',answer=p_sdp,expires_at=t+interval '35 seconds' where id=c.id;
  elsif p_action='decline' then
   if c.status<>'ringing' or actor<>c.receiver_id then raise exception 'Cannot decline'; end if;
   update sathivo_video_internal.calls set status='declined',ended_at=t,offer=null,answer=null where id=c.id;
  elsif p_action='connected' then
   if not coalesce(owns,false) or c.status not in('connecting','active') then raise exception 'Call unavailable'; end if;
   update sathivo_video_internal.calls set caller_connected=caller_connected or actor=caller_id,
    receiver_connected=receiver_connected or actor=receiver_id where id=c.id returning * into c;
   if c.status='connecting' and c.caller_connected and c.receiver_connected then
    update sathivo_video_internal.calls set status='active',started_at=t,expires_at=t+interval '5 minutes',offer=null,answer=null where id=c.id;
   end if;
  else
   if not coalesce(owns,false) then raise exception 'Call unavailable'; end if;
   update sathivo_video_internal.calls set status=case when p_action='failed' then 'failed' else 'ended' end,ended_at=t,offer=null,answer=null where id=c.id;
  end if;
  changed:=true;
 elsif p_action<>'state' then raise exception 'Invalid video action';
 end if;
 if changed then perform sathivo_video_internal.notify(p_booking); end if;
 select * into c from sathivo_video_internal.calls where booking_id=p_booking and status in('ringing','connecting','active');
 if c.id is not null then
  owns:=coalesce((actor=c.caller_id and p_tab=c.caller_tab) or (actor=c.receiver_id and p_tab=c.receiver_tab),false);
  active_call:=jsonb_build_object('id',c.id,'status',c.status,'incoming',actor=c.receiver_id,'owned',owns,
   'expires_at',c.expires_at,'started_at',c.started_at,
   'offer',case when actor=c.receiver_id and c.status='ringing' then c.offer end,
   'answer',case when owns and actor=c.caller_id and c.status='connecting' then c.answer end);
 end if;
 return jsonb_build_object('available',true,'receive',my_receive,'peer_receive',peer_receive,'call',active_call,'server_time',clock_timestamp());
end;
$$;
revoke all on function public.booking_video_action(uuid,uuid,text,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.booking_video_action(uuid,uuid,text,uuid,boolean,text) to authenticated;
-- Owner-only history; excludes signaling and tab IDs.
create function public.booking_video_admin_history() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.platform_admins where user_id=auth.uid() and role='owner') then raise exception 'Not authorized'; end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from(
  select c.booking_id,coalesce(m.display_name,'Member') caller,coalesce(n.display_name,'Member') receiver,
   c.created_at,case when c.status in('ringing','connecting','active') and c.expires_at<=now() then case c.status when 'ringing' then 'missed' when 'active' then 'expired' else 'failed' end else c.status end status,
   case when c.started_at is null then 0 else greatest(0,least(300,extract(epoch from (least(coalesce(c.ended_at,now()),c.expires_at)-c.started_at))::int)) end duration_seconds
  from sathivo_video_internal.calls c left join public.member_profiles m on m.user_id=c.caller_id left join public.member_profiles n on n.user_id=c.receiver_id
  order by c.created_at desc limit 100) x),'[]'::jsonb);
end;
$$;
revoke all on function public.booking_video_admin_history() from public,anon,authenticated;
grant execute on function public.booking_video_admin_history() to authenticated;
-- Maintenance removes expired signaling even when both browsers disappear.
create function sathivo_video_internal.cleanup() returns void language plpgsql set search_path='' as $$
begin
 with expired as (
  update sathivo_video_internal.calls set status=case status when 'ringing' then 'missed' when 'active' then 'expired' else 'failed' end,
   ended_at=expires_at,offer=null,answer=null
  where status in('ringing','connecting','active') and expires_at<=clock_timestamp()
  returning booking_id
 ) insert into public.booking_video_updates(booking_id)
 select distinct booking_id from expired on conflict(booking_id) do update set revision=gen_random_uuid();
 delete from sathivo_video_internal.calls where ended_at<now()-interval '30 days';
end;
$$;
-- Set up a one-minute maintenance schedule before adding any pilot enrollment.
-- pg_cron must already be enabled by the operator.
select cron.schedule('sathivo-video-cleanup','* * * * *','select sathivo_video_internal.cleanup()');
revoke all on all functions in schema sathivo_video_internal from public,anon,authenticated;
commit;
