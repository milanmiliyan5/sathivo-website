-- Additive changes for the closed video pilot. Only live, eligible incoming calls can alert.
begin;
alter table sathivo_video_internal.calls add column if not exists push_claimed_at timestamptz;
-- The authenticated receiver sees only short-lived, non-media information.
create or replace function public.booking_video_incoming()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('call_id',c.id,'booking_id',c.booking_id,
   'caller_name',coalesce(nullif(m.display_name,''),'Sathivo member'),
   'expires_at',c.expires_at,'server_time',statement_timestamp())
 from sathivo_video_internal.calls c
 left join public.member_profiles m on m.user_id=c.caller_id
 where auth.uid() is not null and c.receiver_id=auth.uid()
   and c.status='ringing' and c.expires_at>statement_timestamp()
   and sathivo_video_internal.eligible(c.booking_id,auth.uid())
   and coalesce((select receive from sathivo_video_internal.preferences p
     where p.booking_id=c.booking_id and p.user_id=c.receiver_id),true)
 order by c.created_at desc limit 1;
$$;
revoke all on function public.booking_video_incoming() from public,anon,authenticated,service_role;
grant execute on function public.booking_video_incoming() to authenticated;
-- Only the authenticated Edge Function's service-role client can claim delivery.
-- Coordinate with booking_video_action on the booking lock; no client may choose a recipient.
create or replace function public.booking_video_claim_push(p_booking uuid,p_call uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c sathivo_video_internal.calls%rowtype;
begin
 if p_actor is null or p_call is null or p_booking is null then return null; end if;
 perform 1 from public.booking_requests b where b.id=p_booking
   and p_actor in(b.customer_id,b.companion_id) for update;
 if not found or not sathivo_video_internal.eligible(p_booking,p_actor) then return null; end if;
 update sathivo_video_internal.calls v set push_claimed_at=clock_timestamp()
 where v.id=p_call and v.booking_id=p_booking and v.caller_id=p_actor
   and v.status='ringing' and v.expires_at>clock_timestamp()+interval '2 seconds'
   and v.push_claimed_at is null
   and sathivo_video_internal.eligible(p_booking,v.receiver_id)
   and coalesce((select receive from sathivo_video_internal.preferences p
      where p.booking_id=v.booking_id and p.user_id=v.receiver_id),true)
 returning v.* into c;
 if not found then return null; end if;
 return jsonb_build_object('receiver_id',c.receiver_id,'expires_at',c.expires_at);
end;
$$;
revoke all on function public.booking_video_claim_push(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.booking_video_claim_push(uuid,uuid,uuid) to service_role;
commit;
