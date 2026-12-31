import {effectiveBookingStatus,isAwaitingCompletion} from './booking-expiry.js?v=20261227-1';
import {createAdminSectionLoader,sectionDataset} from './admin-section-loader.js?v=20261227-health-1';
import {loadSystemHealth} from './admin-system-health.js?v=20261228-notify-health-1';
import {initAdminReferrals} from './admin-referrals.js?v=20261226-lazy-1';
import {initVideoHistory} from './admin-video-history.js?v=20261218-1';
import {avatarAsset} from './avatar-utils.js?v=20261121-avatars-1';
import {photoReviewKind} from './photo-review.js?v=20261210-1';
import {listingBioReview} from './listing-bio-review.js?v=20261231-bio-1';
import {initAppControl} from './admin-app-control.js?v=20261210-safe-publish-1';
import {initAdControls} from './admin-ad-controls.js?v=20261210-ad-hold-1';
import {initDeletions,refreshDeletions} from './admin-deletions.js?v=20261220-auto-load-1';
import {initOfficialInbox,refreshOfficialInbox} from './admin-official-inbox.js?v=20261126-1';
import {updateSidebarBadges,sidebarBadgeSections,sidebarReadAcknowledgements,safeBadgeCount} from './admin-sidebar-badges.js?v=20261122-manual-refresh-1';
import {initAdminVisuals,renderAdminVisuals,visualUnavailable} from './admin-visuals.js?v=20261227-expiry-1';
import {refreshContributions} from './admin-contributions.js?v=20261126-visual-1';
import {runRecovery} from './booking-recovery.js?v=20261116-1';
import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
import {initFounder} from './founder-controls.js?v=20261203-manual-log-1';
import {pageWindow} from './admin-table-pages.js?v=20261126-1';
import {todayAccounts} from './admin-account-date.js?v=20261115-1';
const $=id=>document.getElementById(id);
let client,user,profiles=[],bookings=[],supports=[],reports=[],listings=[],presenceChannel;
let policyWarnings=[],founder=null;
let registeredUsersAvailable=false,accountRequest=null,sectionLoader=null,referrals=null,ownerToolsStarted=false,videoStarted=false,authorized=false,activeSection='overview';
const allowedSections=new Set();
const nf=new Intl.NumberFormat('en-IN');
const dateFormatter=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'});
const dateTimeFormatter=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const fmt=d=>d?dateFormatter.format(new Date(d)):'—';
const fmtDateTime=d=>d?dateTimeFormatter.format(new Date(d)):'—';

function node(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n}
function td(label,content){const cell=node('td');cell.dataset.label=label;if(content instanceof Node)cell.append(content);else cell.textContent=content??'—';return cell}
function pill(status){const n=node('span',status||'unknown','status-pill');n.dataset.status=String(status||'').toLowerCase();return n}
function emptyRow(cols,text){const tr=node('tr',undefined,'empty-row'),cell=node('td',text);cell.colSpan=cols;tr.append(cell);return tr}
function metric(id,value){const n=$(id);if(n)n.textContent=nf.format(Number(value||0))}
function setStatus(message){$('status').textContent=message||''}
function value(id){return $(id)?.value??'all'}
function includesAny(values,q){return values.some(v=>String(v??'').toLowerCase().includes(q))}
function setRefreshing(on){const b=$('refresh-dashboard');if(!b)return;b.classList.toggle('is-loading',on);b.disabled=on;b.textContent=on?'↻ Refreshing all…':'↻ Refresh All'}

let badgeRequest=null,badgeSnapshot=null,badgeCounts=null,snapshotReady=false;
const acknowledgingSections=new Set();
async function refreshSidebarBadges(){
 if(!client||!user)return null;
 if(badgeRequest)return badgeRequest;
 badgeRequest=(async()=>{
   const {data,error}=await client.rpc('sathivo_admin_sidebar_badges');
   if(error)throw error;
   if(!data||typeof data!=='object'||!data.snapshot)throw Error('Invalid sidebar badge response');
   badgeSnapshot=data.snapshot;
   snapshotReady=true;
   badgeCounts=data;
   updateSidebarBadges(document,data);
   return data;
 })().catch(e=>{
   console.warn('Admin activity badges unavailable:',e?.message||'Connection problem');
   return null;
 }).finally(()=>{badgeRequest=null;});
 return badgeRequest;
}
// Only acknowledge records whose corresponding dataset has successfully loaded.
async function acknowledgeSection(section){
 const key=sidebarBadgeSections[section];
 if(!key||!sidebarReadAcknowledgements.includes(key)||!authorized||!badgeSnapshot||!snapshotReady||dashboardRequest)return;
 if(acknowledgingSections.has(key)||!safeBadgeCount(badgeCounts?.[key]))return;
 if(!sectionLoader?.ready(sectionDataset[section]))return;
 if(key==='users'&&!registeredUsersAvailable)return;
 if(key==='contributions'&&$('contribution-admin-status').textContent.includes('unavailable'))return;
 acknowledgingSections.add(key);
 try{
  const {error}=await client.rpc('sathivo_admin_mark_sidebar_seen',{p_section:key,p_seen_through:badgeSnapshot});
  if(error)throw error;
  badgeCounts={...badgeCounts,[key]:0};
  updateSidebarBadges(document,badgeCounts);
 }catch(e){console.warn('Could not acknowledge new '+key+' items:',e?.message||'Connection problem')}
 finally{acknowledgingSections.delete(key)}
}
function sectionFromHash(hash){
 const target=document.getElementById(hash);
 const section=target?.closest('#admin-content > .dashboard-section')?.id;
 return allowedSections.has(section)?section:'overview';
}
async function onSidebarSectionSelected(section){
 if(!authorized||!allowedSections.has(section))return;
 const prior=activeSection;activeSection=section;
 // Only one top-level section is visible. Owner-only sections remain inaccessible.
 document.querySelectorAll('#admin-content > .dashboard-section').forEach(panel=>{panel.hidden=panel.id!==section;});
 document.querySelectorAll('.sidebar-link').forEach(link=>{
  const selected=link.dataset.section===section;link.classList.toggle('is-active',selected);
  if(selected)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
 });
 const key=sectionDataset[section];
 if(!key)return;
 // Take the badge snapshot before reading the detailed records.
 if(badgeRequest)await badgeRequest;
 if(dashboardRequest)await dashboardRequest;
 if(!authorized||activeSection!==section)return;
 const ok=key==='health'?await sectionLoader.request(key,{force:prior!==section}):await sectionLoader.request(key,{force:key==='deletions'&&prior!==section});
 if(ok&&authorized&&activeSection===section)await acknowledgeSection(section);
}
function routeHash(){
 const hash=location.hash.slice(1),section=sectionFromHash(hash);
 void onSidebarSectionSelected(section);
 requestAnimationFrame(()=>{
  const target=document.getElementById(hash);
  const anchor=target?.closest('#admin-content > .dashboard-section')?.id===section&&!target.hidden?target:$(section);
  anchor?.scrollIntoView({block:'start',behavior:'instant'});
 });
}

