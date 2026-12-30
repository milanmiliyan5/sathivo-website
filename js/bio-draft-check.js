import {bioLength} from './bio-length.js?v=20261230-1';
import {bioContainsRestrictedContent} from './bio-moderation.js?v=20261229-1';

// A private preflight for the public guide. Do not persist drafts or log the input.
export function checkDraft(value) {
  const draft = value.trim();
  const tips = [];
  if (bioLength(draft) < 20) tips.push('Add an activity and a detail about how you like to meet. Aim for at least 20 characters.');
  if (bioLength(draft) > 600) tips.push('Shorten your draft to 600 characters.');
  const plain = draft.normalize('NFKC');
  if (/(?:[0-9०-९][\s().+_-]*){10}|[\w.%+-]+@[\w.-]+\.[a-z]{2,}|(?:^|\s)@[\w.]{2,}|(?:wa\.me|t\.me|instagram\.com)\//iu.test(plain)) {
    tips.push('Remove phone numbers, email addresses and social handles. Keep contact in Sathivo chat.');
  }
  if (bioContainsRestrictedContent(draft)) tips.push('Keep the invitation strictly platonic. Describe a specific shared activity and leave out dating or intimate offers.');
  return tips;
}

export function mountDraftCheck(panel) {
  const input = panel.querySelector('textarea');
  const result = panel.querySelector('[role="status"]');
  const count = panel.querySelector('[data-count]');
  function reset() {
    count.textContent = bioLength(input.value) + ' / 600';
    result.replaceChildren();
  }
  input.addEventListener('input',reset);
  panel.querySelector('[data-check]').addEventListener('click',()=>{
    const tips = checkDraft(input.value);
    if (!tips.length) tips.push('No common issues found. Check for addresses, personal details and anything you would not share publicly. This check cannot guarantee approval.');
    result.replaceChildren(...tips.map(tip=>{
      const line = document.createElement('p');
      line.textContent = tip;
      return line;
    }));
  });
  function clear() { input.value = ''; reset(); }
  panel.querySelector('[data-clear]').addEventListener('click',()=>{clear(); input.focus();});
  window.addEventListener('pagehide',clear);
  clear();
  panel.hidden = false;
}

if (typeof document !== 'undefined') {
  const panel = document.getElementById('draft-panel');
  if (panel) mountDraftCheck(panel);
}
