/* =====================================================================
   Pendientes GDL — app
   ===================================================================== */
(() => {
'use strict';

const CFG = window.CONFIG || {};
const PTS = Object.assign({ aTiempo: 10, porDiaAntes: 2, maxDiasAntes: 5, tarde: 5, porDiaVencido: 2, avance: 1, cambioFecha: 3 }, CFG.PUNTOS);
const REGLAS = Object.assign({ diasSinMovimiento: 3, diasAbierto: 5, furiasParaPersonaje: 3 }, CFG.REGLAS);
const ZONA = CFG.ZONA || 'America/Mexico_City';
const MODO_DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;
// iPhone / iPad (el iPad moderno se presenta como Mac, pero tiene pantalla táctil)
const ES_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const IMPORTANCIAS = ['ALEGRIA', 'ANSIEDAD', 'FURIA'];
const NOMBRE_IMP = { ALEGRIA: 'Alegría', ANSIEDAD: 'Ansiedad', FURIA: 'Furia' };
const NIVELES = [
  { min: -Infinity, n: '🥶 Números rojos' }, { min: 0, n: '🥉 Bronce' }, { min: 30, n: '🥈 Plata' },
  { min: 60, n: '🥇 Oro' }, { min: 100, n: '💎 Diamante' },
];

/* ---------- Fechas (todas como 'YYYY-MM-DD' en la zona del equipo) ---------- */
const hoyISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const aFecha = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)); };
const sumarDias = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diasEntre = (a, b) => Math.round((aFecha(b) - aFecha(a)) / 86400000); // b - a
let HOY = hoyISO();
const diasDesde = (s) => diasEntre(s, HOY);
const corta = (s) => aFecha(s).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const larga = (s) => aFecha(s).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const $ = (id) => document.getElementById(id);
const bonito = (n) => (n ? n[0] + n.slice(1).toLowerCase() : '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* =====================================================================
   Datos: Supabase o demo (misma interfaz)
   ===================================================================== */
function crearSupabase() {
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    demo: false,
    async sesionEmail() { const { data } = await sb.auth.getSession(); return data.session?.user?.email || null; },
    async entrar(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
    async salir() { await sb.auth.signOut(); },
    async cambiarPassword(password) {
      ok(await sb.auth.updateUser({ password }));
      ok(await sb.rpc('password_cambiado'));
    },
    async cargar() {
      const [p, t, c] = await Promise.all([
        sb.from('personas').select('id,nombre,email,telefono,rol,activo,debe_cambiar_password,puede_asignar').eq('activo', true).order('nombre'),
        sb.from('tareas').select('*').order('id'),
        sb.from('cambios_fecha').select('*').order('id'),
      ]);
      return { personas: ok(p), tareas: ok(t), cambios: ok(c) };
    },
    async crear(row) { ok(await sb.from('tareas').insert(row)); },
    async actualizar(id, campos) { return ok(await sb.from('tareas').update(campos).eq('id', id).select().single()); },
    async pedirCambio(id, nueva, motivo) { return ok(await sb.rpc('pedir_cambio_fecha', { p_tarea: id, p_nueva: nueva, p_motivo: motivo })); },
    async resolverCambio(id, aprobar) { ok(await sb.rpc('resolver_cambio', { p_cambio: id, p_aprobar: aprobar })); },
    async guardarTelefono(id, tel) { return ok(await sb.rpc('guardar_telefono', { p_persona: id, p_telefono: tel })); },
  };
}

// Demo en memoria: imita las mismas reglas que el servidor
function crearDemo() {
  // Equipo real: PEPE (Josu) es el supervisor; el resto es el equipo
  const nombres = ['LUIS', 'DANIELA', 'MARCE', 'MAYRA'];
  const ps = nombres.map((n, i) => ({ id: 'p' + i, nombre: n, email: n.toLowerCase() + '@demo', rol: 'equipo', activo: true, debe_cambiar_password: false }));
  ps.push({ id: 'sup', nombre: 'PEPE', email: 'pepe@demo', rol: 'supervisor', activo: true, debe_cambiar_password: false });
  ps.find((p) => p.nombre === 'MAYRA').puede_asignar = true;
  // ?como=mayra (u otro nombre) entra al demo como esa persona
  const comoDemo = (new URLSearchParams(location.search).get('como') || 'pepe').toLowerCase() + '@demo';
  // ?primeravez en la URL simula el primer ingreso (pide cambiar contraseña)
  if (new URLSearchParams(location.search).has('primeravez')) ps.find((p) => p.id === 'sup').debe_cambiar_password = true;
  const pid = (n) => ps.find((p) => p.nombre === n).id;
  const h = (n) => sumarDias(HOY, -n);
  let seq = 0, cseq = 0;
  const ts = [], cs = [];
  const T = (persona, cliente, actividad, imp, ingreso, compromiso, actualizado, nota = '', terminado = false) =>
    ts.push({ id: ++seq, persona_id: pid(persona), cliente, actividad, importancia: imp, nota, ingreso: h(ingreso),
      compromiso: h(compromiso), actualizado: h(actualizado), terminado, terminado_en: terminado ? h(actualizado) : null,
      avances: 0, ultimo_avance: null });
  T('MARCE', 'Industrias Alfa', 'Cotizar sillas sala de juntas', 'ANSIEDAD', 8, 1, 6, 'Esperando medidas');
  T('MARCE', 'Grupo Delta', 'Enviar planos de distribución', 'ALEGRIA', 2, -5, 1);
  T('PEPE', 'Industrias Alfa', 'Revisar propuesta comercial', 'ANSIEDAD', 4, -2, 1);
  T('PEPE', 'Logística Vega', 'Junta de arranque de proyecto', 'ALEGRIA', 2, -6, 2);
  T('MARCE', 'Tecno Sur', 'Seguimiento a orden de compra', 'FURIA', 12, 4, 9, 'Cliente molesto');
  T('DANIELA', 'Manufacturas Orión', 'Agendar visita a planta', 'ALEGRIA', 3, -3, 0);
  T('DANIELA', 'Logística Vega', 'Factura del pedido', 'ANSIEDAD', 6, 0, 2);
  T('DANIELA', 'Electro Nova', 'Cotización actualizada', 'FURIA', 4, -1, 1);
  T('LUIS', 'Grupo Delta', 'Coordinar instalación', 'FURIA', 9, 2, 5, 'Falta confirmar fecha');
  T('LUIS', 'Industrias Alfa', 'Presentación de producto', 'FURIA', 7, -2, 7);
  T('LUIS', 'Tecno Sur', 'Refacturar servicio', 'ALEGRIA', 1, -7, 0);
  T('LUIS', 'Electro Nova', 'Licitación', 'FURIA', 15, 8, 10, 'De lado de Admin');
  T('MARCE', 'Logística Vega', 'Muestras de tapiz', 'ALEGRIA', 2, -4, 2);
  T('MARCE', 'Manufacturas Orión', 'Revisión de garantía', 'ANSIEDAD', 11, 3, 4);
  T('MAYRA', 'Electro Nova', 'Llamada de seguimiento', 'ALEGRIA', 1, -2, 1);
  T('MAYRA', 'Industrias Alfa', 'RFP nuevo edificio', 'FURIA', 6, 1, 3);
  T('MAYRA', 'Grupo Delta', 'Cursos pendientes', 'ALEGRIA', 20, -10, 14);
  T('MAYRA', 'Tecno Sur', 'Colocar desarmado', 'ANSIEDAD', 5, -1, 5);
  T('LUIS', 'Manufacturas Orión', 'Visita Tijuana', 'ALEGRIA', 3, -6, 0);
  T('LUIS', 'Grupo Delta', 'Mejora de presentación', 'ALEGRIA', 14, 9, 9, '', true);
  T('DANIELA', 'Tecno Sur', 'Gastos de viaje', 'ANSIEDAD', 10, 6, 6, '', true);
  T('MARCE', 'Grupo Delta', 'Muestrario de telas', 'ALEGRIA', 15, 5, 8, '', true);
  T('MARCE', 'Tecno Sur', 'Cotización de sillas', 'ANSIEDAD', 12, 3, 6, '', true);
  T('DANIELA', 'Industrias Alfa', 'Plano de oficina', 'FURIA', 12, 2, 6, '', true);
  T('DANIELA', 'Electro Nova', 'Visita a sitio', 'ANSIEDAD', 9, 1, 3, '', true);
  T('DANIELA', 'Grupo Delta', 'Envío de muestras', 'ALEGRIA', 8, 0, 5, '', true);
  T('LUIS', 'Electro Nova', 'Factura del pedido', 'ANSIEDAD', 10, 7, 5, '', true);
  T('MARCE', 'Tecno Sur', 'Cotización actualizada', 'FURIA', 9, 2, 4, '', true);
  T('MARCE', 'Logística Vega', 'Llamada de seguimiento', 'ALEGRIA', 6, 1, 2, '', true);
  T('MAYRA', 'Manufacturas Orión', 'Presentación', 'ANSIEDAD', 10, 3, 3, '', true);
  T('MAYRA', 'Grupo Delta', 'Colocar pedido', 'ALEGRIA', 7, 2, 3, '', true);
  T('DANIELA', 'Electro Nova', 'Visita CDMX', 'ANSIEDAD', 11, 4, 2, '', true);
  const C = (persona, actividad, lista) => {
    const t = ts.find((x) => x.persona_id === pid(persona) && x.actividad === actividad);
    lista.forEach((c) => cs.push({ id: ++cseq, tarea_id: t.id, de: h(c[0]), a: h(c[1]), motivo: c[2], fecha: h(c[3]), estado: c[4] }));
  };
  C('LUIS', 'Coordinar instalación', [[5, 2, 'El cliente pidió reprogramar', 4, 'aplicado']]);
  C('MARCE', 'Cotizar sillas sala de juntas', [[4, 1, 'Esperando medidas', 5, 'aplicado'], [1, -3, 'El cliente no ha enviado las medidas', 0, 'pendiente']]);
  C('MAYRA', 'RFP nuevo edificio', [[3, 1, 'Faltaba información de compras', 1, 'aplicado']]);

  const clon = (x) => JSON.parse(JSON.stringify(x));
  return {
    demo: true,
    async sesionEmail() { return comoDemo; },
    async entrar() {}, async salir() {},
    async cambiarPassword() { ps.find((p) => p.email === comoDemo).debe_cambiar_password = false; },
    async cargar() { return clon({ personas: ps, tareas: ts, cambios: cs }); },
    async crear(row) {
      ts.push({ ...row, nota: row.nota || '', id: ++seq, ingreso: HOY, actualizado: HOY, terminado: false, terminado_en: null, avances: 0, ultimo_avance: null });
    },
    async actualizar(id, campos) {
      const t = ts.find((x) => x.id === id);
      const c = { ...campos };
      if ('avances' in c) {
        if (c.avances > t.avances && t.ultimo_avance !== HOY) { c.avances = t.avances + 1; c.ultimo_avance = HOY; }
        else c.avances = t.avances;
      }
      if (c.terminado && !t.terminado) c.terminado_en = HOY;
      Object.assign(t, c, { actualizado: HOY });
      return clon(t);
    },
    async pedirCambio(id, nueva, motivo, comoSupervisor) {
      const t = ts.find((x) => x.id === id);
      if (nueva === t.compromiso) return 'sin_cambio';
      if (comoSupervisor) {
        t.compromiso = nueva; t.actualizado = HOY;
        cs.filter((c) => c.tarea_id === id && c.estado === 'pendiente').forEach((c) => { c.estado = 'aprobado'; });
        return 'supervisor';
      }
      if (!motivo.trim()) throw new Error('Escribe el motivo del cambio');
      if (cs.some((c) => c.tarea_id === id && c.estado === 'pendiente')) throw new Error('Ya hay un cambio de fecha esperando aprobación');
      const primero = !cs.some((c) => c.tarea_id === id);
      cs.push({ id: ++cseq, tarea_id: id, de: t.compromiso, a: nueva, motivo: motivo.trim(), fecha: HOY, estado: primero ? 'aplicado' : 'pendiente' });
      if (primero) t.compromiso = nueva;
      t.actualizado = HOY;
      return primero ? 'aplicado' : 'pendiente';
    },
    async guardarTelefono(id, tel) {
      let d = String(tel || '').replace(/\D/g, '');
      if (d.length === 10) d = '52' + d;
      else if (d && !(d.length === 12 && d.startsWith('52'))) throw new Error('Celular inválido: escribe 10 dígitos (ej. 33 1234 5678)');
      ps.find((p) => p.id === id).telefono = d || null;
      return d || null;
    },
    async resolverCambio(id, aprobar) {
      const c = cs.find((x) => x.id === id);
      c.estado = aprobar ? 'aprobado' : 'rechazado';
      const t = ts.find((x) => x.id === c.tarea_id);
      if (aprobar) t.compromiso = c.a;
      t.actualizado = HOY;
    },
  };
}

const DB = MODO_DEMO ? crearDemo() : crearSupabase();

/* =====================================================================
   Estado
   ===================================================================== */
let personas = [];          // filas de personas
let tareas = [];            // modelo de la app
let yo = null;              // persona con sesión
let vista = 'SUP';          // 'SUP' o nombre de persona
let filtro = { tipo: 'todos', persona: null };
let filtroUsr = null;

const esSupervisor = () => yo?.rol === 'supervisor';
// Asignar pendientes a otros, ver el tablero y los recordatorios: supervisor o quien tenga puede_asignar (Mayra)
const puedeAsignar = () => esSupervisor() || !!yo?.puede_asignar;
// Editar pendientes de otros sigue siendo solo del supervisor (igual que en Supabase)
const puedeEditar = (t) => esSupervisor() || t.persona === yo?.nombre;
// En la app real el servidor trata al supervisor como supervisor en cualquier vista; en demo, solo en el tablero
const actuoComoSupervisor = () => esSupervisor() && (DB.demo ? vista === 'SUP' : true);
// Todos los activos tienen pendientes, puntos y ranking (el supervisor también, como uno más)
const equipo = () => personas.map((p) => p.nombre);

function armar({ personas: ps, tareas: ts, cambios: cs }) {
  personas = ps;
  const porId = Object.fromEntries(ps.map((p) => [p.id, p]));
  tareas = ts.map((r) => ({
    id: r.id, personaId: r.persona_id, persona: porId[r.persona_id]?.nombre || '—',
    cliente: r.cliente, actividad: r.actividad, imp: r.importancia, nota: r.nota || '',
    ingreso: r.ingreso, compromiso: r.compromiso, actualizado: r.actualizado,
    terminado: r.terminado, terminadoEn: r.terminado_en, avances: r.avances || 0, ultimoAvance: r.ultimo_avance,
    cambios: cs.filter((c) => c.tarea_id === r.id).map((c) => ({ id: c.id, de: c.de, a: c.a, motivo: c.motivo, fecha: c.fecha, estado: c.estado })),
  }));
}

async function recargar() {
  HOY = hoyISO();
  armar(await DB.cargar());
  render();
}

/* =====================================================================
   Reglas del tablero y del juego
   ===================================================================== */
function estado(t) {
  const abierto = !t.terminado;
  return {
    abierto,
    vencido: abierto && diasDesde(t.compromiso) > 0,
    diasVencido: diasDesde(t.compromiso),
    furia: abierto && t.imp === 'FURIA',
    quieto: abierto && diasDesde(t.actualizado) >= REGLAS.diasSinMovimiento,
    viejo: abierto && diasDesde(t.ingreso) > REGLAS.diasAbierto,
  };
}
const cambioPendiente = (t) => t.cambios.find((c) => c.estado === 'pendiente');

function puntosTarea(t) {
  let p = t.avances * PTS.avance - t.cambios.length * PTS.cambioFecha;
  if (t.terminado) {
    const antes = diasEntre(t.terminadoEn, t.compromiso);
    p += antes >= 0 ? PTS.aTiempo + PTS.porDiaAntes * Math.min(antes, PTS.maxDiasAntes)
                    : PTS.tarde - PTS.porDiaVencido * (-antes);
  } else {
    const venc = diasDesde(t.compromiso);
    if (venc > 0) p -= PTS.porDiaVencido * venc;
  }
  return p;
}
function valorHoy(t) {
  const antes = -diasDesde(t.compromiso);
  return antes >= 0 ? PTS.aTiempo + PTS.porDiaAntes * Math.min(antes, PTS.maxDiasAntes)
                    : PTS.tarde - PTS.porDiaVencido * (-antes);
}
const puntosPersona = (p) => tareas.filter((t) => t.persona === p).reduce((s, t) => s + puntosTarea(t), 0);
const ranking = () => equipo().map((p) => ({ p, pts: puntosPersona(p) })).sort((a, b) => b.pts - a.pts);

function nivel(pts) {
  let i = NIVELES.length - 1;
  while (pts < NIVELES[i].min) i--;
  const sig = NIVELES[i + 1];
  let pct = 100;
  if (sig && i === 0) pct = Math.max(4, 100 + pts * 3);
  else if (sig) pct = Math.max(4, (pts - NIVELES[i].min) / (sig.min - NIVELES[i].min) * 100);
  return { nombre: NIVELES[i].n, sig, pct };
}
function insignias(p) {
  const mias = tareas.filter((t) => t.persona === p);
  const term = mias.filter((t) => t.terminado);
  const antes = term.filter((t) => diasEntre(t.terminadoEn, t.compromiso) > 0).length;
  const furias = term.filter((t) => t.imp === 'FURIA').length;
  const vencidas = mias.filter((t) => !t.terminado && diasDesde(t.compromiso) > 0).length;
  return [
    { e: '⚡', n: 'Madrugador', d: '3 terminadas antes de tiempo', ok: antes >= 3 },
    { e: '🧯', n: 'Apagafuegos', d: '2 Furias terminadas', ok: furias >= 2 },
    { e: '✅', n: 'Al corriente', d: 'Cero vencidos', ok: vencidas === 0 },
  ];
}

/* =====================================================================
   Acciones (guardan y recargan)
   ===================================================================== */
async function accion(fn) {
  $('cargando').hidden = false;
  try { await fn(); }
  catch (e) { toast('Ups', e.message || String(e), false); }
  finally { $('cargando').hidden = true; await recargar().catch(() => {}); }
}

function terminar(t) {
  accion(async () => {
    await DB.actualizar(t.id, { terminado: true });
    const antes = diasEntre(HOY, t.compromiso);
    const pts = antes >= 0 ? PTS.aTiempo + PTS.porDiaAntes * Math.min(antes, PTS.maxDiasAntes) : PTS.tarde - PTS.porDiaVencido * (-antes);
    let msg;
    if (antes > 0) msg = `¡${antes} día${antes === 1 ? '' : 's'} antes! Bonus de anticipación 🚀`;
    else if (antes === 0) msg = '¡Justo a tiempo! 👏';
    else msg = `Terminada con ${-antes} día${antes === -1 ? '' : 's'} de retraso. ¡Al menos ya salió! 💪`;
    toast(`${pts >= 0 ? '+' : ''}${pts} pts`, msg, pts >= 0);
    if (antes >= 0) confeti(antes > 0 ? 90 : 50);
  });
}

function cambiarImportancia(t) {
  const imp = IMPORTANCIAS[(IMPORTANCIAS.indexOf(t.imp) + 1) % 3];
  accion(() => DB.actualizar(t.id, { importancia: imp }));
}

function guardarAvance(t, { nota, imp, nueva, motivo }) {
  accion(async () => {
    const campos = { importancia: imp, avances: t.avances + 1 };
    if (nota) campos.nota = nota;
    const fila = await DB.actualizar(t.id, campos);
    const conto = fila.avances > t.avances;
    if (nueva && nueva !== t.compromiso) {
      const res = await DB.pedirCambio(t.id, nueva, motivo || '', actuoComoSupervisor());
      const extra = conto ? PTS.avance : 0;
      if (res === 'aplicado') toast(`${extra - PTS.cambioFecha} pts`, 'Fecha movida. Le avisamos a tu supervisor.', false);
      else if (res === 'pendiente') toast(`${extra - PTS.cambioFecha} pts`, 'Solicitud enviada. Tu supervisor debe aprobar la nueva fecha.', false);
      else toast('Fecha actualizada', 'Cambio hecho por el supervisor (sin costo).', true);
    } else if (conto) {
      toast(`+${PTS.avance} pt`, 'Avance registrado. ¡Sigue así!', true);
    } else {
      toast('Guardado', 'Hoy ya sumaste el punto de avance de este pendiente.', true);
    }
  });
}

function crearTarea(datos) {
  accion(async () => {
    await DB.crear(datos);
    toast('¡Listo!', 'Pendiente creado', true);
  });
}

function resolverCambio(t, c, aprobar) {
  accion(async () => {
    await DB.resolverCambio(c.id, aprobar);
    toast(aprobar ? 'Aprobado ✓' : 'Rechazado', `${bonito(t.persona)}: ${t.actividad}`, aprobar);
  });
}

/* =====================================================================
   Render
   ===================================================================== */
function render() {
  const esSup = vista === 'SUP';
  $('vistaSup').hidden = !esSup;
  $('vistaUsr').hidden = esSup;
  $('nuevoBtn').hidden = !esSup;
  $('fab').hidden = esSup;
  $('titulo').textContent = esSup ? 'Pendientes GDL' : 'Mis pendientes';
  $('hoy').textContent = 'Hoy: ' + larga(HOY);
  if (esSup) renderSup(); else renderUsuario(vista);
  pintarAnimo(esSup ? tareas : tareas.filter((t) => t.persona === vista), esSup);
}

/* ---------- Fondo según el ánimo de los pendientes ----------
   Un pendiente abierto "tiene tema" si ya pasó su fecha compromiso (aunque sea por 1 día) o le cambiaron la fecha.
   Furia: 40%+ de los abiertos con tema · Tristeza: 5+ con tema · Ansiedad: 1+ · Alegría: ninguno */
const ANIMOS = {
  ALEGRIA:  { emoji: '😊', nombre: 'Alegría' },
  ANSIEDAD: { emoji: '😬', nombre: 'Ansiedad' },
  TRISTEZA: { emoji: '😢', nombre: 'Tristeza' },
  FURIA:    { emoji: '😡', nombre: 'Furia' },
};
function animo(lista) {
  const abiertas = lista.filter((t) => !t.terminado);
  const conTema = abiertas.filter((t) => { const e = estado(t); return e.vencido || t.cambios.length > 0; }).length;
  if (abiertas.length && conTema / abiertas.length >= 0.4) return { k: 'FURIA', conTema, total: abiertas.length };
  if (conTema >= 5) return { k: 'TRISTEZA', conTema, total: abiertas.length };
  if (conTema >= 1) return { k: 'ANSIEDAD', conTema, total: abiertas.length };
  return { k: 'ALEGRIA', conTema, total: abiertas.length };
}
function pintarAnimo(lista, esEquipo) {
  const a = animo(lista);
  document.body.dataset.animo = a.k;
  const el = $('animo');
  el.hidden = false;
  el.textContent = `${ANIMOS[a.k].emoji} ${esEquipo ? 'Ánimo del equipo' : 'Ánimo'}: ${ANIMOS[a.k].nombre}` +
    (a.conTema ? ` · ${a.conTema} de ${a.total} pendientes retrasados o con cambio de fecha` : ' · todo al corriente');
}

/* ---------- Vista de usuario (celular) ---------- */
function textoFecha(t, e) {
  if (t.terminado) return { txt: `Terminado el ${corta(t.terminadoEn)}`, cls: '' };
  const d = e.diasVencido;
  if (d > 0) return { txt: `Venció hace ${d} día${d === 1 ? '' : 's'} (${corta(t.compromiso)})`, cls: 'rojo' };
  if (d === 0) return { txt: 'Vence hoy', cls: 'rojo' };
  if (d === -1) return { txt: 'Vence mañana', cls: 'ambar' };
  return { txt: `Vence en ${-d} días (${corta(t.compromiso)})`, cls: -d <= 3 ? 'ambar' : '' };
}

function renderUsuario(p) {
  const mias = tareas.filter((t) => t.persona === p).map((t) => ({ t, e: estado(t) }));
  const abiertas = mias.filter((x) => x.e.abierto);
  const FILTROS = [
    { id: 'vencido', l: 'Vencidos', cls: 'rojo', test: (e) => e.vencido || (e.abierto && e.diasVencido === 0) },
    { id: 'furia', l: 'Furia', cls: 'rojo', test: (e) => e.furia },
    { id: 'quieto', l: 'Sin mover', cls: 'ambar', test: (e) => e.quieto },
    { id: 'todos', l: 'Todos', cls: '', test: (e) => e.abierto },
  ];
  const pts = puntosPersona(p), nv = nivel(pts);
  const rk = ranking();
  const pos = rk.findIndex((x) => x.p === p) + 1;
  const nFurias = abiertas.filter((x) => x.t.imp === 'FURIA').length;
  const c = $('vistaUsr');
  c.innerHTML = `
    <div class="usr-hola">Hola ${esc(bonito(p))} 👋</div>
    <div class="usr-sub">Tienes ${abiertas.length} pendiente${abiertas.length === 1 ? '' : 's'} abierto${abiertas.length === 1 ? '' : 's'}${pos ? ` · vas #${pos} del equipo` : ''}</div>
    <div class="marcador">
      <div class="fila1"><div class="pts">${pts} <small>puntos</small></div><div class="nivel">${nv.nombre}</div></div>
      <div class="barra"><div style="width:${nv.pct}%"></div></div>
      <div class="prox">${nv.sig ? `Te faltan ${nv.sig.min - pts} pts para ${nv.sig.n}` : '¡Nivel máximo! 🔥'}</div>
      <div class="insignias">${insignias(p).map((i) => `<span class="insignia ${i.ok ? '' : 'off'}" title="${esc(i.d)}">${i.e} ${i.n}</span>`).join('')}</div>
    </div>
    ${nFurias >= REGLAS.furiasParaPersonaje ? `<button class="furia-aviso" id="verFuria">😡 Tienes ${nFurias} pendientes en FURIA · toca para verlos</button>` : ''}
    <div class="usr-res">${FILTROS.map((f) => `<button data-f="${f.id}" class="${f.cls}${filtroUsr === f.id ? ' activo' : ''}">
      <div class="n">${mias.filter((x) => f.test(x.e)).length}</div><div class="l">${f.l}</div></button>`).join('')}</div>
    <div id="usrLista"></div>`;
  c.querySelectorAll('.usr-res button').forEach((b) => (b.onclick = () => {
    filtroUsr = filtroUsr === b.dataset.f || b.dataset.f === 'todos' ? null : b.dataset.f;
    render();
  }));

  const lista = c.querySelector('#usrLista');
  const orden = (a, b) => IMPORTANCIAS.indexOf(b.t.imp) - IMPORTANCIAS.indexOf(a.t.imp) || a.t.compromiso.localeCompare(b.t.compromiso);
  let grupos;
  if (filtroUsr) {
    const f = FILTROS.find((x) => x.id === filtroUsr);
    grupos = [[f.l, abiertas.filter((x) => f.test(x.e)).sort(orden)]];
  } else {
    grupos = [
      ['🔴 Atender hoy', abiertas.filter((x) => x.e.diasVencido >= 0).sort(orden)],
      ['📅 Próximos 7 días', abiertas.filter((x) => x.e.diasVencido < 0 && x.e.diasVencido >= -7).sort(orden)],
      ['Más adelante', abiertas.filter((x) => x.e.diasVencido < -7).sort(orden)],
    ];
  }
  for (const [titulo, items] of grupos) {
    if (!items.length) continue;
    const hd = document.createElement('div');
    hd.className = 'seccion';
    hd.innerHTML = `<span>${titulo}</span><span>${items.length}</span>`;
    lista.appendChild(hd);
    items.forEach((x) => lista.appendChild(tarjetaUsuario(x)));
  }
  if (!lista.children.length) lista.innerHTML = '<div class="vacio">Nada por aquí 🎉</div>';

  const term = mias.filter((x) => !x.e.abierto).sort((a, b) => (b.t.terminadoEn || '').localeCompare(a.t.terminadoEn || ''));
  if (term.length && !filtroUsr) {
    const det = document.createElement('details');
    det.className = 'term';
    det.innerHTML = `<summary class="seccion"><span>✓ Terminados (${term.length}) ▾</span></summary>`;
    term.slice(0, 30).forEach((x) => det.appendChild(tarjetaUsuario(x)));
    lista.appendChild(det);
  }

  const rkDiv = document.createElement('div');
  rkDiv.innerHTML = `<div class="seccion"><span>🏆 Ranking del equipo</span></div><div class="card" style="padding:6px 10px"><ul class="ranking"></ul></div>
    <div class="sub" style="margin:4px 2px 80px">${textoReglas()}</div>`;
  renderRanking(rkDiv.querySelector('ul'), p);
  lista.appendChild(rkDiv);

  const vf = c.querySelector('#verFuria');
  if (vf) vf.onclick = () => mostrarFuria(p, abiertas.filter((x) => x.t.imp === 'FURIA').map((x) => x.t));
  revisarFuria(p);
}

function tarjetaUsuario({ t, e }) {
  const d = document.createElement('div');
  d.className = `ucard ${t.imp}` + (t.terminado ? ' terminada' : '');
  const f = textoFecha(t, e);
  const quieto = e.quieto ? ` · 💤 ${diasDesde(t.actualizado)} días sin avance` : '';
  const pt = puntosTarea(t), vh = valorHoy(t);
  const premio = t.terminado
    ? `<div class="u-premio ${pt < 0 ? 'menos' : ''}">${pt >= 0 ? '🏆 Ganaste +' : '💸 '}${pt} pts</div>`
    : e.vencido
      ? `<div class="u-premio menos">💸 Pierdes ${PTS.porDiaVencido} pts por cada día · hoy aún vale ${vh >= 0 ? '+' : ''}${vh}</div>`
      : `<div class="u-premio">🏆 Termínalo hoy y ganas +${vh} pts</div>`;
  const pend = cambioPendiente(t);
  d.innerHTML = `
    <div class="u-top">
      <div><div class="u-act">${esc(t.actividad)}</div><div class="u-cli">${esc(t.cliente)}</div></div>
      <span class="pill ${t.imp}" style="cursor:default">${NOMBRE_IMP[t.imp].toUpperCase()}</span>
    </div>
    <div class="u-fecha ${f.cls}">${f.txt}<span style="color:var(--ansiedad)">${quieto}</span></div>
    ${premio}
    ${pend ? `<div class="u-pend">⏳ Pediste mover la fecha al ${corta(pend.a)} · esperando aprobación</div>` : ''}
    ${t.nota ? `<div class="u-nota">📝 ${esc(t.nota)} · ${corta(t.actualizado)}</div>` : ''}
    ${t.terminado ? '' : '<div class="u-acc"><button data-a="avance">✏️ Avance</button><button class="ok" data-a="terminar">✓ Terminé</button></div>'}`;
  d.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => (b.dataset.a === 'terminar' ? terminar(t) : abrirAvance(t))));
  return d;
}

function renderRanking(ul, yoNombre) {
  const medalla = ['🥇', '🥈', '🥉'];
  ul.innerHTML = ranking().map((r, i) => `<li class="${r.p === yoNombre ? 'yo' : ''}">
    <span class="pos">${medalla[i] || i + 1}</span><span class="nom">${esc(bonito(r.p))}${r.p === yoNombre ? ' (tú)' : ''}</span>
    <span class="p ${r.pts < 0 ? 'neg' : ''}">${r.pts} pts</span></li>`).join('');
}

const textoReglas = () => `Terminar a tiempo: +${PTS.aTiempo} y +${PTS.porDiaAntes} por cada día de anticipación (hasta ${PTS.maxDiasAntes}) ·
  Terminar tarde: +${PTS.tarde} −${PTS.porDiaVencido} por día de retraso · Vencido abierto: −${PTS.porDiaVencido} por día ·
  Avance: +${PTS.avance} (1 por día por pendiente) · Mover una fecha: −${PTS.cambioFecha} (desde el 2º cambio requiere aprobación) ·
  "Sin movimiento" = ${REGLAS.diasSinMovimiento}+ días sin cambios · "Abierto mucho tiempo" = más de ${REGLAS.diasAbierto} días.`;

/* ---------- Tablero del supervisor ---------- */
const CATEGORIAS = [
  { id: 'todos', cls: 'k-todos', test: (e) => e.abierto, label: () => 'Pendientes abiertos' },
  { id: 'vencido', cls: 'k-venc', test: (e) => e.vencido, label: () => 'Vencidos' },
  { id: 'furia', cls: 'k-furia', test: (e) => e.furia, label: () => 'En Furia' },
  { id: 'quieto', cls: 'k-quieto', test: (e) => e.quieto, label: () => `Sin movimiento (${REGLAS.diasSinMovimiento}+ días)` },
  { id: 'viejo', cls: 'k-viejo', test: (e) => e.viejo, label: () => `Abiertos más de ${REGLAS.diasAbierto} días` },
];

function renderSup() {
  const conEstado = tareas.map((t) => ({ t, e: estado(t) }));

  const kpis = $('kpis');
  kpis.innerHTML = '';
  for (const c of CATEGORIAS) {
    const total = conEstado.filter((x) => c.test(x.e) && (!filtro.persona || x.t.persona === filtro.persona)).length;
    const b = document.createElement('button');
    b.className = `kpi ${c.cls}` + (filtro.tipo === c.id ? ' activo' : '');
    b.innerHTML = `<div class="n">${total}</div><div class="l">${c.label()}</div>`;
    b.onclick = () => { filtro.tipo = c.id; render(); };
    kpis.appendChild(b);
  }

  const celda = (v, cls) => `<td class="num ${v ? cls : 'cero'}">${v}</td>`;
  let html = `<thead><tr><th>Persona</th><th class="num">Abiertos</th><th class="num">Vencidos</th><th class="num">Furia</th><th class="num">Sin mov.</th><th class="num">+${REGLAS.diasAbierto} días</th><th class="num">Puntos</th></tr></thead><tbody>`;
  for (const p of equipo()) {
    const mias = conEstado.filter((x) => x.t.persona === p);
    const cnt = (k) => mias.filter((x) => x.e[k]).length;
    const pts = puntosPersona(p);
    html += `<tr class="persona${filtro.persona === p ? ' activo' : ''}" data-p="${esc(p)}"><td>${esc(p)}${cnt('furia') >= REGLAS.furiasParaPersonaje ? ' 😡' : ''}</td>
      ${celda(cnt('abierto'), '')}${celda(cnt('vencido'), 'rojo')}${celda(cnt('furia'), 'rojo')}${celda(cnt('quieto'), 'ambar')}${celda(cnt('viejo'), 'ambar')}
      <td class="num ${pts < 0 ? 'rojo' : ''}" style="font-weight:700">${pts}</td></tr>`;
  }
  const tabla = $('tablaPersonas');
  tabla.innerHTML = html + '</tbody>';
  tabla.querySelectorAll('tr.persona').forEach((tr) => (tr.onclick = () => {
    filtro.persona = filtro.persona === tr.dataset.p ? null : tr.dataset.p;
    render();
  }));

  const cat = CATEGORIAS.find((c) => c.id === filtro.tipo);
  $('tituloLista').textContent = cat.id === 'todos' ? 'Pendientes' : cat.label();
  const chips = $('chips');
  chips.innerHTML = '';
  if (filtro.persona) {
    const s = document.createElement('span');
    s.className = 'chip';
    s.innerHTML = `${esc(filtro.persona)} <button aria-label="Quitar filtro">×</button>`;
    s.querySelector('button').onclick = () => { filtro.persona = null; render(); };
    chips.appendChild(s);
  }
  const incluirTerminados = $('verTerminados').value === 'todos';
  const visibles = conEstado
    .filter((x) => (filtro.persona ? x.t.persona === filtro.persona : true))
    .filter((x) => (cat.id === 'todos' ? x.e.abierto || incluirTerminados : cat.test(x.e)))
    .sort((a, b) => a.t.terminado - b.t.terminado
      || IMPORTANCIAS.indexOf(b.t.imp) - IMPORTANCIAS.indexOf(a.t.imp)
      || a.t.compromiso.localeCompare(b.t.compromiso));

  const lista = $('lista');
  lista.innerHTML = visibles.length ? '' : '<div class="vacio">Nada en esta categoría 🎉</div>';
  for (const { t, e } of visibles) {
    const d = document.createElement('div');
    d.className = `tarea ${t.imp}` + (t.terminado ? ' terminada' : '');
    const badges = [];
    if (t.terminado) badges.push('<span class="b">Terminado</span>');
    if (e.vencido) badges.push(`<span class="b venc">Vencido hace ${e.diasVencido} día${e.diasVencido === 1 ? '' : 's'}</span>`);
    else if (e.abierto && e.diasVencido === 0) badges.push('<span class="b venc">Vence hoy</span>');
    if (e.quieto) badges.push(`<span class="b quieto">Sin movimiento ${diasDesde(t.actualizado)} días</span>`);
    if (e.viejo) badges.push(`<span class="b viejo">Abierto ${diasDesde(t.ingreso)} días</span>`);
    if (cambioPendiente(t)) badges.push('<span class="b" style="background:var(--accent-soft);color:var(--accent)">Cambio de fecha por aprobar</span>');
    d.innerHTML = `
      <div class="t-top">
        <div>
          <div class="t-act">${esc(t.actividad)}</div>
          <div class="t-meta">${esc(t.persona)} · ${esc(t.cliente)} · Ingreso ${corta(t.ingreso)} · Compromiso ${corta(t.compromiso)}${t.nota ? ` · "${esc(t.nota)}"` : ''}</div>
        </div>
        <button class="pill ${t.imp}" title="Cambiar importancia" ${t.terminado || !puedeEditar(t) ? 'disabled' : ''}>${NOMBRE_IMP[t.imp].toUpperCase()}</button>
      </div>
      <div class="badges">${badges.join('')}</div>
      ${t.terminado || !puedeEditar(t) ? '' : `<div class="t-acc">
        <button class="btn sec sm" data-a="avance">Registrar avance</button>
        <button class="btn sec sm" data-a="terminar">✓ Terminar</button>
      </div>`}`;
    if (puedeEditar(t)) d.querySelector('.pill').onclick = () => cambiarImportancia(t);
    d.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => (b.dataset.a === 'avance' ? abrirAvance(t) : terminar(t))));
    lista.appendChild(d);
  }

  renderAvisos();
  renderRanking($('rankingSup'), null);
  renderAlertas(conEstado);
  renderCelulares();
  $('reglasTxt').textContent = textoReglas();
}

function todosLosCambios() {
  return tareas.flatMap((t) => t.cambios.map((c, i) => ({ t, c, n: i + 1 })))
    .sort((a, b) => (a.c.estado === 'pendiente' ? 0 : 1) - (b.c.estado === 'pendiente' ? 0 : 1) || b.c.fecha.localeCompare(a.c.fecha) || b.c.id - a.c.id);
}

function renderAvisos() {
  const ul = $('avisos');
  const items = todosLosCambios().slice(0, 25);
  const pend = todosLosCambios().filter((x) => x.c.estado === 'pendiente').length;
  $('cuentaAvisos').innerHTML = pend ? `<span class="cuenta">${pend} por aprobar</span>` : '';
  ul.innerHTML = items.length ? '' : '<li class="mot">Nadie ha movido fechas.</li>';
  const TAG = { pendiente: ['pend', 'Por aprobar'], aplicado: ['info', 'Aviso'], aprobado: ['ok', 'Aprobado'], rechazado: ['no', 'Rechazado'] };
  for (const { t, c, n } of items) {
    const li = document.createElement('li');
    const [cls, txt] = TAG[c.estado];
    li.innerHTML = `<div><span class="quien">${esc(bonito(t.persona))}</span> movió <b>${esc(t.actividad)}</b>
      de ${corta(c.de)} → ${corta(c.a)} <span class="tag ${cls}">${txt}</span></div>
      <div class="mot">${n}º cambio · ${corta(c.fecha)} · "${esc(c.motivo)}" · −${PTS.cambioFecha} pts</div>
      ${c.estado === 'pendiente' && esSupervisor() ? '<div class="acc"><button class="btn sm" data-ok="1">Aprobar</button><button class="btn sec sm" data-ok="0">Rechazar</button></div>' : ''}`;
    li.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => resolverCambio(t, c, b.dataset.ok === '1')));
    ul.appendChild(li);
  }
}

// Vista previa de las alertas diarias (etapa 2: se enviarán por WhatsApp)
function renderAlertas(conEstado) {
  const wa = $('wa');
  wa.innerHTML = '';
  const rk = ranking();
  // Recordatorios: abren Outlook web o WhatsApp de quien los usa, ya escritos; la app no envía nada sola
  const boton = (texto, href, pestanaNueva) => {
    const a = document.createElement('a');
    a.className = 'btn sm recordar';
    a.textContent = texto;
    a.href = href;
    if (pestanaNueva) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  };
  const msg = (para, txt, persona) => {
    const m = document.createElement('div');
    m.className = 'wa-msg';
    m.innerHTML = `<div class="wa-to">Para: ${esc(para)}</div>`;
    m.appendChild(document.createTextNode(txt));
    if (persona && puedeAsignar()) {
      const cuerpo = txt + '\n\nRevísalos en la app: ' + location.origin + location.pathname;
      const acc = document.createElement('div');
      acc.className = 'recordar-acc';
      if (persona.email) {
        // iPhone/iPad: abre la app de Outlook directo. Mac y otros: mailto, que abre la app de
        // correo predeterminada (Outlook, si está configurado como predeterminado).
        const q = 'to=' + encodeURIComponent(persona.email) +
          '&subject=' + encodeURIComponent(`Pendientes GDL: recordatorio para ${para}`) +
          '&body=' + encodeURIComponent(cuerpo);
        acc.appendChild(boton('✉️ Recordar por correo',
          ES_IOS ? 'ms-outlook://compose?' + q : `mailto:${encodeURIComponent(persona.email)}?` + q.replace(/^to=[^&]*&/, '')));
      }
      if (persona.telefono) {
        acc.appendChild(boton('💬 Recordar por WhatsApp', `https://wa.me/${persona.telefono}?text=${encodeURIComponent(cuerpo)}`, true));
      } else {
        const sin = document.createElement('span');
        sin.className = 'sin-cel';
        sin.textContent = esSupervisor() ? 'Sin celular: captúralo en "Celulares del equipo"' : 'Sin celular para WhatsApp';
        acc.appendChild(sin);
      }
      m.appendChild(acc);
    }
    wa.appendChild(m);
  };
  const hoyCambios = todosLosCambios().filter((x) => x.c.fecha === HOY || x.c.estado === 'pendiente');
  if (hoyCambios.length) {
    msg('Supervisor', '📅 Cambios de fecha:\n' + hoyCambios.map(({ t, c }) =>
      `  • ${bonito(t.persona)}: ${t.actividad} → ${corta(c.a)}${{ pendiente: ' ⏳ POR APROBAR', aplicado: ' (aviso)', aprobado: ' ✓ aprobado', rechazado: ' ✗ rechazado' }[c.estado]}\n    "${c.motivo}"`).join('\n'));
  }
  for (const p of equipo()) {
    const mias = conEstado.filter((x) => x.t.persona === p && x.e.abierto);
    const venc = mias.filter((x) => x.e.vencido);
    const hoy = mias.filter((x) => x.e.diasVencido === 0);
    const furia = mias.filter((x) => x.e.furia);
    const quietos = mias.filter((x) => x.e.quieto);
    const movidos = mias.filter((x) => x.t.cambios.length > 0);
    if (!venc.length && !hoy.length && !furia.length && !quietos.length && !movidos.length) continue;
    const lineas = (arr, f) => arr.map((x) => `  • ${x.t.actividad} (${x.t.cliente})${f ? f(x) : ''}`).join('\n');
    let txt = `Hola ${bonito(p)} 👋 tus pendientes de hoy:\n`;
    if (venc.length) txt += `\n🔴 Vencidos (${venc.length})\n` + lineas(venc, (x) => ` – ${x.e.diasVencido} d`);
    if (hoy.length) txt += `\n⏰ Vencen hoy (${hoy.length})\n` + lineas(hoy);
    if (furia.length) txt += `\n😡 En Furia (${furia.length})\n` + lineas(furia);
    if (movidos.length) txt += `\n📅 Con cambio de fecha (${movidos.length})\n` + lineas(movidos, (x) => ` – compromiso ${corta(x.t.compromiso)}`);
    if (quietos.length) txt += `\n💤 Sin movimiento ${REGLAS.diasSinMovimiento}+ días (${quietos.length})\n` + lineas(quietos);
    if (furia.length >= REGLAS.furiasParaPersonaje) txt += `\n\n😡😡😡 ¡Ya juntaste ${furia.length} FURIAS! Atiéndelas hoy.`;
    txt += `\n\n⭐ Llevas ${puntosPersona(p)} pts · lugar #${rk.findIndex((x) => x.p === p) + 1} de ${rk.length}`;
    msg(bonito(p), txt, personas.find((x) => x.nombre === p));
  }
  if (!wa.children.length) wa.innerHTML = '<div class="wa-msg">Hoy nadie tiene alertas 🎉</div>';
}