let statsRequest=null;
function loadStats(){
 if(!statsRequest)statsRequest=fetchStats().finally(()=>{statsRequest=null});
 return statsRequest;
}
async function fetchStats(){
  const [statsResult,visualResult]=await Promise.allSettled([client.functions.invoke('admin-dashboard-stats'),client.rpc('admin_visual_summary')]);
  const payload=statsResult.status==='fulfilled'?statsResult.value:null;
  const row=Array.isArray(payload?.data)?payload.data[0]:payload?.data;
  if(!row||payload?.error){
    $('metrics-updated').textContent='Dashboard refresh failed';
    visualUnavailable();
    throw (statsResult.status==='rejected'?statsResult.reason:payload?.error) || Error('Dashboard statistics unavailable');
  }
  metric('metric-accounts',row.total_accounts);
  metric('metric-today-bookings',row.bookings_today);
  metric('metric-total-bookings',row.total_bookings);
  metric('metric-visitors-today',row.visitors_today);
  metric('metric-total-visitors',row.total_visitors);
  metric('metric-male',row.male_users);
  metric('metric-female',row.female_users);
  metric('metric-pending',row.pending_bookings);
  for(const id of ['metric-pending','metric-expired','metric-awaiting-completion']){const n=$(id);if(n)n.textContent='—';}
  metric('metric-accepted',row.accepted_bookings);
  metric('metric-completed',row.completed_bookings);
  metric('metric-cancelled',row.cancelled_bookings);
  metric('metric-published-companions',row.published_companions);
  metric('metric-open-reports',row.open_reports);metric('metric-open-support',row.open_support);metric('visual-open-support',row.open_support);metric('visual-open-reports',row.open_reports);
  $('gender-note').textContent=nf.format(Number(row.gender_other_or_unset||0))+' account'+(Number(row.gender_other_or_unset||0)===1?'':'s')+' have Other / Prefer not to say / no gender selected. Open support: '+nf.format(Number(row.open_support||0))+'. Declined bookings: '+nf.format(Number(row.declined_bookings||0))+'.';
  $('metrics-updated').textContent='Updated '+new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',second:'2-digit',timeZone:'Asia/Kolkata'}).format(new Date())+' IST · Manual refresh';
  try{
   if(visualResult.status==='rejected'||visualResult.value.error||!Array.isArray(visualResult.value.data?.days)||visualResult.value.data.days.length!==30)throw Error('Analytics unavailable');
   const summary=visualResult.value.data;
    const bookingStates=summary.booking_states;
    if(bookingStates){metric('metric-pending',bookingStates.pending_bookings);metric('metric-expired',bookingStates.expired_bookings);metric('metric-awaiting-completion',bookingStates.awaiting_completion);}
    renderAdminVisuals(summary,bookingStates?{...row,...bookingStates}:row);
    renderOverviewActivity(summary);
  }catch(e){visualUnavailable(row);$('metric-accounts-today').textContent='—';throw Error('Dashboard charts could not be refreshed.');}
}

// The presence connection stays subscribed for accurate counts; the displayed
// snapshot updates on first connection and when the owner presses Refresh only.
function updateOnline(){if(!presenceChannel)return;metric('metric-online',Object.keys(presenceChannel.presenceState()||{}).length)}
function startPresence(){
  let initialSnapshotShown=false;
  $('metric-online').textContent='—';
  presenceChannel=client.channel('site-presence-v1')
    .on('presence',{event:'sync'},()=>{
      if(!initialSnapshotShown){initialSnapshotShown=true;updateOnline();}
    })
    .subscribe(status=>{
      if(status==='SUBSCRIBED'&&!initialSnapshotShown)updateOnline();
      else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))$('metric-online').textContent='—';
    });
}

async function setSupport(id,status){
  const {error}=await client.from('support_requests').update({status}).eq('id',id);
  setStatus(error?error.message:'Support request updated.');
  if(!error){
    const row=supports.find(r=>r.id===id);
    if(row)row.status=status;
    renderSupport();renderFeedback();
    setStatus('Support status saved. Use Refresh for updated dashboard totals.');
  }
}
async function setReport(id,status){
  const {error}=await client.from('user_reports').update({status}).eq('id',id);
  setStatus(error?error.message:'Report updated.');
  if(!error){
    const row=reports.find(r=>r.id===id);
    if(row)row.status=status;
    renderReports();
    setStatus('Report status saved. Use Refresh for updated dashboard totals.');
  }
}
async function setListing(userId,status){
  const current=listings.find(r=>r.user_id===userId);
  if(!current)return;
  let note=null;
  if(status==='suspended'){
    const input=prompt('Reason for hiding the public listing of '+(current.display_name||'this member')+' (5–500 characters). This does not restrict account messaging.');
    if(input===null)return;
    note=input.trim();
    if(note.length<5||note.length>500){setStatus('Enter a moderation reason of 5–500 characters.');return;}
    if(!confirm('Suspend the public listing of '+(current.display_name||'this member')+'? Account access is managed separately.'))return;
  }
  const {data,error}=await client.from('companion_listings').update({moderation_status:status,moderation_note:note}).eq('user_id',userId).eq('moderation_status',current.moderation_status).select('moderation_status,moderation_note').maybeSingle();
  setStatus(error?error.message:!data?'Could not confirm listing change. Refresh and retry.':'Listing updated.');
  if(!error&&data){
    const row=listings.find(r=>r.user_id===userId);
    if(row){row.moderation_status=data.moderation_status;row.moderation_note=data.moderation_note;}
    renderListings();
    setStatus('Listing status saved. Use Refresh for updated dashboard totals.');
  }
}

