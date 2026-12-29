import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';

export function bioNoticeCopy(n) {
  if (!n?.id || !['immediate','privacy','content'].includes(n.kind)) return null;
  const privacy = n.kind === 'privacy';
  const hidden = n.hidden || n.kind === 'immediate';
  const title = hidden ? 'Your bio is hidden' : privacy ? 'Protect your privacy' : 'Please update your bio';
  const action = privacy
    ? 'Remove phone numbers and email addresses from your public bio. Use Sathivo chat to stay in touch.'
    : 'Keep your bio strictly platonic. Describe shared interests and remove dating, intimate or private service offers.';
  const due = n.deadline && new Date(n.deadline);
  const when = due && Number.isFinite(due.getTime())
    ? 'by ' + due.toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZoneName:'short'})
    : 'within 24 hours';
  const detail = hidden ? 'Save a corrected bio to show it again.'
    : 'Update ' + when + ' or only your bio will be hidden.';
  return {title, action, detail};
}

function makeDialog(copy) {
  if (!document.getElementById('bio-notice-style')) {
    const css = document.createElement('style');
    css.id = 'bio-notice-style';
    css.textContent = `
      dialog.st-bio-notice{box-sizing:border-box;position:fixed;inset:0;margin:auto;width:min(390px,calc(100% - 32px));max-height:88dvh;overflow:auto;border:0;border-radius:22px;background:white;color:#35222c;padding:24px;box-shadow:0 18px 70px #260f1b33;text-align:left;font:inherit}
      .st-bio-notice::backdrop{background:#20131ccc}
      .st-bio-notice h2{margin:0 0 12px;font-size:21px;line-height:1.25;color:#6b2146}
      .st-bio-notice p{margin:0 0 14px;font-size:15px;line-height:1.5;color:#48343e}
      .st-bio-notice .bio-due{background:#fdf2f7;padding:12px;border-radius:12px;font-weight:600}
      .st-bio-notice footer{display:flex;flex-wrap:wrap;gap:10px;padding:0;margin:20px 0 0;background:none;position:static}
      .st-bio-notice button{flex:1 1 auto;border-radius:12px;min-height:46px;font:inherit;font-weight:600;font-size:15px;color:#6b2146;background:white;border:1px solid #e7d3dd;padding:10px 14px;cursor:pointer}
      .st-bio-notice button:last-child{color:white;background:#6b2146;border-color:#6b2146}
    `;
    document.head.append(css);
  }
  const d = document.createElement('dialog');
  d.className = 'st-bio-notice';
  d.setAttribute('aria-labelledby','bio-notice-title');
  d.setAttribute('aria-describedby','bio-notice-action bio-notice-due bio-notice-info');
  d.innerHTML = '<h2 id="bio-notice-title"></h2><p id="bio-notice-action"></p><p class="bio-due" id="bio-notice-due"></p><p id="bio-notice-info">Your profile, bookings and chat stay active.</p><footer><button type="button">Later</button><button type="button">Update bio</button></footer>';
  d.querySelector('h2').textContent = copy.title;
  d.querySelector('#bio-notice-action').textContent = copy.action;
  d.querySelector('#bio-notice-due').textContent = copy.detail;
  const [later,update] = d.querySelectorAll('button');
  later.onclick = () => d.close();
  update.onclick = () => {
    d.close();
    if (document.getElementById('bio') && location.hash === '#bio') {
      window.dispatchEvent(new Event('hashchange'));
    } else location.assign('profile.html#bio');
  };
  document.body.append(d);
  d.addEventListener('close',()=>d.remove(),{once:true});
  return d;
}

export async function watchBioNotices(client) {
  let owner, timer, dialog, busy = false, epoch = 0;
  function schedule(ms=1800) {
    clearTimeout(timer);
    timer = setTimeout(()=>check().catch(()=>{}),ms);
  }
  function reset() {
    epoch++;
    clearTimeout(timer);
    if (dialog?.open) dialog.close();
    dialog = null;
  }
  async function check() {
    if (busy || document.hidden || dialog?.open) return;
    busy = true;
    const revision = epoch;
    try {
      const uid = (await client.auth.getSession()).data?.session?.user?.id;
      if (!uid || revision !== epoch) return;
      owner = uid;
      const {data:n,error} = await client.rpc('my_bio_notice');
      const copy = bioNoticeCopy(n);
      if (error || !copy || document.hidden || revision !== epoch) return;
      const key = 'sathivo.bio.' + n.id + (n.hidden ? '.hidden' : '.warning');
      try { if (n.shown && Date.now()-Number(localStorage.getItem(key)) < 6*3600000) return; } catch {}
      if ((await client.auth.getSession()).data?.session?.user?.id !== uid || document.hidden || revision !== epoch) return;
      if ([...document.querySelectorAll('dialog[open], [aria-modal="true"]')].some(el=>el.getClientRects().length) || document.fullscreenElement) {
        schedule(5000);
        return;
      }
      const d = dialog = makeDialog(copy);
      d.showModal();
      // Do not arm a timer in a background tab or behind a different prompt.
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      if (document.hidden || !d.open || revision !== epoch || !d.getClientRects().length) {
        if (d.open) d.close();
        return;
      }
      const ack = await client.rpc('my_bio_notice',{p_seen:n.id});
      if (revision !== epoch || ack.error) return;
      if (!ack.data?.shown || ack.data.id !== n.id) { if (d.open) d.close(); return; }
      try { localStorage.setItem(key,String(Date.now())); } catch {}
      if (d.open) d.querySelector('#bio-notice-due').textContent = bioNoticeCopy(ack.data).detail;
    } finally { busy = false; }
  }
  client.auth.onAuthStateChange((event,session)=>{
    if (event==='SIGNED_OUT' || (owner && session?.user?.id!==owner)) {
      reset();
      owner = null;
    }
    if (event==='SIGNED_IN') schedule();
  });
  window.addEventListener('pageshow',()=>schedule());
  window.addEventListener('pagehide',reset);
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) schedule(); });
  schedule();
}

if (typeof document !== 'undefined') {
  void (async()=>watchBioNotices(await getSathivoClient()))().catch(()=>{});
}
