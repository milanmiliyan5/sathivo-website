# Explore directory aggregate snapshot

The visible Explore page contains a small, dated directory summary in ordinary HTML so readers have useful information even before the interactive results load. It is not a live supply or booking guarantee. Individual profiles remain outside the snapshot (including names, photos, IDs, bios and contact details). Do not generate synthetic listings or location doorway pages.

## Refresh procedure

Recheck this summary regularly (recommended weekly) and whenever public eligibility changes materially. In the Sathivo production database, run the following **read-only aggregate** query as an authorized operator. The same eligibility function used by public discovery excludes profiles that cannot be shown publicly. Only approved activity labels and selected well-known city labels are included; groups smaller than five are omitted. The city mapping combines only the stated aliases and is not a comprehensive ranking across India.

```sql
-- Aggregate only; do not export member rows or identifiers.
WITH eligible AS MATERIALIZED (
 SELECT l.categories, lower(btrim(l.city_name)) AS city
 FROM public.companion_listings l
 WHERE l.public_id IN (SELECT sathivo_rpc_internal.visible_public_listing_ids())
), category_allowlist AS (
 SELECT unnest(ARRAY['Conversation','Coffee','Movies','Shopping','Events','Walking','City Exploration','College Projects Help','Study Partner','Language Practice','Interview Practice','Digital Help','New City Buddy','Hospital Visit Companion','Appointment Companion','Senior Social Companion','Sports & Fitness Partner','Gaming Partner','Photography & Creative Partner','Online chat','Phone conversation']) AS label
), category_counts AS (
 SELECT a.label, count(*) AS n FROM eligible e JOIN category_allowlist a ON a.label = ANY(e.categories)
 GROUP BY a.label HAVING count(*) >= 5 ORDER BY n DESC, a.label LIMIT 8
), city_groups AS (
 SELECT CASE 
 WHEN city IN ('delhi','new delhi') THEN 'Delhi / New Delhi'
 WHEN city IN ('bengaluru','bangalore') THEN 'Bengaluru'
 WHEN city IN ('gurugram','gurgaon') THEN 'Gurugram'
 WHEN city IN ('mumbai','pune','hyderabad','kolkata','chennai','bhubaneswar','ahmedabad','jaipur','lucknow') THEN initcap(city)
 END AS label FROM eligible
), city_counts AS (
 SELECT label, count(*) AS n FROM city_groups WHERE label IS NOT NULL
 GROUP BY label HAVING count(*) >= 5 ORDER BY n DESC, label LIMIT 6
)
SELECT (SELECT count(*) FROM eligible) AS total,
 (SELECT coalesce(json_agg(category_counts ORDER BY n DESC,label),'[]'::json) FROM category_counts) AS activities,
 (SELECT coalesce(json_agg(city_counts ORDER BY n DESC,label),'[]'::json) FROM city_counts) AS cities;
```

Update the total, eight activity links (or fewer if counts are below five), up to six city counts, and both representations of the snapshot date in `companions.html`. Category URLs must preserve the exact canonical category value (URL-encoded). Update only the Explore `lastmod` entry in `sitemap.xml` to the actual content-update date. If the snapshot cannot be refreshed, remove outdated counts rather than presenting them as current. Do not save query results containing member data. Keep counts and caveat visible to both readers and crawlers.

Run `npm test` and `npm run check:static` before merging; check the live Explore page and activity links after deployment. No new database tables, permissions, API calls or scheduled jobs are needed.