const visibilityLabels={published:'Published',moderation:'Awaiting moderation',publication_unconfirmed:'Public requested · unconfirmed',private_confirmed:'Private by choice',hidden_unconfirmed:'Hidden · choice unrecorded',missing_listing:'Missing listing · review',legacy_unknown:'Legacy · choice unrecorded',setup_incomplete:'Setup incomplete',not_applicable:'Not applicable'};
function visibilityLabel(p){return visibilityLabels[p.visibility_status]||'Visibility unavailable';}
let memberDetailToken=0;
function showUserDetails(p){
 const dialog=$('founder-user-dialog'),body=$('founder-user-details');
 if(!dialog||!body)return;
 const token=++memberDetailToken;
 const fields=[['Member',p.display_name||'Unnamed member'],['Internal ID',p.user_id],['Safety ID',p.safety_id||'Not assigned'],['Profile type',p.profile_kind||'Signup only'],['Joined',fmtDateTime(p.joined_at)],['Email verification',p.email_verified_at?'Verified':'Not verified'],['Companion listing',visibilityLabel(p)],['Setup stage',p.setup_stage||'Not recorded'],['Loaded bookings','Loading…'],['Completed bookings in snapshot','Loading…'],['Reports received in snapshot','Loading…']];
 body.replaceChildren(...fields.map(([label,val])=>{const row=node('div',undefined,'founder-detail-row');row.append(node('strong',label),node('span',val));return row;}));
 const actions=$('founder-member-actions');actions.replaceChildren();actions.hidden=!founder;
 if(founder&&p.user_id!==user.id)void founder.attachMember(p,actions).catch(()=>{actions.textContent='Could not load member controls.';});
 if(!dialog.open)dialog.showModal();
 void Promise.all([sectionLoader.request('bookings'),sectionLoader.request('reports')]).then(([bookingOk,reportOk])=>{
  if(!authorized||token!==memberDetailToken||!dialog.open)return;
  const memberBookings=bookings.filter(b=>b.customer_id===p.user_id||b.companion_id===p.user_id);
  const counts=[bookingOk?memberBookings.length:'Unavailable',bookingOk?memberBookings.filter(b=>b.status==='completed').length:'Unavailable',reportOk?reports.filter(r=>r.reported_user_id===p.user_id).length:'Unavailable'];
  for(let i=0;i<counts.length;i++)body.children[fields.length-3+i].lastElementChild.textContent=String(counts[i]);
 });
}
function userRow(p){
  const tr=node('tr'),who=node('div',undefined,'user-cell');
  who.append(node('strong',p.display_name||'Unnamed member'),node('small',p.has_profile ? (p.profile_kind||'member') : 'Profile incomplete'));
  who.append(node('small',visibilityLabel(p)));
  const details=node('button','Details','admin-btn');details.type='button';details.onclick=()=>showUserDetails(p);who.append(details);
  const sid=node('code',p.safety_id||'No Safety ID','safety-code');
  const type=node('span',p.has_profile ? (p.profile_kind||'member') : 'Signup only','gender-pill');
  const gender=p.gender==='male'?'Male':p.gender==='female'?'Female':p.gender==='other'?'Other':p.gender==='prefer_not_to_say'?'Prefer not to say':'Not set';
  const email=node('div',undefined,'primary-cell');
  email.append(node('strong',p.email_verified_at?'Verified':'Not verified'),node('small',p.email_verified_at?'Email verified':'Verification pending'));
  tr.append(td('User',who),td('Safety ID',sid),td('Type',type),td('Gender',gender),td('Email',email),td('Joined',fmt(p.joined_at)),td('Internal ID',node('span',p.user_id,'mono-id')));
  return tr;
}
const tablePages=new Map();
function renderTablePage(id,rows,makeRow,columns,emptyMessage){
 const state=tablePages.get(id)||{page:0};
 const result=pageWindow(rows,state.page);
 state.page=result.page;state.draw=()=>renderTablePage(id,rows,makeRow,columns,emptyMessage);tablePages.set(id,state);
 $(id).replaceChildren(...(result.count?result.rows.map(makeRow):[emptyRow(columns,emptyMessage)]));
 const bar=$(id+'-pager');
 if(!bar)return;
 bar.hidden=result.pages<=1;
 const prev=bar.querySelector('[data-page-prev]'),next=bar.querySelector('[data-page-next]');
 prev.disabled=result.page===0;next.disabled=result.page>=result.pages-1;
 bar.querySelector('[data-page-label]').textContent=result.start+'–'+result.end+' of '+result.count+' · Page '+(result.page+1)+'/'+result.pages;
 prev.onclick=()=>{if(state.page>0){state.page--;state.draw();}};
 next.onclick=()=>{if(state.page<result.pages-1){state.page++;state.draw();}};
}
function resetTablePage(id){const state=tablePages.get(id);if(state)state.page=0;}
function renderUsers(){
  const dateFilter=value('user-date-filter');
  const todays=registeredUsersAvailable?todayAccounts(profiles):null;
  if(todays!==null)metric('metric-accounts-today',todays.length);
  if(dateFilter==='today'&&todays===null){
    renderTablePage('users',[],userRow,7,'Today’s registered accounts are temporarily unavailable. Refresh to try again.');
    $('user-count').textContent='Daily signup count unavailable.';
    return;
  }
  const source=dateFilter==='today'?todays:profiles;
  const q=$('user-search').value.trim().toLowerCase(),gender=value('user-gender-filter'),type=value('user-type-filter'),visibility=value('user-visibility-filter');
  const rows=source.filter(p=>{
    const qOk=!q||includesAny([p.display_name,p.safety_id,p.user_id,p.gender,p.profile_kind],q);
    const g=String(p.gender||'unset'),gOk=gender==='all'||g===gender;
    const tOk=type==='all'||p.profile_kind===type;
    return qOk&&gOk&&tOk&&(visibility==='all'||p.visibility_status===visibility);
  });
  renderTablePage('users',rows,userRow,7,'No matching users found.');
  $('user-count').textContent=rows.length+' of '+source.length+' registered account'+(source.length===1?'':'s')+(dateFilter==='today'?' today (IST)':'')+' shown. '+source.filter(p=>!p.has_profile).length+' incomplete profile(s).';
}

function bookingRow(b){
  const tr=node('tr');
  const customer=node('div',undefined,'primary-cell');customer.append(node('strong',b.customer_display_name||'Unnamed customer'),node('small',String(b.customer_id||'').slice(0,8)));
  const companion=node('div',undefined,'primary-cell');companion.append(node('strong',b.companion_display_name||'Unnamed companion'),node('small',String(b.companion_id||'').slice(0,8)));
  const service=node('div',undefined,'primary-cell');service.append(node('strong',b.category||'—'),node('small',(b.duration_minutes||60)+' min'));
  tr.append(
    td('Booking ID',node('span',b.id,'mono-id')),
    td('Customer',customer),
    td('Companion',companion),
    td('Service',service),
    td('Price',(()=>{const x=node('div',undefined,'primary-cell');if(b.listed_hourly_rate===0)x.append(node('strong','Listed Free'));else if(b.listed_hourly_rate)x.append(node('strong','Listed ₹'+Number(b.listed_hourly_rate).toLocaleString('en-IN')+'/hr'));if(b.offered_hourly_rate===0)x.append(node('small','Offer Free'));else if(b.offered_hourly_rate)x.append(node('small','Offer ₹'+Number(b.offered_hourly_rate).toLocaleString('en-IN')+'/hr'));if(b.agreed_hourly_rate===0)x.append(node('small','Agreed Free'));else if(b.agreed_hourly_rate)x.append(node('small','Agreed ₹'+Number(b.agreed_hourly_rate).toLocaleString('en-IN')+'/hr'));if(!x.childNodes.length)x.append(node('span','Legacy booking'));return x})()),
    td('Mode',b.meeting_mode==='in-person'?'In person':'Online'),
    td('Requested For',fmtDateTime(b.requested_for)),
    td('Status',(()=>{const x=node('div',undefined,'primary-cell');x.append(pill(effectiveBookingStatus(b)));if(isAwaitingCompletion(b))x.append(node('small','Awaiting completion'));if(b.status==='completed'){const reopen=node('button','Reopen booking','admin-btn');reopen.type='button';reopen.onclick=()=>void adminReopen(b,reopen);x.append(reopen);}if(founder&&b.customer_id!==user.id&&b.companion_id!==user.id&&['pending','accepted'].includes(effectiveBookingStatus(b))){const cancel=node('button','Cancel booking','admin-btn danger');cancel.type='button';cancel.onclick=()=>void ownerCancelBooking(b,cancel);x.append(cancel);}if(b.status==='cancelled'&&b.cancel_reason)x.append(node('small','Reason: '+String(b.cancel_reason).replaceAll('_',' ')+(b.cancel_note?' · '+b.cancel_note:'')));return x})()),
    td('Created',fmtDateTime(b.created_at))
  );
  return tr;
}
async function ownerCancelBooking(b,button){
 if(!founder||button.disabled||!['pending','accepted'].includes(effectiveBookingStatus(b)))return;
 const reason=window.prompt('Internal safety cancellation reason (5–300 characters). Visible to owners in the audit log, not to members:');
 if(reason===null)return;
 const clean=reason.trim();
 if(clean.length<5||clean.length>300){window.alert('Enter a reason between 5 and 300 characters.');return;}
 if(!window.confirm('Cancel this booking between '+(b.customer_display_name||'the customer')+' and '+(b.companion_display_name||'the companion')+'? Both members will receive a neutral in-app notification. Chat records will not be deleted.'))return;
 button.disabled=true;
 try{
  const {data,error}=await client.rpc('owner_cancel_booking',{p_booking_id:b.id,p_reason:clean});
  if(error)throw error;
  if(data!=='cancelled')throw new Error('Cancellation could not be confirmed.');
  b.status='cancelled';b.cancel_reason='safety_concern';b.cancel_note='Cancelled by Sathivo for a safety review. Contact Support for assistance.';
  renderBookings();
  setStatus('Booking cancelled. Notifications recorded for both members. Refresh All to reload records and audit history.');
  window.alert('Booking cancelled successfully.');
 }catch(e){window.alert(e?.message||'Cancellation failed. Refresh and check the booking status before retrying.');}
 finally{button.disabled=false;}
}
async function adminReopen(b,button){
 const reason=window.prompt('Reason for correcting this completed booking (5–500 characters):');
 if(!reason||reason.trim().length<5||reason.trim().length>500)return;
 if(!window.confirm('Reopen this booking? Both participants will be notified, and your action will be logged.'))return;
 button.disabled=true;
 try{await runRecovery(client,b.id,'admin_reopen',reason.trim());setStatus('Booking reopened. Admin action recorded. Press Refresh to reload booking details.');}
 catch(e){setStatus(e.message||'Could not reopen booking.');}
 finally{button.disabled=false;}
}
function renderBookings(){
  const q=$('booking-search').value.trim().toLowerCase(),status=value('booking-status-filter'),mode=value('booking-mode-filter');
  const rows=bookings.filter(b=>{
    const qOk=!q||includesAny([b.id,b.customer_display_name,b.companion_display_name,b.customer_id,b.companion_id,b.category,b.meeting_mode,effectiveBookingStatus(b)],q);
    return qOk&&(status==='all'||effectiveBookingStatus(b)===status)&&(mode==='all'||b.meeting_mode===mode);
  });
  renderTablePage('bookings',rows,bookingRow,9,'No matching bookings found.');
  $('booking-count').textContent=rows.length+' of '+bookings.length+' loaded booking'+(bookings.length===1?'':'s')+' shown. Latest 500 are loaded.';
}