// Captura de celulares (solo supervisor). Se guardan como 52 + 10 dígitos.
const celularBonito = (t) => (t ? `+52 ${t.slice(2, 4)} ${t.slice(4, 8)} ${t.slice(8)}` : '');
function renderCelulares() {
  const card = $('celCard');
  card.hidden = !esSupervisor();
  if (card.hidden) return;
  const ul = $('celulares');
  ul.innerHTML = '';
  for (const p of personas) {
    const li = document.createElement('li');
    li.innerHTML = `<label>${esc(bonito(p.nombre))}
        <input type="tel" inputmode="numeric" placeholder="10 dígitos, ej. 33 1234 5678" value="${esc(p.telefono ? p.telefono.slice(2) : '')}"></label>
      <button class="btn sec sm">Guardar</button>`;
    const inp = li.querySelector('input');
    li.querySelector('button').onclick = () => accion(async () => {
      const t = await DB.guardarTelefono(p.id, inp.value);
      toast('📱', t ? `${bonito(p.nombre)}: ${celularBonito(t)}` : `${bonito(p.nombre)}: sin celular`, true);
    });
    ul.appendChild(li);
  }
}

/* =====================================================================
   Efectos: toast, confeti, personaje de Furia
   ===================================================================== */
let toastTimer;
function toast(big, txt, positivo) {
  const el = $('toast');
  el.innerHTML = `<div class="big ${positivo ? 'mas' : 'menos'}">${esc(big)}</div><div>${esc(txt)}</div>`;
  el.classList.add('ver');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('ver'), 3400);
}
function confeti(n) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colores = ['#2f6fed', '#7b5cff', '#2e9e5b', '#f0b04a', '#e23b3b', '#00b8d9'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div');
    c.className = 'confeti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colores[i % colores.length];
    c.style.animationDuration = 1.6 + Math.random() * 1.6 + 's';
    c.style.animationDelay = Math.random() * 0.4 + 's';
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 3800);
  }
}

