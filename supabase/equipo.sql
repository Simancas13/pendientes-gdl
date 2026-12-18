-- =====================================================================
--  Alta del equipo — reemplaza los correos y ejecútalo en SQL Editor.
--  Cada persona también necesita un usuario en Authentication → Users
--  con el MISMO correo y una contraseña temporal (ver README).
--  debe_cambiar_password = true hace que la app pida cambiarla al entrar.
-- =====================================================================
insert into public.personas (nombre, email, rol, debe_cambiar_password) values
  ('PEPE',    'pepe@ejemplo.com',    'supervisor', true),   -- Josu
  ('LUIS',    'luis@ejemplo.com',    'equipo',     true),
  ('DANIELA', 'daniela@ejemplo.com', 'equipo',     true),
  ('MARCE',   'marce@ejemplo.com',   'equipo',     true),
  ('MAYRA',   'mayra@ejemplo.com',   'equipo',     true)
on conflict (nombre) do update set email = excluded.email, rol = excluded.rol;

-- Limpieza de nombres anteriores (si llegaron a darse de alta)
update public.personas set activo = false where nombre in ('JONATHAN', 'AMAYRA', 'SUPERVISOR');

-- Para volver a pedir cambio de contraseña a alguien (p. ej. si la olvidó
-- y le asignaste otra temporal en Authentication → Users):
--   update public.personas set debe_cambiar_password = true where nombre = 'LUIS';
