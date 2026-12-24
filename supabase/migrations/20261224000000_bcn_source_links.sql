-- Agenda de Barcelona: les activitats sense web pròpia quedaven sense enllaç a la font. Se'ls posa la fitxa
-- de guia.barcelona.cat a partir del register_id desat a raw_items.external_id ('bcn:<id>[:<dia>]').
update event_sources es
   set source_url = 'https://guia.barcelona.cat/ca/detall/agenda_' || split_part(r.external_id, ':', 2) || '.html'
  from raw_items r
 where es.raw_item_id = r.id
   and es.source_url is null
   and r.external_id ~ '^bcn:[0-9]+';

update events e
   set url = es.source_url
  from event_sources es
 where es.event_id = e.id
   and e.url is null
   and es.source_url like 'https://guia.barcelona.cat/ca/detall/agenda\_%';
