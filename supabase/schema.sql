-- =====================================================================
--  Pendientes GDL — esquema de base de datos para Supabase
--  Cómo usarlo: Supabase → SQL Editor → New query → pega todo → Run.
--  Se puede volver a ejecutar sin problema (usa "if not exists" / "or replace").
-- =====================================================================

-- ---------- Fecha de "hoy" en la zona horaria del equipo ----------
create or replace function public.hoy() returns date
language sql stable as $$
  select (now() at time zone 'America/Mexico_City')::date
$$;

-- ---------- Personas del equipo ----------
create table if not exists public.personas (
  id        uuid primary key default gen_random_uuid(),
  nombre    text not null unique,                 -- ej. 'LUIS'
  email     text not null unique,                 -- correo con el que inicia sesión
  telefono  text,                                 -- celular para WhatsApp, ej. 523312345678 (lo captura el supervisor)
  rol       text not null default 'equipo' check (rol in ('equipo', 'supervisor')),
  activo    boolean not null default true,
  debe_cambiar_password boolean not null default true,  -- primer ingreso: la app obliga a cambiar la contraseña temporal
  puede_asignar boolean not null default false          -- puede asignar pendientes a otros y ver el tablero (ej. MAYRA)
);
-- Para bases creadas antes de esta columna
alter table public.personas add column if not exists debe_cambiar_password boolean not null default true;
alter table public.personas add column if not exists puede_asignar boolean not null default false;

-- Persona que corresponde al usuario con sesión iniciada (null si no está dado de alta)
create or replace function public.mi_persona_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from personas
  where lower(email) = lower(auth.jwt() ->> 'email') and activo
  limit 1
$$;

create or replace function public.es_supervisor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from personas
    where lower(email) = lower(auth.jwt() ->> 'email') and activo and rol = 'supervisor'
  )
$$;

-- Supervisor o alguien con permiso para asignar pendientes a otros (no edita ni aprueba lo de otros)
create or replace function public.puede_asignar() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from personas
    where lower(email) = lower(auth.jwt() ->> 'email') and activo and (rol = 'supervisor' or puede_asignar)
  )
$$;
revoke all on function public.puede_asignar() from public, anon;
grant execute on function public.puede_asignar() to authenticated;

-- ---------- Pendientes ----------
create table if not exists public.tareas (
  id             bigint generated always as identity primary key,
  persona_id     uuid not null references public.personas(id),
  cliente        text not null,
  actividad      text not null,
  importancia    text not null default 'ANSIEDAD' check (importancia in ('ALEGRIA', 'ANSIEDAD', 'FURIA')),
  nota           text not null default '',
  ingreso        date not null default public.hoy(),
  compromiso     date not null,
  actualizado    date not null default public.hoy(),
  terminado      boolean not null default false,
  terminado_en   date,
  avances        int  not null default 0,
  ultimo_avance  date,
  creado_por     uuid references public.personas(id),
  created_at     timestamptz not null default now()
);
create index if not exists tareas_persona_idx on public.tareas (persona_id);

-- ---------- Cambios de fecha compromiso ----------
create table if not exists public.cambios_fecha (
  id            bigint generated always as identity primary key,
  tarea_id      bigint not null references public.tareas(id) on delete cascade,
  de            date not null,
  a             date not null,
  motivo        text not null,
  fecha         date not null default public.hoy(),
  estado        text not null check (estado in ('aplicado', 'pendiente', 'aprobado', 'rechazado')),
  resuelto_por  uuid references public.personas(id)
);
create index if not exists cambios_tarea_idx on public.cambios_fecha (tarea_id);

-- =====================================================================
--  Reglas que protegen los puntos (se aplican en el servidor, no se pueden
--  saltar desde el navegador)
-- =====================================================================
create or replace function public.proteger_tarea() returns trigger
language plpgsql as $$
declare
  desde_app boolean := current_user in ('authenticated', 'anon');
