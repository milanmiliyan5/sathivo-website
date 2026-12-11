create function sathivo_rpc_internal.issue_reviewed_policy_warning(p_report_id uuid,p_confirmed boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); r public.user_reports%rowtype; recipient text; warning_id uuid;
begin
 if actor is null or not exists(select 1 from public.platform_admins where user_id=actor and role='owner') then raise exception 'Owner access required' using errcode='42501'; end if;
 if p_confirmed is distinct from true then raise exception 'Explicit confirmation required'; end if;
 select * into r from public.user_reports where id=p_report_id for update;
 if not found or r.status<>'reviewed' or r.booking_id is null or r.reason not in ('sexual-content','harassment') then raise exception 'Only reviewed booking-related boundary or harassment reports are eligible'; end if;
 if r.reported_user_id=actor or exists(select 1 from public.platform_admins where user_id=r.reported_user_id) then raise exception 'Admin accounts cannot receive this warning' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(r.reported_user_id::text, 6106));
 if exists(select 1 from public.account_policy_warnings where source_report_id=r.id) then raise exception 'A warning has already been issued for this report'; end if;
 if exists(select 1 from public.account_policy_warnings where user_id=r.reported_user_id and acknowledged_at is null) then raise exception 'This member already has a pending warning'; end if;
 select pg_catalog.left(pg_catalog.btrim(display_name),80) into recipient from public.member_profiles where user_id=r.reported_user_id;
 if recipient is null or pg_catalog.length(recipient)<2 then recipient:='Member'; end if;
 insert into public.account_policy_warnings(user_id,source_report_id,display_name) values(r.reported_user_id,r.id,recipient) returning id into warning_id;
 insert into public.founder_audit(actor_id,action,target,before_value,after_value) values(actor,'policy_warning_issued',r.reported_user_id::text,null,r.id::text);
 update public.user_reports set status='actioned' where id=r.id;
 return warning_id;
end $$;
revoke all on function sathivo_rpc_internal.issue_reviewed_policy_warning(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function sathivo_rpc_internal.issue_reviewed_policy_warning(uuid,boolean) to authenticated;
create function public.issue_reviewed_policy_warning(p_report_id uuid,p_confirmed boolean)
returns uuid language sql volatile security invoker set search_path='' as $$
select sathivo_rpc_internal.issue_reviewed_policy_warning(p_report_id,p_confirmed)
$$;
revoke all on function public.issue_reviewed_policy_warning(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.issue_reviewed_policy_warning(uuid,boolean) to authenticated;
