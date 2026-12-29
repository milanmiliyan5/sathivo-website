export const bioModerationMessage = 'Please update your bio. Keep it strictly platonic. Remove dating, intimate services and private room offers.';

// The database uses the same patterns. Keep non-Latin marks for Hindi words.
// Check both literal separators and letter substitutions (e.g. C@LL G!RL).
export const substitutions = [
  ['0134578@!$€|', 'oieastbaisei'],
  ['аеіорсухѕαεοχ', 'aeiopcyxsaeox'],
];
export const separators = '[^a-z0-9ऀ-ॿ]+';
export const maskSeparators = '[^a-z0-9ऀ-ॿ#]+';
export const safePhrases = '(^| )(' + [
  '(no|not interested in|not looking for) (dating|hook *ups?) (or |and )?(dating|hook *ups?)',
  'non *sexual', 'non *romantic', 'no (sexual( services?)?|sex|dating|romantic services?|escort( services?)?|hook *ups?|fwb|intimacy|nudes|sexting|romance)',
  'not (dating|offering sexual services?|interested in dating|looking for (dating|romance|hookups?))',
  '(same|opposite) sex', 'sex education', 'romance (novels?|books?|films?|movies?)',
  'no (hotel|private) rooms?', 'no physical intimacy', 'no intimate services?', 'no private meetings?', 'गैर यौन',
].join('|') + ')(?= |$)';

// Bound the whole expression, not each letter. This protects Essex, skills,
// updating, etc. Only allow separators between the letters of a known term.
const terms = [
  'sex','sexy','sexual','nude','naked','nudes','blowjob','handjob','porn','xxx','nsfw',
  'dirty talk','sexting','oral sex','full sex','hot video call','fuck',
  'escort','call girl','call boy','gigolo','playboy','body massage with extras',
  'full service','happy ending','paid fun','paid intimacy','night service','bed service',
  'hookup','fwb','one night stand','romance','dating','physical relationship',
  'friends with benefits','sugar daddy','sugar baby','oyo','hotel room','private room',
  'chudai','chodna','sex karna','jism ka maza','raat bitana','kamre mein milna',
  'sharirik sambandh','gandi baatein','chudayi','chudna','chodaai','chodana',
  'jism ka maja','raat bitaana','kamre me milna','sharirik samband','gandi batein','gandi baaten',
  'सेक्स','सेक्सी','सेक्स करना','चुदाई','चोदना','जिस्म का मजा','जिस्म का मज़ा','रात बिताना',
  'कमरे में मिलना','शारीरिक संबंध','शारीरिक सम्बन्ध','गंदी बातें','गन्दी बातें',
  'adult service','boobs sucking','intimate experiences','physical intimacy','intimacy','intimate service',
  'paid adult companionship','romantic chemistry',
];
function letters(term) {
  return Array.from(term.replaceAll(' ', '')).map(c => ('aeiou'.includes(c) ? '['+c+'#]' : c) + '+').join(' *');
}
const boundary = body => '(^| )(' + body + ')(?= |$)';
const explicit = terms.map(letters);
explicit.push('s+ +x+', 'n+ +d+ *e+', 's+ *e+ *x+ *u+ *a+ *l+ *l+ *y+');
export const blockedPattern = boundary('(' + explicit.join('|') + ')s?');
export const correctionPattern = boundary([
  '(rental|rented|rent|temporary|paid) (boyfriend|girlfriend)',
  '(boyfriend|girlfriend) (experience|for hire)', 'romantic (dating|services?)',
  '(paid|casual) dating', 'dating (with me|services?|for hire)', 'escort booking',
].join('|'));
const safe = new RegExp(safePhrases,'g');
const blocked = new RegExp(blockedPattern);
const correction = new RegExp(correctionPattern);
const review = new RegExp(boundary('boyfriend|girlfriend|massage|overnight|private companionship|hotel|romantic (moments|conversations?)'));
const strip = new RegExp(separators,'g');
const maskedStrip = new RegExp(maskSeparators,'g');
const aliases = new Map(substitutions.flatMap(([from,to]) => Array.from(from,(c,i) => [c,to[i]])));
function classifyForm(value,pattern=strip) {
  const words=value.replace(/(.)\1{3,}/gu,'$1$1$1').replace(pattern,' ').replace(safe,' ');
  if (correction.test(words)) return 'correction';
  if (blocked.test(words)) return 'block';
  return review.test(words) ? 'review' : 'allow';
}
export function classifyBio(value) {
  const plain=String(value??'').normalize('NFKC').toLowerCase();
  const first=classifyForm(plain);
  if (first==='block'||first==='correction') return first;
  const alternate=Array.from(plain,c=>aliases.get(c)??c).join('');
  const second=alternate===plain ? first : classifyForm(alternate);
  if (second==='block'||second==='correction') return second;
  if (/[#*•]/.test(plain)) {
    const masked=classifyForm(alternate.replace(/[*•]/g,'#'),maskedStrip);
    if (masked==='block'||masked==='correction') return masked;
  }
  return first==='review'||second==='review' ? 'review' : 'allow';
}
export const bioContainsRestrictedContent=value=>['block','correction'].includes(classifyBio(value));
