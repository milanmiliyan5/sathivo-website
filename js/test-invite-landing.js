import {getSathivoPublicClient} from './supabase-client.js?v=20261228-session-1';
const button=document.getElementById('test-join'),message=document.getElementById('test-message');
const code=new URL(location.href).searchParams.get('test_ref');
if(!/^[A-F0-9]{32}$/.test(code||'')){button.disabled=true;message.textContent='Invalid invitation.';}
button.onclick=async()=>{button.disabled=true;try{const client=await getSathivoPublicClient();const {data,error}=await client.rpc('sathivo_test_invite_begin',{p_code:code});if(error||!data)throw Error('Invitation unavailable or full.');localStorage.setItem('sathivo.private-invite.v1',JSON.stringify({token:data,expires:Date.now()+14*86400000}));location.assign('account.html#login');}catch(e){message.textContent=e.message||'Please retry.';button.disabled=false;}};
