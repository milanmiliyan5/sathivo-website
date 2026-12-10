import {getSathivoClient} from './supabase-client.js?v=20261025-polish-1';
const $=id=>document.getElementById(id);
let client,user,busy=false,codeSent=false,nextCodeAt=0;
function updateMethod(){const code=$('delete-method').value==='code';$('delete-password-panel').hidden=code;$('delete-password').disabled=code;$('delete-code-panel').hidden=!code;$('delete-code').disabled=!code;$('delete-code').required=code;}
async function sendCode(){if(busy||Date.now()<nextCodeAt)return;busy=true;$('delete-send-code').disabled=true;$('delete-method').disabled=true;try{const identity=await client.auth.getUser();if(identity.error||identity.data.user?.id!==user.id)throw Error('Account changed. Reload this page.');const {error}=await client.auth.resetPasswordForEmail(user.email);if(error)throw error;codeSent=true;nextCodeAt=Date.now()+60000;status('Check your email for the recovery verification code. Enter it below to continue.');}catch{status('Could not send a code. Please try again later or contact Support.','error');}finally{busy=false;$('delete-method').disabled=false;$('delete-send-code').disabled=false;}}
function status(message,tone='info'){const n=$('delete-status');n.textContent=message;n.dataset.tone=tone}
async function init(){
  
  client=await getSathivoClient();
  const res=await client.auth.getUser();user=res.data.user||null;
  if(!user?.email){$('delete-signed-out').hidden=false;status('Sign in to delete your Sathivo account.');return}
  $('delete-email').textContent=user.email;$('delete-form').hidden=false;const providers=user.app_metadata?.providers??[];if(user.app_metadata?.provider==='google'||providers.includes('google'))$('delete-method').value='code';updateMethod();$('delete-method').addEventListener('change',updateMethod);$('delete-send-code').addEventListener('click',sendCode);status('Verify your identity and confirm deletion below.');
  $('delete-form').addEventListener('submit',submit);
}
async function submit(event){
  event.preventDefault();if(busy)return;const form=event.currentTarget;if(!form.reportValidity())return;
  const useCode=$('delete-method').value==='code';const code=$('delete-code').value.trim();if(useCode&&(!codeSent||!/^\d{6}$/.test(code))){status('Request a code and enter the six-digit verification code.','error');return;}
  const typedEmail=$('confirm-email').value.trim().toLowerCase(),password=$('delete-password').value,word=$('delete-word').value.trim();
  if(typedEmail!==user.email.toLowerCase()){status('The email does not match the signed-in account.','error');return}
  if(word!=='DELETE'){status('Type DELETE exactly to confirm.','error');return}
  const button=form.querySelector('button[type=submit]');busy=true;button.disabled=true;$('delete-method').disabled=true;$('delete-send-code').disabled=true;status('Verifying your identity…');
  try{
    const before=await client.auth.getUser();if(before.error||before.data.user?.id!==user.id)throw Error('Account changed. Reload this page.');
    const login=useCode?await client.auth.verifyOtp({email:user.email,token:code,type:'recovery'}):await client.auth.signInWithPassword({email:user.email,password});
    if(login.error||!login.data.session?.access_token)throw Error('Identity confirmation failed.');
    if(login.data.user?.id!==user.id)throw Error('Account changed. Reload and confirm the correct account.');
    const identity=await client.auth.getUser();
    if(identity.error||identity.data.user?.id!==user.id)throw Error('Account changed. Reload and confirm the correct account.');
    status('Deleting your account and associated data…');
    const {data,error}=await client.functions.invoke('delete-my-account',{headers:{Authorization:'Bearer '+login.data.session.access_token},body:{confirmation:'DELETE',reason:$('delete-reason').value,feedback:$('delete-feedback').value.trim().slice(0,500)}});
    if(error)throw error;
    if(data?.ok!==true)throw Error('Deletion was not confirmed. Contact Support before retrying.');
    try{await client.auth.signOut({scope:'local'})}catch{}
    try{localStorage.removeItem('sathivo.auth.v1')}catch{}
    form.hidden=true;status('Your Sathivo account has been permanently deleted.','success');
  }catch(error){status(error?.message||'Could not delete the account. Please try again or contact support.','error');button.disabled=false}finally{busy=false;$('delete-method').disabled=false;$('delete-send-code').disabled=false;$('delete-code').value='';$('delete-password').value='';}
}
void init();