begin
  if tg_op = 'INSERT' then
    new.ingreso       := hoy();
    new.actualizado   := hoy();
    new.terminado     := false;
    new.terminado_en  := null;
    new.avances       := 0;
    new.ultimo_avance := null;
    if desde_app then
      new.creado_por := mi_persona_id();
      if not puede_asignar() then new.persona_id := mi_persona_id(); end if;
    end if;
    return new;
  end if;

  -- UPDATE
  new.ingreso    := old.ingreso;
  new.creado_por := old.creado_por;
  new.actualizado := hoy();

  if desde_app and not es_supervisor() then
    new.persona_id := old.persona_id;    -- nadie se pasa tareas sin el supervisor
    new.compromiso := old.compromiso;    -- la fecha solo cambia con pedir_cambio_fecha()
  end if;

  -- Avances: máximo 1 que cuente por día por pendiente
  if new.avances > old.avances then
    if old.ultimo_avance is not distinct from hoy() then
      new.avances := old.avances;
    else
      new.avances := old.avances + 1;
      new.ultimo_avance := hoy();
    end if;
  else
    new.avances := old.avances;
    new.ultimo_avance := old.ultimo_avance;
  end if;

  -- La fecha de terminado la pone el servidor (no se puede "adelantar")
  if new.terminado and not old.terminado then
    new.terminado_en := hoy();
  elsif new.terminado and old.terminado then
    new.terminado_en := old.terminado_en;
  else
    if desde_app and old.terminado and not es_supervisor() then
      new.terminado := true;             -- solo el supervisor reabre
      new.terminado_en := old.terminado_en;
    else
      new.terminado_en := null;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists proteger_tarea on public.tareas;
create trigger proteger_tarea before insert or update on public.tareas
for each row execute function public.proteger_tarea();

-- ---------- Pedir cambio de fecha ----------
-- 1er cambio: se aplica y queda como aviso al supervisor.
-- 2º en adelante: queda pendiente de aprobación (mientras, cuenta la fecha actual).
-- El supervisor puede mover fechas sin costo.
create or replace function public.pedir_cambio_fecha(p_tarea bigint, p_nueva date, p_motivo text)
returns text language plpgsql security definer set search_path = public as $$
declare
  t   tareas;
  n   int;
  yo  uuid := mi_persona_id();
begin
  if yo is null then raise exception 'No tienes acceso'; end if;
  select * into t from tareas where id = p_tarea;
  if not found then raise exception 'El pendiente no existe'; end if;
  if t.persona_id <> yo and not es_supervisor() then raise exception 'Ese pendiente no es tuyo'; end if;
  if t.terminado then raise exception 'El pendiente ya está terminado'; end if;
  if p_nueva = t.compromiso then return 'sin_cambio'; end if;

  if es_supervisor() then
    update tareas set compromiso = p_nueva where id = p_tarea;
    update cambios_fecha set estado = 'aprobado', resuelto_por = yo
      where tarea_id = p_tarea and estado = 'pendiente';
    return 'supervisor';
  end if;

  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo del cambio'; end if;
  if exists (select 1 from cambios_fecha where tarea_id = p_tarea and estado = 'pendiente') then
    raise exception 'Ya hay un cambio de fecha esperando aprobación';
  end if;

  select count(*) into n from cambios_fecha where tarea_id = p_tarea;
  if n = 0 then
    insert into cambios_fecha (tarea_id, de, a, motivo, estado) values (p_tarea, t.compromiso, p_nueva, trim(p_motivo), 'aplicado');
    update tareas set compromiso = p_nueva where id = p_tarea;
    return 'aplicado';
  else
    insert into cambios_fecha (tarea_id, de, a, motivo, estado) values (p_tarea, t.compromiso, p_nueva, trim(p_motivo), 'pendiente');
    update tareas set actualizado = hoy() where id = p_tarea;
    return 'pendiente';
  end if;
end $$;

