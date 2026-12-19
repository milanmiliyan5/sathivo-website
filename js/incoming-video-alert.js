// Ephemeral receiver-only alert. The existing chat dialog handles answering.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function incomingCallAlert(info,path,search){
 if(!info||!uuid.test(info.call_id)||!uuid.test(info.booking_id))return null;
 const remaining=Date.parse(info.expires_at)-Date.parse(info.server_time);
 if(!Number.isFinite(remaining)||remaining<=0)return null;
 if(path.split('/').pop()==='chat.html'&&new URLSearchParams(search).get('booking')===info.booking_id)return null;
 return {id:info.call_id,href:'chat.html?booking='+encodeURIComponent(info.booking_id),name:String(info.caller_name||'Sathivo member').slice(0,80),remaining:Math.min(35000,remaining)};
}
export function createIncomingVideoAlert(){
 let node=null,shownId=null,dismissedId=null,timer=null;
 const clear=()=>{clearTimeout(timer);timer=null;if(node)node.remove();node=null;shownId=null;};
 const make=(tag,cls,content)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(content!==undefined)el.textContent=content;return el;};
 function show(info){
  const call=incomingCallAlert(info,location.pathname,location.search);
  if(!call||document.hidden||call.id===dismissedId){clear();return;}
  if(shownId===call.id){clearTimeout(timer);timer=setTimeout(clear,call.remaining);return;}
  clear();
  if(!document.querySelector('link[data-video-alert-style]')){
   const css=make('link');css.rel='stylesheet';css.href='incoming-video-alert.css?v=20261219-video-notify-1';css.dataset.videoAlertStyle='true';document.head.append(css);
  }
  node=make('aside','incoming-video-alert');node.setAttribute('role','status');node.setAttribute('aria-live','polite');
  const mark=make('span','incoming-video-alert-icon');mark.setAttribute('aria-hidden','true');
  mark.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="15" height="14" rx="3"/><path d="m17 10 5-3v10l-5-3"/></svg>';
  const copy=make('div','incoming-video-alert-copy');
  copy.append(make('strong','','Incoming video call'),make('span','',call.name));
  const open=make('a','incoming-video-alert-open','Open');open.href=call.href;
  const close=make('button','incoming-video-alert-close','×');close.type='button';close.setAttribute('aria-label','Dismiss video call notification');
  close.onclick=()=>{dismissedId=call.id;clear();};
  node.append(mark,copy,open,close);document.body.append(node);
  shownId=call.id;timer=setTimeout(clear,call.remaining);
 }
 return {show,clear};
}
