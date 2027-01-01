# Explore directory aggregate snapshot

The homepage, Explore and meetup planner share a small, dated directory summary in ordinary HTML so readers have useful information even before the interactive results load. It is not a live supply or booking guarantee. Individual profiles remain outside the snapshot (including names, photos, IDs, bios and contact details). Do not generate synthetic listings or location doorway pages.

## Refresh procedure

Recheck this summary regularly (recommended weekly) and whenever public eligibility changes materially. In the Sathivo production database, run the following **read-only aggregate** query as an authorized operator. The same eligibility function used by public discovery excludes profiles that cannot be shown publicly. Only approved activity labels and selected well-known city labels are included. Groups smaller than five are omitted. The city mapping combines only the stated aliases and is not a comprehensive ranking across India.

```sql
-- Aggregate only; do not export member rows or identifiers.
WITH eligible AS MATERIALIZED (
 SELECT l.categories,l.hourly_rate, lower(btrim(l.city_name)) AS city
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
), prices AS (
 SELECT a.label, count(*) as profiles, count(*) filter(where hourly_rate=0) as free, count(*) filter(where hourly_rate>0) as paid,
 percentile_disc(array[0.25,0.5,0.75]) within group (order by hourly_rate) filter(where hourly_rate>0) as quartiles
 FROM eligible e JOIN category_allowlist a ON a.label=ANY(e.categories)
 GROUP BY a.label HAVING count(*) filter(where hourly_rate>0)>= 10 AND count(*) filter(where hourly_rate=0)>=5
)
SELECT (now() at time zone 'Asia/Kolkata')::date as asof,(SELECT count(*) FROM eligible) AS total,
 (select json_agg(prices order by profiles desc,label) from prices) as prices,
 (select count(*) from eligible where hourly_rate=0) as free,
 (select count(*) from eligible where hourly_rate>0) as paid,
 (SELECT coalesce(json_agg(category_counts ORDER BY n DESC,label),'[]'::json) FROM category_counts) AS activities,
 (SELECT coalesce(json_agg(city_counts ORDER BY n DESC,label),'[]'::json) FROM city_counts) AS cities;
```

Use one result for all three pages. Use the returned IST date in both machine-readable and displayed form. Confirm that Free plus paid equals the published total and that counts for each activity reconcile. Each member sets one rate for all selected activities. Do not add counts across activities. Only show rate breakdowns with at least ten paid and five Free profiles. The three quartiles are observed paid hourly rates at ranks rounded up to the next whole position.

- In `companions.html`, update the total, up to eight activity links and up to six selected cities. Preserve canonical category spelling in URL-encoded links.
- In `index.html`, update the summary, selected cities, four activity rows and the number of activities in the comparison link.
- In `meetup-planner.html`, refresh the summary, all rows, median data attributes and the count under More activities. Keep the worked examples explicitly illustrative.
- Update visible editorial dates and sitemap modification dates for pages whose content changed. If a snapshot becomes outdated, remove it until a fresh aggregate is available. Never export individual member data.

Run `npm test` and `npm run check:static` before merging. Check the landing pages and links after deployment. No database changes, runtime API calls or scheduled jobs are needed.
