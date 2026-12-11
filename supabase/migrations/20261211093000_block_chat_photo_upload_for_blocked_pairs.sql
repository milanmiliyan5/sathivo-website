alter policy booking_chat_photo_insert on storage.objects to authenticated with check (
 bucket_id = 'booking-chat-photos'
 and (storage.foldername(name))[2] = (select auth.uid())::text
 and exists (
  select 1 from public.booking_requests b
  where b.id::text = (storage.foldername(objects.name))[1]
    and b.status = 'accepted'
    and (b.customer_id = (select auth.uid()) or b.companion_id = (select auth.uid()))
    and not exists (
      select 1 from public.user_blocks ub where
       (ub.blocker_id=b.customer_id and ub.blocked_id=b.companion_id)
       or (ub.blocker_id=b.companion_id and ub.blocked_id=b.customer_id)
    )
 )
);