// Aparece al abrir la vista si hay N+ Furias (y otra vez si suben); se recuerda por persona y día
function revisarFuria(p) {
  const furias = tareas.filter((t) => t.persona === p && !t.terminado && t.imp === 'FURIA');
  const clave = `furia-${p}-${HOY}`;
  let visto = 0;
  try { visto = +sessionStorage.getItem(clave) || 0; } catch {}
  if (furias.length < REGLAS.furiasParaPersonaje || visto >= furias.length) return;
  try { sessionStorage.setItem(clave, furias.length); } catch {}
  mostrarFuria(p, furias);
}
function mostrarFuria(p, furias) {
  $('furiaTit').textContent = `¡${furias.length} pendientes en FURIA!`;
  $('furiaTxt').textContent = `${bonito(p)}, atiéndelos antes de que esto explote.`;
  $('furiaLista').innerHTML = furias.map((t) => `<li>${esc(t.actividad)} (${esc(t.cliente)})</li>`).join('');
  $('furiaOv').hidden = false;
}
$('furiaOk').onclick = () => { $('furiaOv').hidden = true; };

/* =====================================================================
   Diálogos
   ===================================================================== */
let tareaAv = null;
function abrirAvance(t) {
  tareaAv = t;
  $('avTitulo').textContent = t.actividad;
  $('avCliente').textContent = `${t.cliente} · ${bonito(t.persona)}`;
  $('avNota').value = '';
  $('avMotivo').value = '';
  const comp = $('avComp');
  comp.value = t.compromiso;
  const pend = cambioPendiente(t);
  comp.disabled = !!pend && !(actuoComoSupervisor());
  $('avImp').innerHTML = IMPORTANCIAS.map((i) =>
    `<label class="${i}"><input type="radio" name="avImp" value="${i}" ${t.imp === i ? 'checked' : ''}><span>${NOMBRE_IMP[i].toUpperCase()}</span></label>`).join('');
  avisoFecha();
  if (comp.disabled) {
    const av = $('avAviso');
    av.hidden = false;
    av.className = 'av-aviso';
    av.textContent = `⏳ Ya pediste cambiar la fecha al ${corta(pend.a)}. Espera la aprobación de tu supervisor.`;
  }
  $('dlgAv').showModal();
}