-- ---------- Aprobar o rechazar (solo supervisor) ----------
create or replace function public.resolver_cambio(p_cambio bigint, p_aprobar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare c cambios_fecha;
begin
  if not es_supervisor() then raise exception 'Solo el supervisor puede aprobar'; end if;
  select * into c from cambios_fecha where id = p_cambio and estado = 'pendiente';
  if not found then raise exception 'La solicitud ya no está pendiente'; end if;
  update cambios_fecha
    set estado = case when p_aprobar then 'aprobado' else 'rechazado' end,
        resuelto_por = mi_persona_id()
    where id = p_cambio;
  if p_aprobar then
    update tareas set compromiso = c.a where id = c.tarea_id;
  end if;
end $$;

revoke all on function public.pedir_cambio_fecha(bigint, date, text) from public, anon;
revoke all on function public.resolver_cambio(bigint, boolean) from public, anon;
grant execute on function public.pedir_cambio_fecha(bigint, date, text) to authenticated;
grant execute on function public.resolver_cambio(bigint, boolean) to authenticated;

-- Primer ingreso: la app llama esto justo después de auth.updateUser({ password })
-- para marcar que la persona con sesión ya cambió su contraseña temporal.
create or replace function public.password_cambiado() returns void
language sql security definer set search_path = public as $$
  update personas set debe_cambiar_password = false
  where lower(email) = lower(auth.jwt() ->> 'email')
$$;

revoke all on function public.password_cambiado() from public, anon;
grant execute on function public.password_cambiado() to authenticated;

-- El supervisor captura el celular (WhatsApp) de cada persona.
-- Acepta 10 dígitos (se le agrega la lada 52) o 12 dígitos que empiecen con 52; vacío = sin celular.
create or replace function public.guardar_telefono(p_persona uuid, p_telefono text) returns text
language plpgsql security definer set search_path = public as $$
declare d text;
begin
  if not es_supervisor() then raise exception 'Solo el supervisor puede capturar celulares'; end if;
  d := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  if d = '' then
    d := null;
  elsif length(d) = 10 then
    d := '52' || d;
  elsif not (length(d) = 12 and left(d, 2) = '52') then
    raise exception 'Celular inválido: escribe 10 dígitos (ej. 33 1234 5678)';
  end if;
  update personas set telefono = d where id = p_persona;
  if not found then raise exception 'Esa persona no existe'; end if;
  return d;
end $$;

revoke all on function public.guardar_telefono(uuid, text) from public, anon;
grant execute on function public.guardar_telefono(uuid, text) to authenticated;

-- =====================================================================
--  Permisos (Row Level Security)
--  - Solo personas dadas de alta en "personas" ven algo.
--  - Todos ven todo el tablero (para el ranking), pero cada quien solo
--    modifica sus pendientes; el supervisor modifica todos.
-- =====================================================================
alter table public.personas      enable row level security;
alter table public.tareas        enable row level security;
alter table public.cambios_fecha enable row level security;

drop policy if exists personas_ver on public.personas;
create policy personas_ver on public.personas for select to authenticated
  using (mi_persona_id() is not null);

drop policy if exists tareas_ver on public.tareas;
create policy tareas_ver on public.tareas for select to authenticated
  using (mi_persona_id() is not null);

drop policy if exists tareas_crear on public.tareas;
create policy tareas_crear on public.tareas for insert to authenticated
  with check (mi_persona_id() is not null and (persona_id = mi_persona_id() or puede_asignar()));

drop policy if exists tareas_editar on public.tareas;
create policy tareas_editar on public.tareas for update to authenticated
  using (persona_id = mi_persona_id() or es_supervisor())
  with check (persona_id = mi_persona_id() or es_supervisor());

drop policy if exists tareas_borrar on public.tareas;
create policy tareas_borrar on public.tareas for delete to authenticated
  using (es_supervisor());

drop policy if exists cambios_ver on public.cambios_fecha;
create policy cambios_ver on public.cambios_fecha for select to authenticated
  using (mi_persona_id() is not null);
-- (los cambios solo se crean/resuelven con las funciones de arriba)
