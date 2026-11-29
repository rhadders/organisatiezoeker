-- Organisatiezoeker · goede doelen uit het ANBI- en het CBF-register

alter table organizations add column if not exists alias_name text;
alter table organizations add column if not exists anbi_since date;
alter table organizations add column if not exists sectors text[];
alter table organizations add column if not exists target_groups text;
alter table organizations add column if not exists size_class text
  check (size_class is null or size_class in ('A','B','C','D','E'));
alter table organizations add column if not exists cbf_status text;
alter table organizations add column if not exists cbf_url text;
-- Laatste keer dat de organisatie in haar bronlijst stond; wie er bij een
-- nieuwe import niet meer in staat, is uit het register verdwenen.
alter table organizations add column if not exists last_seen_at timestamptz;

create index if not exists organizations_rsin_idx on organizations (rsin);
create index if not exists organizations_sectors_idx on organizations using gin (sectors);
create index if not exists organizations_size_idx on organizations (size_class) where size_class is not null;
create index if not exists organizations_cbf_idx on organizations (cbf_status) where cbf_status is not null;
create index if not exists organizations_alias_trgm_idx on organizations using gin (alias_name gin_trgm_ops);