function avisoFecha() {
  const comp = $('avComp'), av = $('avAviso'), lbl = $('lblMotivo');
  const comoSup = actuoComoSupervisor();
  const cambia = !!tareaAv && !comp.disabled && comp.value && comp.value !== tareaAv.compromiso;
  const pideMotivo = cambia && !comoSup;
  lbl.hidden = !pideMotivo;
  $('avMotivo').required = pideMotivo;
  av.hidden = !cambia;
  if (!cambia) return;
  if (comoSup) { av.className = 'av-aviso'; av.textContent = 'Como supervisor, mover la fecha no cuesta puntos.'; return; }
  const n = tareaAv.cambios.length;
  if (n === 0) {
    av.className = 'av-aviso';
    av.textContent = `⚠️ Mover la fecha cuesta −${PTS.cambioFecha} pts y le avisa a tu supervisor.`;
  } else {
    av.className = 'av-aviso rojo';
    av.textContent = `🔒 Ya moviste esta fecha ${n} vez${n === 1 ? '' : 'es'}. Este cambio cuesta −${PTS.cambioFecha} pts y necesita aprobación de tu supervisor. Mientras, cuenta la fecha actual.`;
  }
}
$('avComp').addEventListener('input', avisoFecha);

$('dlgAv').addEventListener('close', () => {
  if ($('dlgAv').returnValue !== 'ok' || !tareaAv) { tareaAv = null; return; }
  const t = tareaAv;
  tareaAv = null;
  guardarAvance(t, {
    nota: $('avNota').value.trim(),
    imp: document.querySelector('input[name=avImp]:checked').value,
    nueva: $('avComp').disabled ? null : $('avComp').value,
    motivo: $('avMotivo').value.trim(),
  });
});

