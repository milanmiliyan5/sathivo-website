// Capture only a well-formed opaque referral code, never personal data.
(function(){
 const key='sathivo.referral.v1';
 try{
  const code=new URL(location.href).searchParams.get('ref')?.trim().toUpperCase();
  if(code&&/^[A-F0-9]{32}$/.test(code))localStorage.setItem(key,JSON.stringify({code,expires:Date.now()+7*86400000}));
 }catch{}
})();