function supportRow(r){
  const tr=node('tr'),subject=node('div',undefined,'primary-cell');
  subject.append(node('strong',r.subject||'No subject'),node('small',String(r.message||'').slice(0,90)||'No message'));
  const actions=node('div',undefined,'action-group');
  for(const s of ['reviewed','resolved','closed']){const b=node('button',s,'admin-btn');b.type='button';b.onclick=()=>void setSupport(r.id,s);actions.append(b)}
  tr.append(td('Subject',subject),td('Category',r.category||'—'),td('Email',r.email||'—'),td('Date',fmtDateTime(r.created_at)),td('Status',pill(r.status)),td('Action',actions));
  return tr;
}
function renderSupport(){
  const q=$('support-search').value.trim().toLowerCase(),status=value('support-status-filter');
  const rows=supports.filter(r=>r.category!=='feedback'&&(!q||includesAny([r.subject,r.message,r.email,r.category,r.status],q))&&(status==='all'||r.status===status));
  renderTablePage('support-requests',rows,supportRow,6,'No matching support requests.');
  const total=supports.filter(r=>r.category!=='feedback').length;
  $('support-count').textContent=rows.length+' of '+total+' support request'+(total===1?'':'s')+' shown.';
}

function feedbackRow(r){
  const tr=node('tr'),copy=node('div',undefined,'primary-cell');
  copy.append(node('strong',r.subject||'Feedback'),node('small',String(r.message||'').slice(0,120)||'No message'));
  const stars=r.rating?('★'.repeat(Number(r.rating))+'☆'.repeat(5-Number(r.rating))):'—';
  const actions=node('div',undefined,'action-group');
  for(const s of ['reviewed','resolved','closed']){const b=node('button',s,'admin-btn');b.type='button';b.onclick=()=>void setSupport(r.id,s);actions.append(b)}
  const type=String(r.feedback_type||'other').replaceAll('_',' ');
  tr.append(td('Rating',node('span',stars,'feedback-stars')),td('Type',type),td('Feedback',copy),td('Email',r.email||'—'),td('Date',fmtDateTime(r.created_at)),td('Status',pill(r.status)),td('Action',actions));
  return tr;
}
function renderFeedback(){
  const q=$('feedback-search').value.trim().toLowerCase(),status=value('feedback-status-filter'),rating=value('feedback-rating-filter');
  const all=supports.filter(r=>r.category==='feedback');
  const rows=all.filter(r=>{
    const qOk=!q||includesAny([r.subject,r.message,r.email,r.feedback_type,r.status,r.rating],q);
    const ratingOk=rating==='all'||(rating==='none'?!r.rating:String(r.rating)===rating);
    return qOk&&ratingOk&&(status==='all'||r.status===status);
  });
  renderTablePage('feedback-requests',rows,feedbackRow,7,'No matching feedback yet.');
  $('feedback-count').textContent=rows.length+' of '+all.length+' feedback item'+(all.length===1?'':'s')+' shown.';
  metric('metric-feedback',all.filter(r=>['open','reviewed'].includes(r.status)).length);
}

