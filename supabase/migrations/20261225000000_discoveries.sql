-- «Descobrir»: webs i actes nous que troba el rastreig (pipeline/event_pipeline/explore.py).
--   discoveries      una fila per web: la cua del que falta mirar i el que s'hi ha trobat. Compartida.
--   discovery_marks  què n'ha dit cada usuari: «No m'interessa» o acte ja afegit als seus plans. Personal.
-- Seguir un web el converteix en una font normal (taula sources).

create table discoveries (
  id            uuid primary key default gen_random_uuid(),
  host          text not null unique,           -- sense www.
  url           text not null check (url ~* '^https?://'),  -- portada o, si s'ha trobat, la pàgina de l'agenda
  -- queued: per mirar · found: té actes · empty: sense actes nous · skipped: no es pot o no cal llegir · followed: ja és font
  status        text not null default 'queued' check (status in ('queued', 'found', 'empty', 'skipped', 'followed')),
  depth         integer not null default 1,     -- salts des d'una font que ja se segueix
  priority      integer not null default 0,     -- quants llocs hi enllacen
  found_via     jsonb not null default '[]',    -- [{"name", "url"}]: per què es proposa
  adapter       text,                           -- com es llegirà si se segueix: tribe | jsonld | llm
  title         text,
  description   text,
  topic         text,
  city          text,
  score         real not null default 0,
  events        jsonb not null default '[]',    -- propers actes (una mostra), amb "key" estable
  events_count  integer not null default 0,
  note          text,                           -- per què s'ha saltat
  found_at      timestamptz,                    -- primera vegada que s'hi han trobat actes
  checked_at    timestamptz,
  next_visit_at timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index discoveries_queue on discoveries (next_visit_at) where status in ('queued', 'found', 'empty');
create index discoveries_found on discoveries (score desc) where status = 'found';

create table discovery_marks (
  user_id      uuid not null references auth.users (id) on delete cascade default auth.uid(),
  discovery_id uuid not null references discoveries (id) on delete cascade,
  event_key    text not null default '',        -- '' = tot el web
  action       text not null check (action in ('dismissed', 'interested', 'going')),
  created_at   timestamptz not null default now(),
  primary key (user_id, discovery_id, event_key)
);

alter table discoveries enable row level security;
alter table discovery_marks enable row level security;
-- Els usuaris llegeixen les troballes i les poden donar per seguides; crear-ne, només el pipeline (service_role).
create policy read_all on discoveries for select to authenticated using (true);
create policy follow on discoveries for update to authenticated using (status = 'found') with check (status = 'followed');
create policy own_rows on discovery_marks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Supabase dona tots els permisos per defecte a les taules noves: es treuen i es donen només els justos.
revoke all on discoveries, discovery_marks from anon, authenticated;
grant select on discoveries to authenticated;
grant update (status) on discoveries to authenticated;
grant select, insert, update, delete on discovery_marks to authenticated;
grant all on discoveries, discovery_marks to service_role;

-- ─── El que has marcat surt sempre ──────────────────────────────────────────
-- Igual que a 20261128000000, però les zones no amaguen els plans marcats amb ⭐ o ✅.
create or replace function app_events(p_from timestamptz, p_to timestamptz, p_kind event_kind default 'session',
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
     -- El que l'usuari ha marcat hi surt sempre, encara que sigui lluny (p. ex. un festival de «Descobrir»).
     and (ue.state in ('interested', 'going')
          or e.geo is null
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
