export const bioModerationMessage="Your bio contains prohibited content. Sathivo allows strictly platonic companionship only. Please edit your bio.";
const safe=new RegExp("(^|[^a-z0-9])(non[ -]+sexual|no[ -]+sex|no[ -]+dating|not[ -]+dating)(?=$|[^a-z0-9])",'gi');
const restricted=new RegExp("(^|[^a-z0-9])(s[ ._-]*[e3€][ ._-]*x|sexual|sexy|escort|hook[ -]?up|dating|sugar[ -]+(daddy|baby)|(rental|rented|rent|temporary)[ -]+(boyfriend|girlfriend)|(boyfriend|girlfriend)[ -]+experience|romantic[ -]+(dating|moments|services?|conversations?)|happy[ -]+ending|adult[ -]+services?)(?=$|[^a-z0-9])",'i');
export const bioContainsRestrictedContent=value=>restricted.test(String(value??'').toLowerCase().replace(safe,' '));