const childSafetyReport=r=>['underage','child-safety'].includes(r.reason);
const urgentChildReport=r=>childSafetyReport(r)&&['open','reviewed'].includes(r.status);
function reportRow(r){
  const tr=node('tr'),details=node('div',undefined,'primary-cell');
  details.append(node('strong',String(r.details||'No extra details.').slice(0,100)),node('small',r.booking_id?'Booking '+String(r.booking_id).slice(0,8):'No booking linked'));
  {
    const disclosure=node('details'),summary=node('summary','Review full report');
    disclosure.append(summary,node('p',String(r.details||'No extra details.')),node('small','Reported member: '+r.reported_user_id),node('small','Reporter: '+r.reporter_id));
    if(r.reported_message_id){
      const preview=node('div'),button=node('button','Review reported message','admin-btn');
      button.type='button';preview.setAttribute('role','status');
      let blobUrl=null,expiryTimer=null,revision=0;
      function clearPhoto(){
        revision++;
        for(const audio of preview.querySelectorAll('audio')){audio.pause();audio.removeAttribute('src');audio.load();}
        if(expiryTimer)clearTimeout(expiryTimer);
        if(blobUrl)URL.revokeObjectURL(blobUrl);
        blobUrl=null;expiryTimer=null;
        preview.replaceChildren();
      }
      function addVoiceReview(generation,retained=false){
        if(!founder||!['open','reviewed'].includes(r.status)||childSafetyReport(r))return;
        const voiceButton=node('button',retained?'Check retained voice message':'Review voice message','admin-btn'),media=node('div');
        voiceButton.type='button';preview.append(node('small','Private safety review only. Access authorization is audited.'),voiceButton,media);
        voiceButton.onclick=async()=>{
          if(voiceButton.disabled||generation!==revision)return;
          if(!window.confirm('Listen to this specific reported voice message for an authorized safety review? Access is audited.'))return;
          voiceButton.disabled=true;media.textContent='Opening private audio…';
          try{
            const {data:grant,error:grantError}=await client.functions.invoke('review-reported-voice',{body:{report_id:r.id}});
            if(grantError||!grant?.signed_url)throw Error('Unavailable');
            if(generation!==revision||!disclosure.open||!media.isConnected)return;
            const response=await fetch(grant.signed_url,{cache:'no-store',credentials:'omit'});
            if(!response.ok)throw Error('Unavailable');
            const blob=await response.blob();
            if(blob.type!=='audio/wav'||blob.size<46||blob.size>1920044)throw Error('Unavailable');
            if(generation!==revision||!disclosure.open||!media.isConnected)return;
            blobUrl=URL.createObjectURL(blob);
            const audio=node('audio');audio.controls=true;audio.preload='metadata';audio.src=blobUrl;audio.setAttribute('aria-label','Reported voice message');
            const close=node('button','Close preview','admin-btn');close.type='button';
            const hide=()=>{
              audio.pause();audio.removeAttribute('src');audio.load();
              if(expiryTimer)clearTimeout(expiryTimer);expiryTimer=null;
              if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=null;
              media.replaceChildren();voiceButton.disabled=false;
            };
            close.onclick=hide;audio.onerror=hide;
            media.replaceChildren(audio,close);expiryTimer=setTimeout(hide,60000);
          }catch{if(generation===revision){media.textContent='Voice message unavailable or restricted. Review the report details.';voiceButton.disabled=false;}}
        };
      }
      disclosure.addEventListener('toggle',()=>{if(!disclosure.open)clearPhoto();});
      button.onclick=async()=>{
        if(button.disabled)return;
        clearPhoto();const generation=revision;
        button.disabled=true;preview.textContent='Loading selected message…';
        try{
          const {data,error}=await client.from('booking_messages').select('id,body,message_type,view_once,created_at,deleted_for_everyone_at').eq('id',r.reported_message_id).eq('booking_id',r.booking_id).eq('sender_id',r.reported_user_id).maybeSingle();
          if(error)throw error;
          if(generation!==revision||!disclosure.open||!preview.isConnected)return;
          preview.replaceChildren();
          if(data?.deleted_for_everyone_at){
            preview.textContent='Reported message is no longer visible in chat.';
            addVoiceReview(generation,true);return;
          }
          if(data?.message_type==='voice'){
            preview.append(node('strong','Reported voice message'),node('small',fmtDateTime(data.created_at)));
            if(childSafetyReport(r)){preview.append(node('p','Child-safety concern: follow the existing escalation procedure.'));return;}
            addVoiceReview(generation);return;
          }
          if(!data||data.deleted_for_everyone_at){preview.textContent='Reported message is no longer available.';return;}
          if(data.message_type==='image'){
            preview.append(node('strong','Reported photo'),node('small',fmtDateTime(data.created_at)));
            if(childSafetyReport(r)){preview.append(node('p','Child-safety concern: do not open, copy or forward suspected illegal imagery. Follow the child-safety escalation procedure.'));return;}
            if(data.view_once){preview.append(node('p','View Once photo: expiry and recipient-only viewing rules remain unchanged. Review the report details.'));return;}
            if(!founder||!['open','reviewed'].includes(r.status)){preview.append(node('p','Photo preview is restricted to the owner during active review.'));return;}
            const photoButton=node('button','Review photo','admin-btn'),media=node('div');
            photoButton.type='button';preview.append(node('small','Private safety review only. Access authorization is audited.'),photoButton,media);
            photoButton.onclick=async()=>{
              if(photoButton.disabled||generation!==revision)return;
              if(!window.confirm('Open this specific reported photo for an authorized safety review? Do not open or copy suspected illegal imagery. Access is audited.'))return;
              photoButton.disabled=true;media.textContent='Opening private preview…';
              try{
                const {data:grant,error:grantError}=await client.functions.invoke('review-reported-photo',{body:{report_id:r.id}});
                if(grantError||!grant?.signed_url)throw Error('Unavailable');
                if(generation!==revision||!disclosure.open||!media.isConnected)return;
                const response=await fetch(grant.signed_url,{cache:'no-store',credentials:'omit'});
                if(!response.ok)throw Error('Unavailable');
                const blob=await response.blob();
                if(!['image/jpeg','image/png','image/webp'].includes(blob.type)||blob.size>5242880)throw Error('Unavailable');
                if(generation!==revision||!disclosure.open||!media.isConnected)return;
                blobUrl=URL.createObjectURL(blob);
                const image=node('img');image.alt='Reported photo for private safety review';image.draggable=false;image.style.maxWidth='100%';image.style.maxHeight='360px';image.src=blobUrl;
                const close=node('button','Close preview','admin-btn');close.type='button';
                const hide=()=>{if(expiryTimer)clearTimeout(expiryTimer);expiryTimer=null;if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=null;media.replaceChildren();photoButton.disabled=false;};
                close.onclick=hide;image.onerror=hide;
                media.replaceChildren(image,close);
                expiryTimer=setTimeout(hide,30000);
              }catch{if(generation===revision){media.textContent='Photo unavailable or restricted. Review the report details.';photoButton.disabled=false;}}
            };
            return;
          }
          if(data.message_type!=='text'){preview.textContent='Reported message is unavailable.';return;}
          const quote=node('p',data.body);quote.style.whiteSpace='pre-wrap';quote.style.overflowWrap='anywhere';
          preview.append(quote,node('small',fmtDateTime(data.created_at)));
        }catch{if(generation===revision)preview.textContent='Could not load the reported message. Please retry.';}
        finally{button.disabled=false;}
      };
      disclosure.append(button,preview);
    }
    details.append(disclosure);
  }
  const warning=policyWarnings.find(w=>w.source_report_id===r.id);
  if(warning)details.append(node('small',warning.acknowledged_at?'⚑ Policy warning: Acknowledged '+fmtDateTime(warning.acknowledged_at):'⚠ Policy warning: Pending acknowledgment'));

  const actions=node('div',undefined,'action-group');
  for(const s of ['reviewed','actioned','dismissed']){const b=node('button',s,'admin-btn');b.type='button';b.onclick=()=>void setReport(r.id,s);actions.append(b)}
  if(founder&&r.status==='actioned'&&r.booking_id){
    const award=node('button','Award 100 safety points','admin-btn');award.type='button';
    award.onclick=async()=>{
      if(award.disabled||!window.confirm('Confirm this report was verified and the booking cancelled for safety. Award the reporting member 100 permanent leaderboard bonus points? One award per booking.'))return;
      award.disabled=true;
      try{
        const {data,error}=await client.rpc('award_safety_bonus',{p_report_id:r.id});
        if(error)throw error;
        if(data!==0&&data!==100)throw new Error('Could not confirm bonus.');
        award.textContent=data===100?'100 points awarded':'Already awarded';
        setStatus(data===100?'100 community safety points awarded.':'Safety bonus already recorded.');
      }catch(e){award.disabled=false;window.alert(e?.message||'Could not award safety points.');}
    };
    actions.append(award);
  }
  if(founder&&!warning&&r.status==='reviewed'&&r.booking_id&&['sexual-content','harassment'].includes(r.reason)){
    const issue=node('button','Issue Policy Warning','admin-btn danger');issue.type='button';
    issue.onclick=async()=>{
      if(issue.disabled)return;
      if(!confirm('Confirm that you reviewed the booking conversation and verified a platonic-boundary or harassment violation. Issue a mandatory policy warning to the reported member? This marks the report Actioned.'))return;
      issue.disabled=true;
      try{
        const {data,error}=await client.rpc('issue_reviewed_policy_warning',{p_report_id:r.id,p_confirmed:true});
        if(error||!data)throw error||Error('Warning not confirmed.');
        policyWarnings.push({source_report_id:r.id,acknowledged_at:null});
        r.status='actioned';renderReports();
        setStatus('Policy warning issued. Refresh to see current acknowledgement and audit history.');
      }catch(e){setStatus(e.message||'Could not issue warning. Refresh and retry.');issue.disabled=false;}
    };
    actions.append(issue);
  }
  tr.append(td('Reason',childSafetyReport(r)?(urgentChildReport(r)?'Priority · ':'')+(r.reason==='underage'?'Suspected underage user':'Child safety concern'):r.reason||'—'),td('Details',details),td('Date',fmtDateTime(r.created_at)),td('Status',pill(r.status)),td('Action',actions));
  return tr;
}
function renderReports(){
  const q=$('report-search').value.trim().toLowerCase(),status=value('report-status-filter');
  const rows=reports.filter(r=>(!q||includesAny([r.reason,r.details,r.status,r.booking_id,r.reporter_id,r.reported_user_id],q))&&(status==='all'||(status==='child-priority'?urgentChildReport(r):r.status===status))).sort((a,b)=>Number(urgentChildReport(b))-Number(urgentChildReport(a))||new Date(b.created_at)-new Date(a.created_at));
  renderTablePage('reports',rows,reportRow,5,'No matching reports.');
  $('report-count').textContent=rows.length+' of '+reports.length+' report'+(reports.length===1?'':'s')+' shown. · '+reports.filter(urgentChildReport).length+' child safety priority';
}

