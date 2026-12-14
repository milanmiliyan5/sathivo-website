-- Stage an empty private bucket. No client upload/read policies until the authenticated voice endpoint and lifecycle are verified.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('booking-chat-voice','booking-chat-voice',false,1920044,array['audio/wav']::text[])
on conflict (id) do nothing;