function abrirNuevo() {
  $('formNuevo').reset();
  $('fComp').value = sumarDias(HOY, 3);
  $('fComp').min = HOY;
  const opciones = puedeAsignar() ? equipo() : [yo.nombre];
  $('fPersona').innerHTML = opciones.map((p) => `<option>${esc(p)}</option>`).join('');
  const fijo = vista !== 'SUP' ? vista : filtro.persona;
  if (fijo && opciones.includes(fijo)) $('fPersona').value = fijo;
  $('lblPersona').hidden = vista !== 'SUP';
  $('dlg').showModal();
}
$('nuevoBtn').onclick = abrirNuevo;
$('fab').onclick = abrirNuevo;
$('dlg').addEventListener('close', () => {
  if ($('dlg').returnValue !== 'ok') return;
  const persona = personas.find((p) => p.nombre === $('fPersona').value);
  crearTarea({
    persona_id: persona.id, cliente: $('fCliente').value.trim(), actividad: $('fAct').value.trim(),
    importancia: $('fImp').value, compromiso: $('fComp').value, nota: $('fNota').value.trim(),
  });
});

$('verTerminados').onchange = render;

/* =====================================================================
   Inicio de sesión y arranque
   ===================================================================== */
function mostrarLogin(error) {
  $('app').hidden = true;
  $('login').hidden = false;
  $('lErr').hidden = !error;
  $('lErr').textContent = error || '';
}