function photoReviewControl(r){
 const host=node('div',undefined,'primary-cell'),kind=photoReviewKind(r);
 const label={builtin:'Built-in avatar',uploaded:'Uploaded photo',unavailable:'Photo unavailable',private:'Not publicly visible'}[kind];
 host.append(node('small',label));
 if(!['builtin','uploaded'].includes(kind))return host;
 const button=node('button','Review photo','admin-btn');button.type='button';
 async function open(){
  if(button.disabled)return;
  button.disabled=true;button.textContent='Loading…';
  try{
   let src=kind==='builtin'?avatarAsset(r.photo_path):null;
   if(kind==='uploaded'){
    const {data,error}=await client.storage.from('listing-photos').createSignedUrl(r.photo_path,60);
    if(error||!data?.signedUrl)throw Error('Photo unavailable');
    src=data.signedUrl;
   }
   if(!host.isConnected)return;
   if(!src)throw Error('Photo unavailable');
   const img=node('img');img.alt='Profile photo for manual review';img.referrerPolicy='no-referrer';img.decoding='async';img.style.width='180px';img.style.maxWidth='100%';img.style.height='180px';img.style.objectFit='contain';
   img.onerror=()=>{img.remove();button.disabled=false;button.textContent='Retry photo';button.onclick=open;};
   img.src=src;host.append(img);button.textContent='Close photo';button.disabled=false;
   button.onclick=()=>{img.remove();button.textContent='Review photo';button.onclick=open;};
  }catch{if(host.isConnected){button.disabled=false;button.textContent='Retry photo';button.onclick=open;}}
 }
 button.onclick=open;host.append(button);return host;
}
function listingRow(r){
  const tr=node('tr'),companion=node('div',undefined,'primary-cell');
  companion.append(node('strong',r.display_name||'Unnamed companion'),node('small',String(r.bio||'No bio').slice(0,90)));
  const {severity,reasons,gap}=listingBioReview(r);
  companion.append(node('small',reasons.join(' · ')||'No safety flag'));
  if(gap)companion.append(node('small',gap+' · optional tip'));
  companion.append(photoReviewControl(r));
  const actions=node('div',undefined,'action-group'),next=r.moderation_status==='active'?'suspended':'active';
  const b=node('button',r.moderation_status==='active'?'Suspend Listing':'Restore Listing','admin-btn'+(r.moderation_status==='active'?' danger':''));
  b.type='button';b.onclick=()=>{if(next==='active'&&!confirm('Restore only after reviewing the corrected bio and resolving the original moderation reason. If a photo concern remains unresolved, do not restore. Continue?'))return;void setListing(r.user_id,next);};if(next==='active'&&['block','correction'].includes(severity)){b.disabled=true;b.title='Refresh after the user corrects their bio.';}actions.append(b);
  tr.append(td('Companion',companion),td('Bio',String(r.bio||'—')),td('Published',r.published?'Yes':'No'),td('Status',pill(r.moderation_status)),td('Action',actions));
  return tr;
}
function listingMatchesModerationFilter(r,status){
 const {severity,reasons,gap,contact,review}=listingBioReview(r);
 const activePublic=r.published===true&&r.moderation_status==='active';
 switch(status){
  case 'all':return true;
  case 'public-no-bio-flag':return activePublic&&!reasons.length;
  case 'public-bio-gap':return activePublic&&Boolean(gap);
  case 'public-bio-contact':return activePublic&&contact;
  case 'public-bio-review':return activePublic&&review;
  case 'public-bio-correction':return activePublic&&['block','correction'].includes(severity);
  case 'restore-review':return r.moderation_status==='suspended'&&r.published===true&&!reasons.length;
  case 'photo-uploaded':return photoReviewKind(r)==='uploaded';
  case 'photo-unavailable':return photoReviewKind(r)==='unavailable';
  case 'bio-review':return review;
  case 'bio-correction':return ['block','correction'].includes(severity);
  default:return r.moderation_status===status;
 }
}
function renderModerationOverview(){
 const select=$('listing-status-filter'),section=$('listings-section');
 if(!select||!section)return;
 const groups=[['public-no-bio-flag','Public · no bio flag'],['public-bio-review','Public · context review'],['public-bio-correction','Public · correction required'],['public-bio-contact','Public · contact check'],['public-bio-gap','Public · incomplete bio'],['photo-uploaded','Public · uploaded photos'],['photo-unavailable','Public · photo unavailable'],['suspended','Suspended listings'],['restore-review','Restore candidates']];
 for(const [key,label] of groups){
  if(!Array.from(select.options).some(o=>o.value===key)){const o=node('option',label);o.value=key;select.append(o);}
 }
 let host=$('moderation-overview');
 if(!host){
  host=node('div',undefined,'primary-cell');host.id='moderation-overview';
  host.style.padding='12px';host.style.marginBottom='12px';
  section.querySelector('.panel-head').after(host);
 }
 const buttons=node('div',undefined,'action-group');buttons.style.flexWrap='wrap';buttons.style.gap='8px';
 for(const [key,label] of groups){
  const count=listings.filter(r=>listingMatchesModerationFilter(r,key)).length;
  const b=node('button',label+' · '+nf.format(count),'admin-btn');b.type='button';
  b.setAttribute('aria-pressed',String(select.value===key));
  b.onclick=()=>{select.value=key;$('listing-search').value='';renderListings();};buttons.append(b);
 }
 host.replaceChildren(node('strong','Trust & Safety Center'),node('small','Manual refresh snapshot. Flags are review signals, not proof of violations. Check the full bio for context. Incomplete bios get optional tips only. Filters may overlap. Uploaded photos are not automatically approved; restore candidates still need manual review.'),buttons);
}
function renderListings(){
  renderModerationOverview();
  const q=$('listing-search').value.trim().toLowerCase(),status=value('listing-status-filter');
  const rows=listings.filter(r=>(!q||includesAny([r.display_name,r.bio,r.user_id,r.moderation_status],q))&&listingMatchesModerationFilter(r,status));
  renderTablePage('listings',rows,listingRow,5,'No matching companion listings.');
  $('listing-count').textContent=rows.length+' of '+listings.length+' listing'+(listings.length===1?'':'s')+' shown.';
}

