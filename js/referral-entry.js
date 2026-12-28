import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
const section=document.getElementById('referral-rewards');
if(section){try{const client=await getSathivoClient();const {data}=await client.auth.getSession();if(data.session){const result=await client.rpc('sathivo_referral_status');if(!result.error&&result.data?.visible===true)section.hidden=false;}}catch{}}
