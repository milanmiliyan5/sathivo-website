/* Preserve homepage fragment URLs through the compact disclosure. */
(()=>{
 const disclosure=document.getElementById('home-more');
 if(!disclosure)return;
 function targetFor(hash){
  if(!hash||hash==='#')return null;
  try{return document.getElementById(decodeURIComponent(hash.slice(1)));}catch{return null;}
 }
 function reveal(hash){
  const target=targetFor(hash);
  if(!target||target===disclosure||!disclosure.contains(target))return;
  disclosure.open=true;
  requestAnimationFrame(()=>target.scrollIntoView({block:'start'}));
 }
 document.addEventListener('click',event=>{
  const anchor=event.target.closest?.('a[href^="#"]');
  if(anchor)reveal(anchor.hash);
 });
 window.addEventListener('hashchange',()=>reveal(location.hash));
 window.addEventListener('pageshow',()=>reveal(location.hash));
 reveal(location.hash);
})();