function renderOverviewActivity(summary){
 const lastDay=summary.days.at(-1);
 if(lastDay&&Number.isSafeInteger(Number(lastDay.signups)))metric('metric-accounts-today',lastDay.signups);
 else $('metric-accounts-today').textContent='—';
 if(!Array.isArray(summary.recent_activity)||!summary.issue_counts||!Array.isArray(summary.issue_preview)){
  $('recent-activity').replaceChildren(node('div','Activity summary unavailable. Refresh All to retry.','activity-empty'));
  for(const id of ['metric-feedback','visual-open-issues','founder-open-issues','founder-total-issues'])$(id).textContent='—';
  return;
 }
 const top=summary.recent_activity;
 $('recent-activity').replaceChildren(...(top.length?top.map(item=>{
  const row=node('article',undefined,'activity-item'),icon=node('div',item.kind,'activity-icon'),copy=node('div',undefined,'activity-copy');
  copy.append(node('strong',item.title),node('span',item.detail));
  row.append(icon,copy,node('time',fmtDateTime(item.at),'activity-time'));return row;
 }):[node('div','No recent activity yet.','activity-empty')]));
 const counts=summary.issue_counts;
 metric('metric-feedback',counts.open_feedback);metric('visual-open-issues',counts.open_issues);metric('founder-open-issues',counts.open_issues);metric('founder-total-issues',counts.total_issues);
 const list=$('founder-issue-list');if(list)list.replaceChildren(...(summary.issue_preview.length?summary.issue_preview.map(r=>{
  const row=node('div',undefined,'founder-detail-row');row.append(node('strong',r.subject||'Technical report'),node('span',r.status+' · '+fmtDateTime(r.created_at)));return row;
 }):[node('p','No open technical reports in the loaded snapshot.')]));
}

// Initial load and explicit refresh share the authorized full signup API.
function fetchRegisteredUsers(){
  if(!accountRequest)accountRequest=Promise.resolve().then(()=>client.functions.invoke('admin-users-list')).catch(error=>({data:null,error})).finally(()=>{accountRequest=null});
  return accountRequest;
}
async function fetchAllListings(){
  const rows=[];const size=250;
  for(let offset=0;offset<25000;offset+=size){
    const result=await client.from('companion_listings').select('user_id,display_name,bio,published,moderation_status,moderation_note,photo_path').order('user_id').range(offset,offset+size-1);
    if(result.error)return result;
    rows.push(...(result.data||[]));
    if((result.data||[]).length<size)return {data:rows.sort((a,b)=>String(a.display_name||'').localeCompare(String(b.display_name||''))),error:null};
  }
  return {data:null,error:new Error('Listing snapshot exceeds moderation scan limit. Contact support.')};
}
async function fetchReportSnapshot(){
  const fields='id,reporter_id,reported_user_id,booking_id,reported_message_id,reason,details,status,created_at';
  const [recent,priority]=await Promise.all([
    client.from('user_reports').select(fields).order('created_at',{ascending:false}).limit(250),
    client.from('user_reports').select(fields).in('reason',['underage','child-safety']).in('status',['open','reviewed']).order('created_at',{ascending:true}).limit(250)
  ]);
  if(recent.error||priority.error)return {error:recent.error||priority.error};
  return {data:[...new Map([...priority.data,...recent.data].map(r=>[r.id,r])).values()],error:null};
}
async function loadUsers(){
 const pp=await fetchRegisteredUsers();
 let users=!pp.error&&Array.isArray(pp.data?.users)?pp.data.users:null;
 registeredUsersAvailable=users!==null;
 if(!users){
  const fallback=await client.from('member_profiles').select('user_id,display_name,profile_kind,gender,safety_id,joined_at,email_verified_at').order('joined_at',{ascending:false}).limit(1000);
  if(fallback.error)throw fallback.error;
  users=(fallback.data||[]).map(p=>({...p,has_profile:true}));
 }
 profiles=users;renderUsers();return registeredUsersAvailable;
}
async function loadBookings(){
 const result=await client.from('booking_requests').select('id,customer_id,companion_id,category,meeting_mode,requested_for,duration_minutes,status,created_at,customer_display_name,companion_display_name,listed_hourly_rate,offered_hourly_rate,agreed_hourly_rate,cancel_reason,cancel_note,cancelled_by,cancelled_at').order('created_at',{ascending:false}).limit(500);
 if(result.error)throw result.error;
 bookings=result.data||[];renderBookings();
 if(founder&&!videoStarted){videoStarted=true;void initVideoHistory(client);}
 return true;
}
async function loadSupports(){
 const result=await client.from('support_requests').select('id,email,category,subject,message,status,rating,feedback_type,created_at').order('created_at',{ascending:false}).limit(500);
 if(result.error)throw result.error;
 supports=result.data||[];renderSupport();renderFeedback();return true;
}
async function loadReports(){
 const [rr,warnings]=await Promise.all([fetchReportSnapshot(),client.from('account_policy_warnings').select('source_report_id,acknowledged_at,issued_at').order('issued_at',{ascending:false}).limit(250)]);
 if(rr.error||warnings.error)throw rr.error||warnings.error;
 reports=rr.data||[];policyWarnings=warnings.data||[];renderReports();return true;
}
async function loadListings(){
 const result=await fetchAllListings();if(result.error)throw result.error;
 listings=result.data||[];renderListings();return true;
}
async function loadContributions(){
 await refreshContributions(client);
 return !$('contribution-admin-status').textContent.includes('unavailable');
}
async function loadFounder(){
 if(!founder)return false;
 if(!ownerToolsStarted){ownerToolsStarted=true;initAppControl(client);initAdControls(client);}
 return founder.refresh();
}
function setDatasetState(key,state){
 const notes={users:['user-count'],bookings:['booking-count'],supports:['support-count','feedback-count'],reports:['report-count'],listings:['listing-count']};
 for(const section of Object.keys(sectionDataset).filter(s=>sectionDataset[s]===key))$(section)?.setAttribute('aria-busy',String(state==='loading'));
 for(const id of notes[key]||[]){
  if(state==='loading')$(id).textContent='Loading records…';
  if(state==='error')$(id).textContent=key==='users'&&!registeredUsersAvailable?'Complete signup list unavailable. Saved profiles may be shown. Reopen or Refresh All to retry.':'Could not load records. Previous snapshot may be outdated. Reopen or Refresh All to retry.';
 }
}
function setupSectionLoader(){
 sectionLoader=createAdminSectionLoader({
  users:loadUsers,bookings:loadBookings,supports:loadSupports,reports:loadReports,listings:loadListings,
  contributions:loadContributions,deletions:()=>refreshDeletions(client),inbox:()=>refreshOfficialInbox(client),
  founder:loadFounder,referrals:()=>referrals?.refresh(),health:()=>loadSystemHealth(client)
 },setDatasetState);
}