$('formLogin').onsubmit = async (ev) => {
  ev.preventDefault();
  $('lBtn').disabled = true;
  try {
    await DB.entrar($('lEmail').value.trim(), $('lPass').value);
    await arrancar();
  } catch (e) {
    mostrarLogin(/invalid/i.test(e.message) ? 'Correo o contraseña incorrectos.' : e.message);
  } finally {
    $('lBtn').disabled = false;
  }
};

$('salirBtn').onclick = async () => { await DB.salir(); location.reload(); };

async function arrancar() {
  const email = await DB.sesionEmail();
  if (!email) return mostrarLogin();
  armar(await DB.cargar());
  yo = personas.find((p) => p.email.toLowerCase() === email.toLowerCase()) || null;
  if (!yo) {
    await DB.salir();
    return mostrarLogin('Tu correo no está dado de alta en el equipo. Pídele al supervisor que te agregue.');
  }
  $('login').hidden = true;
  if (yo.debe_cambiar_password) return mostrarCambioPass();
  entrarApp();
}

/* ---------- Primer ingreso: cambio de contraseña obligatorio ---------- */
function mostrarCambioPass(error) {
  $('app').hidden = true;
  $('login').hidden = true;
  $('cambiarPass').hidden = false;
  $('pTitulo').textContent = `Hola ${bonito(yo.nombre)}, crea tu contraseña`;
  $('pErr').hidden = !error;
  $('pErr').textContent = error || '';
}

