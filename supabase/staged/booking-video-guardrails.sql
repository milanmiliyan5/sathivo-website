-- Additive migration for the deployed, closed video pilot.
begin;
create table sathivo_video_internal.relay_issuance (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.booking_requests(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 issued_at timestamptz not null default clock_timestamp()
);
create index video_relay_issued_at on sathivo_video_internal.relay_issuance(issued_at);
create index video_relay_user_issued on sathivo_video_internal.relay_issuance(user_id,issued_at);
alter table sathivo_video_internal.relay_issuance enable row level security;
revoke all on sathivo_video_internal.relay_issuance from public,anon,authenticated;
-- Rate-limit even direct API requests. Only enrolled participants can reserve credentials.
create function public.booking_video_reserve_relay(p_booking uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t timestamptz;
begin
 if actor is null or not sathivo_video_internal.eligible(p_booking,actor) then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(34981,20261219);
 t:=clock_timestamp();
 if (select count(*) from sathivo_video_internal.relay_issuance where user_id=actor and issued_at>t-interval '1 minute')>=4 then return false; end if;
 if (select count(*) from sathivo_video_internal.relay_issuance where user_id=actor and issued_at>t-interval '24 hours')>=60 then return false; end if;
 if (select count(*) from sathivo_video_internal.relay_issuance where issued_at>t-interval '24 hours')>=160 then return false; end if;
 insert into sathivo_video_internal.relay_issuance(booking_id,user_id) values(p_booking,actor);
 return true;
end;
$$;
revoke all on function public.booking_video_reserve_relay(uuid) from public,anon,authenticated;
grant execute on function public.booking_video_reserve_relay(uuid) to authenticated;
create or replace function public.booking_video_action(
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
  -- Global admission lock ensures two simultaneous start requests cannot exceed the cap.
  perform pg_catalog.pg_advisory_xact_lock(34981,20261218);
  t:=clock_timestamp();
  if (select count(*) from sathivo_video_internal.calls where status in('ringing','connecting','active') and expires_at>t)>=20 then raise exception 'Video call capacity reached. Please try again later.'; end if;
  if exists(select 1 from sathivo_video_internal.calls where status in('ringing','connecting','active') and expires_at>t and (actor in(caller_id,receiver_id) or peer in(caller_id,receiver_id))) then raise exception 'One of the members is already in a video call.'; end if;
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
create or replace function sathivo_video_internal.cleanup() returns void language plpgsql set search_path='' as $$
begin
 with expired as (
  update sathivo_video_internal.calls set status=case status when 'ringing' then 'missed' when 'active' then 'expired' else 'failed' end,
   ended_at=expires_at,offer=null,answer=null
  where status in('ringing','connecting','active') and expires_at<=clock_timestamp()
  returning booking_id
 ) insert into public.booking_video_updates(booking_id)
 select distinct booking_id from expired on conflict(booking_id) do update set revision=gen_random_uuid();
 delete from sathivo_video_internal.calls where ended_at<now()-interval '30 days';
 delete from sathivo_video_internal.relay_issuance where issued_at<now()-interval '24 hours';
end;
$$;
commit;