function closeSidebar(){$('admin-sidebar').classList.remove('is-open');$('sidebar-backdrop').hidden=true;$('sidebar-toggle').setAttribute('aria-expanded','false')}
function initUi(){
  initAdminVisuals();
  // Bind sign-out before authorization checks so a user without admin access
  // can always leave the current session and sign in with the owner account.
  $('admin-logout').addEventListener('click',async()=>{
    const button=$('admin-logout');
    if(button.disabled)return;
    button.disabled=true;
    button.textContent='Signing out…';
    setStatus('Signing out…');
    try{
      const authClient=client||await getSathivoClient();
      const {error}=await authClient.auth.signOut();
      if(error)throw error;
      location.replace('account.html#login');
    }catch(e){
      setStatus('Could not sign out: '+(e?.message||'Please try again.'));
      button.textContent='Log out';
      button.disabled=false;
    }
  });
  $('sidebar-toggle').addEventListener('click',()=>{const open=!$('admin-sidebar').classList.contains('is-open');$('admin-sidebar').classList.toggle('is-open',open);$('sidebar-backdrop').hidden=!open;$('sidebar-toggle').setAttribute('aria-expanded',String(open))});
  $('sidebar-backdrop').addEventListener('click',closeSidebar);
  $('founder-user-close').addEventListener('click',()=>$('founder-user-dialog').close());
  document.querySelectorAll('.sidebar-link').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();closeSidebar();if(!authorized)return;const section=a.dataset.section;if(location.hash==='#'+section)routeHash();else location.hash=section;}));
  $('today-accounts-card').addEventListener('click',()=>{
    $('user-search').value='';
    $('user-gender-filter').value='all';
    $('user-type-filter').value='all';
    $('user-date-filter').value='today';
    resetTablePage('users');if(tablePages.has('users'))renderUsers();
    const usersLink=document.querySelector('.sidebar-link[data-section="users-section"]');
    if(usersLink)usersLink.click();
    else location.hash='users-section';

  });
  const renderBindings=[
    ['user-date-filter','change',renderUsers],['user-search','input',renderUsers],['user-gender-filter','change',renderUsers],['user-type-filter','change',renderUsers],['user-visibility-filter','change',renderUsers],
    ['booking-search','input',renderBookings],['booking-status-filter','change',renderBookings],['booking-mode-filter','change',renderBookings],
    ['support-search','input',renderSupport],['support-status-filter','change',renderSupport],
    ['feedback-search','input',renderFeedback],['feedback-rating-filter','change',renderFeedback],['feedback-status-filter','change',renderFeedback],
    ['report-search','input',renderReports],['report-status-filter','change',renderReports],
    ['listing-search','input',renderListings],['listing-status-filter','change',renderListings]
  ];
  const tableForRender=new Map([[renderUsers,'users'],[renderBookings,'bookings'],[renderSupport,'support-requests'],[renderFeedback,'feedback-requests'],[renderReports,'reports'],[renderListings,'listings']]);
  // Coalesce fast input events into at most one render per animation frame.
  const pending=new Map();
  for(const [id,event,fn] of renderBindings)$(id).addEventListener(event,()=>{
    resetTablePage(tableForRender.get(fn));
    if(event==='input'){
      if(pending.has(fn))return;
      pending.set(fn,requestAnimationFrame(()=>{pending.delete(fn);fn();}));
    }else{
      if(pending.has(fn)){cancelAnimationFrame(pending.get(fn));pending.delete(fn);}
      fn();
    }
  });
}

async function refreshPrivateMediaStats(){
  if(!founder)return;
  const panel=$('private-media-monitor');if(!panel)return;
  panel.hidden=false;
  const status=$('private-media-status');
  try{
    const {data,error}=await client.rpc('sathivo_owner_view_once_stats');
    if(error||!data)throw Error('Monitoring unavailable');
    for(const [id,key] of [['private-media-sent','total_sent'],['private-media-deleted','auto_deleted'],['private-media-waiting','waiting_to_open'],['private-media-failed','failed'],['private-media-stored','stored_objects'],['private-media-held','held']])$(id).textContent=Number(data[key]||0).toLocaleString('en-IN');
    status.textContent=data.enabled?'Automatic cleanup enabled':'Automatic cleanup disabled · verification pending';
  }catch{status.textContent='Monitoring unavailable';}
}
let dashboardRequest=null;
async function refreshOverview(){
 const badge=refreshSidebarBadges();
 const results=await Promise.allSettled([loadStats(),sectionLoader.request('contributions',{force:true}),badge,refreshPrivateMediaStats()]);
 snapshotReady=!!(await badge);
 updateOnline();
 if(results.some(r=>r.status==='rejected'||r.value===false||r.value===null)){
  setStatus('Some dashboard metrics could not be refreshed. Try Refresh All.');return false;
 }
 setStatus('Dashboard updated. Open a section to load its records.');return true;
}
async function refreshAll(){
 if(!authorized)return false;
 if(dashboardRequest)return dashboardRequest;
 setRefreshing(true);snapshotReady=false;
 dashboardRequest=(async()=>{
  try{
   // The deliberate global refresh still loads every available section; normal navigation does not.
   const badges=await refreshSidebarBadges();
   snapshotReady=!!badges;
   const keys=[...new Set([...allowedSections].map(section=>sectionDataset[section]).filter(Boolean))];
   const results=await Promise.allSettled([loadStats(),...keys.map(key=>sectionLoader.request(key,{force:true})),refreshPrivateMediaStats(),founder?.refreshAudit()]);
   updateOnline();
   if(!badges||results.some(r=>r.status==='rejected'||r.value===false)){
    setStatus('Some admin sections could not be refreshed. Try Refresh All again.');return false;
   }
   setStatus('All admin sections updated. Use Refresh All to load new activity.');return true;
  }catch(e){setStatus('Could not refresh all admin data: '+(e?.message||'Connection problem'));return false;}
  finally{setRefreshing(false);dashboardRequest=null;}
 })();
 return dashboardRequest;
}

function initFeaturePush(){
 const panel=$('feature-push-panel'),form=$('feature-push-form'),input=$('feature-push-body'),button=$('feature-push-send'),status=$('feature-push-status');
 if(!panel||!form||!input||!button||!status)return;
 panel.hidden=false;
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(button.disabled)return;
  const message=input.value.trim();
  if(message.length<10||message.length>180){status.textContent='Please enter 10–180 characters.';return}
  if(!window.confirm('Send this feature announcement to all eligible browser subscribers?\n\nSomething new on Sathivo! ✨\n'+message+'\n\nNo email will be sent.'))return;
  button.disabled=true;button.textContent='Queuing announcement…';status.textContent='';
  try{
   const {data,error}=await client.rpc('queue_sathivo_feature_push',{p_body:message});
   if(error)throw error;
   status.textContent='Announcement queued for '+Number(data||0)+' subscribed users. Browser delivery is not guaranteed.';
   input.value='';
  }catch(e){status.textContent=e?.message||'Could not queue announcement. Please retry.'}
  finally{button.disabled=false;button.textContent='Send Feature Announcement'}
 });
}

async function init(){
  initUi();
  try{
    
    client=await getSathivoClient();
    const u=await client.auth.getUser();user=u.data?.user;
    if(u.error||!user?.email_confirmed_at){location.replace('account.html#login');return}
    // Revoke the visible dashboard on logout or account switch in another tab.
    // Never run asynchronous Supabase calls inside an Auth event callback.
    const adminUserId=user.id;
    client.auth.onAuthStateChange((event,session)=>{
      if(event==='SIGNED_OUT'||(session?.user?.id&&session.user.id!==adminUserId)){
        $('admin-content').hidden=true;
        snapshotReady=false;authorized=false;
        location.replace('account.html#login');
      }
    });
    const a=await client.from('platform_admins').select('role').eq('user_id',user.id).maybeSingle();
    if(a.error)throw Error('Could not verify admin access. Try Refresh or log out and sign in again.');
    if(!a.data)throw Error('This account is not authorized for Sathivo admin. Log out and sign in with the owner account.');
    $('admin-email').textContent=user.email||a.data.role||'Authorized admin';
    $('refresh-dashboard').addEventListener('click',()=>void refreshAll());
    initFeaturePush();
    if(a.data.role==='owner'){$('health-nav').hidden=false;founder=initFounder(client);$('visual-founder-link').hidden=false;initDeletions();initOfficialInbox(client);referrals=initAdminReferrals(client);}
    document.querySelectorAll('.sidebar-link').forEach(link=>{if(!link.hidden)allowedSections.add(link.dataset.section);});
    setupSectionLoader();authorized=true;
    $('admin-content').hidden=false;
    setStatus('Loading admin data…');
    const overview=refreshOverview();
    startPresence();
    window.addEventListener('hashchange',routeHash);
    routeHash();
    await overview;

  }catch(e){setStatus(e.message||'Could not load admin.')}
}
window.addEventListener('pagehide',event=>{

  if(!event.persisted&&presenceChannel&&client)void client.removeChannel(presenceChannel);
});
window.addEventListener('pageshow',event=>{
  if(!event.persisted||!presenceChannel)return;
  updateOnline();

});
void init();