function errorPassword(m) {
  if (/different from the old/i.test(m)) return 'La contraseña nueva debe ser distinta a la temporal.';
  if (/at least|too short|weak/i.test(m)) return 'La contraseña es muy débil o muy corta. Usa al menos 8 caracteres.';
  if (/session|jwt|not authenticated/i.test(m)) return 'Tu sesión expiró. Sal y vuelve a entrar con la contraseña temporal.';
  return 'No se pudo cambiar la contraseña: ' + m;
}

$('formPass').onsubmit = async (ev) => {
  ev.preventDefault();
  const nueva = $('pNueva').value, repite = $('pRepite').value;
  if (nueva.length < 8) return mostrarCambioPass('Mínimo 8 caracteres.');
  if (nueva !== repite) return mostrarCambioPass('Las dos contraseñas no coinciden.');
  $('pBtn').disabled = true;
  try {
    await DB.cambiarPassword(nueva);
    yo.debe_cambiar_password = false;
    $('formPass').reset();
    $('cambiarPass').hidden = true;
    entrarApp();
    toast('🔑', 'Contraseña guardada. ¡Bienvenido!', true);
  } catch (e) {
    mostrarCambioPass(errorPassword(e.message));
  } finally {
    $('pBtn').disabled = false;
  }
};

$('pSalir').onclick = async () => { await DB.salir(); location.reload(); };

let refrescoActivo = false;
function entrarApp() {
  $('app').hidden = false;
  $('demoBanner').hidden = !DB.demo;
  $('salirBtn').hidden = DB.demo;

  if (puedeAsignar()) {
    const vc = $('verComo');
    // El supervisor puede ver la vista de cada quien; quien solo asigna ve el tablero y la suya
    const vistas = esSupervisor() ? equipo() : [yo.nombre];
    vc.innerHTML = `<option value="SUP">${esSupervisor() ? 'Supervisor (tablero)' : 'Tablero del equipo'}</option>` + vistas.map((p) => `<option value="${esc(p)}">${esc(p)}${p === yo.nombre ? ' (mis pendientes)' : ''}</option>`).join('');
    vc.onchange = () => { vista = vc.value; filtroUsr = null; render(); };
    $('verComoWrap').hidden = false;
    vista = 'SUP';
  } else {
    vista = yo.nombre;
  }
  render();

  // Mantener al día
  if (refrescoActivo) return;
  refrescoActivo = true;
  setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]')) recargar().catch(() => {}); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recargar().catch(() => {}); });
}

arrancar().catch((e) => mostrarLogin('No se pudo conectar: ' + e.message));
})();
