-- Both existing BEFORE triggers already use this function. Do not rewrite existing bios.
-- Keep the expressions aligned with js/bio-moderation.js (covered by tests).
create or replace function private.sathivo_guard_bio_content()
returns trigger
language plpgsql
security invoker
set search_path to 'pg_catalog'
as $guard$
declare
  plain text;
  alternate text;
  forms text[];
  words text;
  idx integer;
begin
  if tg_op = 'UPDATE' and new.bio is not distinct from old.bio then
    if tg_table_name <> 'companion_listings' then return new; end if;
    -- Do not obstruct unpublishing or unrelated changes. Recheck visibility transitions.
    if new.published is not true then return new; end if;
    if old.published is true and not (
      old.moderation_status is distinct from new.moderation_status
      and new.moderation_status = 'active'
    ) then return new; end if;
  end if;
  if coalesce(new.bio,'') = '' then return new; end if;

  plain := lower(normalize(new.bio, NFKC));
  alternate := translate(plain, '0134578@!$€|аеіорсухѕαεοχ', 'oieastbaiseiaeiopcyxsaeox');
  forms := array[plain];
  if alternate <> plain then forms := array_append(forms,alternate); end if;
  if plain ~ '[#*•]' then forms := array_append(forms,translate(alternate,'*•','##')); end if;

  for idx in 1..cardinality(forms) loop
    words := regexp_replace(forms[idx], '(.)\1{3,}', '\1\1\1', 'g');
    words := regexp_replace(words, case
      when idx=cardinality(forms) and plain ~ '[#*•]' then '[^a-z0-9ऀ-ॿ#]+'
      else '[^a-z0-9ऀ-ॿ]+' end, ' ', 'g');
    words := regexp_replace(words, '(^| )((no|not interested in|not looking for) (dating|hook *ups?) (or |and )?(dating|hook *ups?)|non *sexual|non *romantic|no (sexual( services?)?|sex|dating|romantic services?|escort( services?)?|hook *ups?|fwb|intimacy|nudes|sexting|romance)|not (dating|offering sexual services?|interested in dating|looking for (dating|romance|hookups?))|(same|opposite) sex|sex education|romance (novels?|books?|films?|movies?)|no (hotel|private) rooms?|no physical intimacy|no intimate services?|no private meetings?|गैर यौन)(?= |$)', ' ', 'g');
    if words ~ '(^| )((rental|rented|rent|temporary|paid) (boyfriend|girlfriend)|(boyfriend|girlfriend) (experience|for hire)|romantic (dating|services?)|(paid|casual) dating|dating (with me|services?|for hire)|escort booking)(?= |$)'
       or words ~ '(^| )((s+ *[e#]+ *x+|s+ *[e#]+ *x+ *y+|s+ *[e#]+ *x+ *[u#]+ *[a#]+ *l+|n+ *[u#]+ *d+ *[e#]+|n+ *[a#]+ *k+ *[e#]+ *d+|n+ *[u#]+ *d+ *[e#]+ *s+|b+ *l+ *[o#]+ *w+ *j+ *[o#]+ *b+|h+ *[a#]+ *n+ *d+ *j+ *[o#]+ *b+|p+ *[o#]+ *r+ *n+|x+ *x+ *x+|n+ *s+ *f+ *w+|d+ *[i#]+ *r+ *t+ *y+ *t+ *[a#]+ *l+ *k+|s+ *[e#]+ *x+ *t+ *[i#]+ *n+ *g+|[o#]+ *r+ *[a#]+ *l+ *s+ *[e#]+ *x+|f+ *[u#]+ *l+ *l+ *s+ *[e#]+ *x+|h+ *[o#]+ *t+ *v+ *[i#]+ *d+ *[e#]+ *[o#]+ *c+ *[a#]+ *l+ *l+|f+ *[u#]+ *c+ *k+|[e#]+ *s+ *c+ *[o#]+ *r+ *t+|c+ *[a#]+ *l+ *l+ *g+ *[i#]+ *r+ *l+|c+ *[a#]+ *l+ *l+ *b+ *[o#]+ *y+|g+ *[i#]+ *g+ *[o#]+ *l+ *[o#]+|p+ *l+ *[a#]+ *y+ *b+ *[o#]+ *y+|b+ *[o#]+ *d+ *y+ *m+ *[a#]+ *s+ *s+ *[a#]+ *g+ *[e#]+ *w+ *[i#]+ *t+ *h+ *[e#]+ *x+ *t+ *r+ *[a#]+ *s+|f+ *[u#]+ *l+ *l+ *s+ *[e#]+ *r+ *v+ *[i#]+ *c+ *[e#]+|h+ *[a#]+ *p+ *p+ *y+ *[e#]+ *n+ *d+ *[i#]+ *n+ *g+|p+ *[a#]+ *[i#]+ *d+ *f+ *[u#]+ *n+|p+ *[a#]+ *[i#]+ *d+ *[i#]+ *n+ *t+ *[i#]+ *m+ *[a#]+ *c+ *y+|n+ *[i#]+ *g+ *h+ *t+ *s+ *[e#]+ *r+ *v+ *[i#]+ *c+ *[e#]+|b+ *[e#]+ *d+ *s+ *[e#]+ *r+ *v+ *[i#]+ *c+ *[e#]+|h+ *[o#]+ *[o#]+ *k+ *[u#]+ *p+|f+ *w+ *b+|[o#]+ *n+ *[e#]+ *n+ *[i#]+ *g+ *h+ *t+ *s+ *t+ *[a#]+ *n+ *d+|r+ *[o#]+ *m+ *[a#]+ *n+ *c+ *[e#]+|d+ *[a#]+ *t+ *[i#]+ *n+ *g+|p+ *h+ *y+ *s+ *[i#]+ *c+ *[a#]+ *l+ *r+ *[e#]+ *l+ *[a#]+ *t+ *[i#]+ *[o#]+ *n+ *s+ *h+ *[i#]+ *p+|f+ *r+ *[i#]+ *[e#]+ *n+ *d+ *s+ *w+ *[i#]+ *t+ *h+ *b+ *[e#]+ *n+ *[e#]+ *f+ *[i#]+ *t+ *s+|s+ *[u#]+ *g+ *[a#]+ *r+ *d+ *[a#]+ *d+ *d+ *y+|s+ *[u#]+ *g+ *[a#]+ *r+ *b+ *[a#]+ *b+ *y+|[o#]+ *y+ *[o#]+|h+ *[o#]+ *t+ *[e#]+ *l+ *r+ *[o#]+ *[o#]+ *m+|p+ *r+ *[i#]+ *v+ *[a#]+ *t+ *[e#]+ *r+ *[o#]+ *[o#]+ *m+|c+ *h+ *[u#]+ *d+ *[a#]+ *[i#]+|c+ *h+ *[o#]+ *d+ *n+ *[a#]+|s+ *[e#]+ *x+ *k+ *[a#]+ *r+ *n+ *[a#]+|j+ *[i#]+ *s+ *m+ *k+ *[a#]+ *m+ *[a#]+ *z+ *[a#]+|r+ *[a#]+ *[a#]+ *t+ *b+ *[i#]+ *t+ *[a#]+ *n+ *[a#]+|k+ *[a#]+ *m+ *r+ *[e#]+ *m+ *[e#]+ *[i#]+ *n+ *m+ *[i#]+ *l+ *n+ *[a#]+|s+ *h+ *[a#]+ *r+ *[i#]+ *r+ *[i#]+ *k+ *s+ *[a#]+ *m+ *b+ *[a#]+ *n+ *d+ *h+|g+ *[a#]+ *n+ *d+ *[i#]+ *b+ *[a#]+ *[a#]+ *t+ *[e#]+ *[i#]+ *n+|c+ *h+ *[u#]+ *d+ *[a#]+ *y+ *[i#]+|c+ *h+ *[u#]+ *d+ *n+ *[a#]+|c+ *h+ *[o#]+ *d+ *[a#]+ *[a#]+ *[i#]+|c+ *h+ *[o#]+ *d+ *[a#]+ *n+ *[a#]+|j+ *[i#]+ *s+ *m+ *k+ *[a#]+ *m+ *[a#]+ *j+ *[a#]+|r+ *[a#]+ *[a#]+ *t+ *b+ *[i#]+ *t+ *[a#]+ *[a#]+ *n+ *[a#]+|k+ *[a#]+ *m+ *r+ *[e#]+ *m+ *[e#]+ *m+ *[i#]+ *l+ *n+ *[a#]+|s+ *h+ *[a#]+ *r+ *[i#]+ *r+ *[i#]+ *k+ *s+ *[a#]+ *m+ *b+ *[a#]+ *n+ *d+|g+ *[a#]+ *n+ *d+ *[i#]+ *b+ *[a#]+ *t+ *[e#]+ *[i#]+ *n+|g+ *[a#]+ *n+ *d+ *[i#]+ *b+ *[a#]+ *[a#]+ *t+ *[e#]+ *n+|स+ *े+ *क+ *्+ *स+|स+ *े+ *क+ *्+ *स+ *ी+|स+ *े+ *क+ *्+ *स+ *क+ *र+ *न+ *ा+|च+ *ु+ *द+ *ा+ *ई+|च+ *ो+ *द+ *न+ *ा+|ज+ *ि+ *स+ *्+ *म+ *क+ *ा+ *म+ *ज+ *ा+|ज+ *ि+ *स+ *्+ *म+ *क+ *ा+ *म+ *ज+ *़+ *ा+|र+ *ा+ *त+ *ब+ *ि+ *त+ *ा+ *न+ *ा+|क+ *म+ *र+ *े+ *म+ *े+ *ं+ *म+ *ि+ *ल+ *न+ *ा+|श+ *ा+ *र+ *ी+ *र+ *ि+ *क+ *स+ *ं+ *ब+ *ं+ *ध+|श+ *ा+ *र+ *ी+ *र+ *ि+ *क+ *स+ *म+ *्+ *ब+ *न+ *्+ *ध+|ग+ *ं+ *द+ *ी+ *ब+ *ा+ *त+ *े+ *ं+|ग+ *न+ *्+ *द+ *ी+ *ब+ *ा+ *त+ *े+ *ं+|[a#]+ *d+ *[u#]+ *l+ *t+ *s+ *[e#]+ *r+ *v+ *[i#]+ *c+ *[e#]+|b+ *[o#]+ *[o#]+ *b+ *s+ *s+ *[u#]+ *c+ *k+ *[i#]+ *n+ *g+|[i#]+ *n+ *t+ *[i#]+ *m+ *[a#]+ *t+ *[e#]+ *[e#]+ *x+ *p+ *[e#]+ *r+ *[i#]+ *[e#]+ *n+ *c+ *[e#]+ *s+|p+ *h+ *y+ *s+ *[i#]+ *c+ *[a#]+ *l+ *[i#]+ *n+ *t+ *[i#]+ *m+ *[a#]+ *c+ *y+|[i#]+ *n+ *t+ *[i#]+ *m+ *[a#]+ *c+ *y+|[i#]+ *n+ *t+ *[i#]+ *m+ *[a#]+ *t+ *[e#]+ *s+ *[e#]+ *r+ *v+ *[i#]+ *c+ *[e#]+|p+ *[a#]+ *[i#]+ *d+ *[a#]+ *d+ *[u#]+ *l+ *t+ *c+ *[o#]+ *m+ *p+ *[a#]+ *n+ *[i#]+ *[o#]+ *n+ *s+ *h+ *[i#]+ *p+|r+ *[o#]+ *m+ *[a#]+ *n+ *t+ *[i#]+ *c+ *c+ *h+ *[e#]+ *m+ *[i#]+ *s+ *t+ *r+ *y+|s+ +x+|n+ +d+ *e+|s+ *e+ *x+ *u+ *a+ *l+ *l+ *y+)s?)(?= |$)' then
      raise exception using errcode='23514',
        message='SATHIVO_BIO_RESTRICTED: Please update your bio. Keep it strictly platonic. Remove dating, intimate services and private room offers.';
    end if;
  end loop;
  return new;
end;
$guard$;
