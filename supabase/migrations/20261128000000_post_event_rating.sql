-- «Com ha anat?»: un pla marcat (⭐ o ✅) que ja ha passat es pot valorar 👍 o 👎.
--   👎: a l'aprenentatge compta com a negatiu (abans, el ✅ el comptava com a positiu) i les repeticions
--       (mateixa sèrie, o mateix local o font amb un títol semblant) no es tornen a mostrar.
--   👍: compta el doble de positiu.
-- Personal de cada usuari: la RLS de user_events (own_rows) ja limita totes les consultes a qui crida.

alter table user_events
  add column if not exists rating smallint check (rating in (-1, 1)),
  add column if not exists rated_at timestamptz;

-- ─── Aprenentatge ───────────────────────────────────────────────────────────
create or replace function app_learning()
returns jsonb
language sql stable security invoker as $$
  with marks as (
    select ue.state, ue.dismiss_reason, ue.rating, e.category, e.tags, e.price_min, e.start_at, e.all_day, e.kind,
           -- distància a la zona principal (la primera activa): "massa lluny" és lluny de casa
           (select extensions.st_distance(e.geo, z.center) / 1000
              from user_zones z where z.active and e.geo is not null
             order by z.sort_order, z.created_at limit 1) as km,
           e.start_at at time zone 'Europe/Madrid' as local_start
      from user_events ue
      join events e on e.id = ue.event_id
  ),
  scored as (  -- pos: ⭐/✅ que no ha estat 👎, i un 👍 compta el doble; neg: ✕ pel tema o 👎
    select *,
           (case when state in ('interested', 'going') and coalesce(rating, 0) >= 0 then 1 else 0 end
            + case when rating = 1 then 1 else 0 end) as p,
           (case when (state = 'dismissed' and dismiss_reason = 'topic') or rating = -1 then 1 else 0 end) as n
      from marks
  )
  select jsonb_build_object(
    'categories', coalesce((
      select jsonb_object_agg(category, jsonb_build_object('pos', pos, 'neg', neg))
        from (select category, sum(p) as pos, sum(n) as neg from scored group by category) c
       where pos + neg > 0), '{}'::jsonb),
    'tags', coalesce((
      select jsonb_object_agg(tag, jsonb_build_object('pos', pos, 'neg', neg))
        from (select lower(tag) as tag, sum(p) as pos, sum(n) as neg
                from scored, unnest(tags) as tag group by lower(tag)) t
       where pos + neg > 0), '{}'::jsonb),
    'far_km', (select percentile_cont(0.25) within group (order by km)
                 from marks where dismiss_reason = 'too_far' and km is not null having count(*) >= 2),
    'expensive_eur', (select percentile_cont(0.25) within group (order by price_min)
                        from marks where dismiss_reason = 'too_expensive' and price_min > 0 having count(*) >= 2),
    'bad_slots', coalesce((
      select jsonb_object_agg(slot, n)
        from (select extract(isodow from local_start)::int || '-' ||
                     case when extract(hour from local_start) < 14 then 'mati'
                          when extract(hour from local_start) < 20 then 'tarda' else 'nit' end as slot,
                     count(*) as n
                from marks
               where dismiss_reason = 'bad_time' and not all_day and kind = 'session'
               group by 1) s), '{}'::jsonb)
  )
$$;

revoke execute on function app_learning() from public, anon;
grant execute on function app_learning() to authenticated;

