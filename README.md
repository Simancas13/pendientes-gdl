# Pendientes GDL

App del equipo para dar seguimiento a pendientes, con puntos, niveles, ranking y el personaje de Furia.
Reemplaza al Excel "Pendientes GDL".

- **Supervisor:** tablero con pendientes por persona, vencidos, en Furia, sin movimiento, abiertos más de 5 días,
  ranking, y aprobación de cambios de fecha. Con "Ver como" puede entrar a la vista de cualquier persona.
- **Equipo:** vista para celular con sus pendientes, puntos, nivel, insignias y ranking.

Mientras `config.js` no tenga datos de Supabase, la app corre en **modo demo** (datos de ejemplo que no se guardan).

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html`, `styles.css`, `app.js` | La app (sitio estático, se publica en GitHub Pages) |
| `config.js` | Conexión a Supabase y reglas de puntos (se pueden ajustar aquí) |
| `supabase/schema.sql` | Tablas, reglas de seguridad y reglas anti-trampa |
| `supabase/equipo.sql` | Alta de las personas del equipo |

## Puesta en marcha

### 1. Base de datos (Supabase)
1. En supabase.com → tu proyecto → **SQL Editor** → **New query**, pega `supabase/schema.sql` y pulsa **Run**.
2. Edita los correos en `supabase/equipo.sql`, pégalo en otra query y pulsa **Run**.
3. **Authentication → Sign In / Providers → Email:** desactiva **"Allow new users to sign up"** (solo tú das de alta)
   y desactiva **"Confirm email"**.
4. **Authentication → Users → Add user → Create new user**, una vez por persona: el **mismo correo** que en
   `equipo.sql` y una contraseña temporal (márcalo como *Auto Confirm User*). Pásale a cada quien su contraseña.
5. La primera vez que cada persona entra, la app le **obliga a cambiar la contraseña temporal** (mínimo 8
   caracteres, escrita dos veces) antes de dejarla pasar. Si alguien la olvida: ponle otra temporal en
   Authentication → Users y corre `update personas set debe_cambiar_password = true where nombre = 'LUIS';`

**Equipo actual:** PEPE (supervisor, Josu), LUIS, DANIELA, MARCE y MAYRA.

### 2. Conectar la app
`config.js` ya apunta al proyecto **pendientes-gdl** (`https://rkpwffeeidwwhfplwirj.supabase.co`).
Si algún día cambia de proyecto, en **Project Settings → API** (o el botón **Connect**) copia:
- **Project URL** → `SUPABASE_URL` en `config.js`
- **anon / publishable key** → `SUPABASE_ANON_KEY` en `config.js`

La clave *anon* es pública por diseño (la seguridad está en las reglas de `schema.sql`).
**Nunca** pongas la clave `service_role` en este archivo.

### 3. Publicar (GitHub Pages)
Repositorio → **Settings → Pages → Deploy from a branch → `main` / root**. La app queda en
`https://TU-USUARIO.github.io/NOMBRE-DEL-REPO/`.

En el celular: abrir el enlace → compartir → **Agregar a pantalla de inicio**.

## Reglas que se cumplen en el servidor
- La fecha de terminado y de último movimiento las pone el servidor (no se pueden adelantar).
- Solo cuenta **1 avance por día** por pendiente.
- La fecha compromiso solo cambia con la regla: 1er cambio se aplica y avisa; desde el 2º requiere aprobación.
  El supervisor la mueve sin costo.
- Cada quien modifica solo sus pendientes; el supervisor, todos. Solo el supervisor borra o reabre.
- Personas que no estén en la tabla `personas` no ven nada.

## Pendiente (siguientes etapas)
- Alertas diarias por WhatsApp (GitHub Actions + API de WhatsApp Business).
- Importar los pendientes abiertos del Excel.
