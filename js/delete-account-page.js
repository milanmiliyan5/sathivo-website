import {isAuthTemporarilyUnavailable} from './read-deadline.js?v=20261226-1';
import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
const $=id=>document.getElementById(id);
let client,user,busy=false,codeSent=false,nextCodeAt=0,sendingCode=false,codeTimer=null,codeNotice,codeCountdown;
function initCodeFeedback(){
  const button=$('delete-send-code');
  codeNotice=document.createElement('p');
  codeNotice.id='delete-code-notice';codeNotice.className='delete-code-notice';codeNotice.hidden=true;
  codeNotice.setAttribute('role','status');codeNotice.setAttribute('aria-live','polite');codeNotice.setAttribute('aria-atomic','true');
  codeCountdown=document.createElement('p');
  codeCountdown.id='delete-code-countdown';codeCountdown.className='delete-code-countdown';codeCountdown.hidden=true;
  button.after(codeNotice,codeCountdown);
}
function codeMessage(message,tone='info'){
  codeNotice.dataset.tone=tone;codeNotice.hidden=!message;codeNotice.textContent=message;
}
function refreshCodeButton(){
  const button=$('delete-send-code'),seconds=Math.max(0,Math.ceil((nextCodeAt-Date.now())/1000));
  button.disabled=busy||seconds>0;
  button.dataset.state=sendingCode?'sending':seconds>0?'sent':'idle';
  button.textContent=sendingCode?'Sending code…':seconds>0?'Code sent':codeSent?'Resend code':'Send verification code';
  button.setAttribute('aria-busy',String(sendingCode));
  codeCountdown.hidden=seconds===0||sendingCode;
  codeCountdown.textContent=seconds>0?'Resend code in '+seconds+'s':'';
  if(seconds===0&&codeTimer!==null){clearInterval(codeTimer);codeTimer=null;}
}
function updateMethod(){const code=$('delete-method').value==='code';$('delete-password-panel').hidden=code;$('delete-password').disabled=code;$('delete-code-panel').hidden=!code;$('delete-code').disabled=!code;$('delete-code').required=code;refreshCodeButton();}
async function sendCode(){
  if(busy||Date.now()<nextCodeAt||$('delete-method').value!=='code')return;
  busy=true;sendingCode=true;$('delete-method').disabled=true;
  codeMessage('');refreshCodeButton();
  try{
    const identity=await client.auth.getUser();
    if(identity.error||identity.data.user?.id!==user.id)throw Error('Account changed. Reload this page.');
    const {error}=await client.auth.resetPasswordForEmail(user.email);
    if(error)throw error;
    codeSent=true;nextCodeAt=Date.now()+60000;
    codeMessage('Verification code sent. Please check your email inbox.','success');
    $('delete-code').value='';
    $('delete-code').focus({preventScroll:true});
    if(codeTimer!==null)clearInterval(codeTimer);
    codeTimer=setInterval(refreshCodeButton,250);
  }catch{
    codeMessage('Could not send a code. Please try again.','error');
  }finally{
    busy=false;sendingCode=false;$('delete-method').disabled=false;refreshCodeButton();
  }
}
function status(message,tone='info'){const n=$('delete-status');n.textContent=message;n.dataset.tone=tone}
async function init(){
  
  client=await getSathivoClient();
  const res=await client.auth.getUser();
  if(isAuthTemporarilyUnavailable(res))throw Error('Could not verify your account. Refresh to try again.');
  user=res.data?.user||null;
  if(!user?.email){$('delete-signed-out').hidden=false;status('Sign in to delete your Sathivo account.');return}
  $('delete-email').textContent=user.email;$('delete-form').hidden=false;const providers=user.app_metadata?.providers??[];if(user.app_metadata?.provider==='google'||providers.includes('google'))$('delete-method').value='code';initCodeFeedback();updateMethod();$('delete-method').addEventListener('change',updateMethod);$('delete-send-code').addEventListener('click',sendCode);status('Verify your identity and confirm deletion below.');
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
    if(codeTimer!==null){clearInterval(codeTimer);codeTimer=null;}
    form.hidden=true;status('Your Sathivo account has been permanently deleted.','success');
  }catch(error){status(error?.message||'Could not delete the account. Please try again or contact support.','error');button.disabled=false}finally{busy=false;$('delete-method').disabled=false;refreshCodeButton();$('delete-code').value='';$('delete-password').value='';}
}
void init().catch(()=>status('Could not verify your account. Refresh to try again.','error'));