-- =====================================================================
--  Alta del equipo — reemplaza los correos y ejecútalo en SQL Editor.
--  Cada persona también necesita un usuario en Authentication → Users
--  con el MISMO correo y una contraseña temporal (ver README).
--  debe_cambiar_password = true hace que la app pida cambiarla al entrar.
-- =====================================================================
insert into public.personas (nombre, email, rol, debe_cambiar_password, puede_asignar) values
  ('PEPE',    'pepe@ejemplo.com',    'supervisor', true, true),   -- Josu
  ('LUIS',    'luis@ejemplo.com',    'equipo',     true, false),
  ('DANIELA', 'daniela@ejemplo.com', 'equipo',     true, false),
  ('MARCE',   'marce@ejemplo.com',   'equipo',     true, false),
  ('MAYRA',   'mayra@ejemplo.com',   'equipo',     true, true)    -- asigna a otros y ve el tablero
on conflict (nombre) do update set email = excluded.email, rol = excluded.rol, puede_asignar = excluded.puede_asignar;

-- Limpieza de nombres anteriores (si llegaron a darse de alta)
update public.personas set activo = false where nombre in ('JONATHAN', 'AMAYRA', 'SUPERVISOR');

-- Para volver a pedir cambio de contraseña a alguien (p. ej. si la olvidó
-- y le asignaste otra temporal en Authentication → Users):
--   update public.personas set debe_cambiar_password = true where nombre = 'LUIS';
