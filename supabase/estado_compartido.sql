-- Lo que antes vivía solo en el navegador de cada persona (localStorage)
-- pasa a la base, para que todos vean lo mismo.

-- Exclusiones / adjudicados: cuentas a pagar ("prov") y cheques ("chq").
create table if not exists public.cf_exclusiones (
  company    text not null check (company in ('tfc','tf')),
  tipo       text not null check (tipo in ('prov','chq')),
  item_id    text not null,
  created_at timestamptz not null default now(),
  primary key (company, tipo, item_id)
);

-- Cobros ("cob") y pagos ("prov") cargados a mano.
create table if not exists public.cf_manuales (
  id         bigserial primary key,
  company    text not null check (company in ('tfc','tf')),
  tipo       text not null check (tipo in ('cob','prov')),
  fecha      date not null,
  importe    numeric not null,
  label      text,
  created_at timestamptz not null default now()
);

-- Cheques agregados a mano en Cartera de Cheques.
create table if not exists public.cf_cheques_manuales (
  id          bigserial primary key,
  company     text not null check (company in ('tfc','tf')),
  numero      text,
  recibido_de text,
  librador    text,
  cuit        text,
  fecha       date not null,
  importe     numeric not null,
  created_at  timestamptz not null default now()
);

-- Valores sueltos: cotización USD de Modo B por empresa, fuentes prendidas/apagadas.
create table if not exists public.cf_config (
  key        text primary key,
  value      jsonb,
  updated_at timestamptz not null default now()
);

-- Mismo criterio que el resto de las tablas del sitio (acceso con la clave anon).
do $$
declare t text;
begin
  foreach t in array array['cf_exclusiones','cf_manuales','cf_cheques_manuales','cf_config'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists anon_all_%s on public.%I', t, t);
    execute format('create policy anon_all_%s on public.%I for all to anon using (true) with check (true)', t, t);
    execute format('grant select, insert, update, delete on public.%I to anon', t);
  end loop;
end $$;
grant usage, select on sequence public.cf_manuales_id_seq, public.cf_cheques_manuales_id_seq to anon;