-- ─── Esdeveniments: + disliked_repeat (repetició d'un pla valorat 👎) ─────────
-- Canvia el tipus de retorn: cal esborrar-la i tornar-la a crear (amb els mateixos permisos).
drop function if exists app_events(timestamptz, timestamptz, event_kind, boolean);

create function app_events(p_from timestamptz, p_to timestamptz, p_kind event_kind default 'session',
                           p_mine boolean default false)
returns table (
  id uuid, title text, summary_ca text, description text, start_at timestamptz, end_at timestamptz,
  all_day boolean, kind event_kind, schedule_text text, category event_category, tags text[],
  price_min numeric, price_text text, is_free boolean, registration_url text, registration_deadline date,
  url text, image_url text, series_key text, first_seen_at timestamptz, status event_status, city text,
  lat double precision, lon double precision, venue_name text, venue_wheelchair wheelchair_access,
  user_state user_event_state, dismiss_reason dismiss_reason, note text,
  sources jsonb, zone_name text, zone_km double precision, has_unseen_changes boolean,
  rating smallint, disliked_repeat boolean
)
language sql stable security invoker as $$
  with zones as (
    select name, center, radius_km from user_zones where active
  ),
  -- Plans que l'usuari ha valorat 👎 (la RLS deixa veure només els seus), amb les fonts per reconèixer-ne
  -- les repeticions.
  disliked as (
    select d.id, d.title, d.city, d.series_key, d.venue_id,
           array(select es.source_id from event_sources es
                  where es.event_id = d.id and es.source_id is not null) as source_ids
      from user_events u
      join events d on d.id = u.event_id
     where u.rating = -1
  )
  select e.id, e.title, e.summary_ca, e.description, e.start_at, e.end_at, e.all_day, e.kind, e.schedule_text,
         e.category, e.tags, e.price_min, e.price_text, e.is_free, e.registration_url, e.registration_deadline,
         e.url, e.image_url, e.series_key, e.first_seen_at, e.status, coalesce(e.city, v.city),
         extensions.st_y(e.geo::extensions.geometry), extensions.st_x(e.geo::extensions.geometry),
         v.name, v.wheelchair,
         ue.state, ue.dismiss_reason, ue.note,
         coalesce((select jsonb_agg(distinct jsonb_build_object('name', s.name, 'url', es.source_url))
                     from event_sources es join sources s on s.id = es.source_id
                    where es.event_id = e.id), '[]'),
         z.name, z.km,
         exists (select 1 from event_changes c where c.event_id = e.id and not c.seen),
         ue.rating,
         exists (select 1 from disliked d
                  where d.id <> e.id
                    and ((e.series_key is not null and e.series_key = d.series_key)
                         or ((e.venue_id = d.venue_id
                              or exists (select 1 from event_sources es2
                                          where es2.event_id = e.id and es2.source_id = any(d.source_ids)))
                             and title_sim(e.title, e.city, d.title, d.city) >= 0.6)))
    from events e
    left join venues v on v.id = e.venue_id
    left join user_events ue on ue.event_id = e.id
    left join lateral (
      select zones.name, extensions.st_distance(e.geo, zones.center) / 1000 as km, zones.radius_km
        from zones
       where e.geo is not null
       order by extensions.st_distance(e.geo, zones.center) / 1000 / greatest(zones.radius_km, 1)
       limit 1
    ) z on true
   where e.kind = p_kind
     and e.status in ('published', 'maybe_cancelled')
     and case when p_kind = 'session' then e.start_at >= p_from and e.start_at < p_to
              else e.start_at < p_to and coalesce(e.end_at, 'infinity') >= p_from end
     -- Dins d'alguna zona activa (els que no tenen ubicació es mostren igualment). Radi 0 = només el municipi:
     -- coincideix pel nom o per ser a menys d'1 km del centre (esdeveniments situats pel municipi).
     and (e.geo is null
          or exists (select 1 from zones zz
                      where extensions.st_dwithin(e.geo, zz.center, greatest(zz.radius_km, 0) * 1000)
                         or (zz.radius_km = 0 and (lower(coalesce(e.city, v.city)) = lower(zz.name)
                                                    or extensions.st_dwithin(e.geo, zz.center, 1000)))))
     -- "Els meus plans": només ⭐ i ✅.
     and (not p_mine or ue.state in ('interested', 'going'))
   order by e.start_at
$$;

revoke execute on function app_events(timestamptz, timestamptz, event_kind, boolean) from public, anon;
grant execute on function app_events(timestamptz, timestamptz, event_kind, boolean) to authenticated;
