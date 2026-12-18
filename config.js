// =====================================================================
//  Configuración de Pendientes GDL
//  Proyecto Supabase: pendientes-gdl. Si SUPABASE_URL se deja vacío,
//  la app corre en MODO DEMO (datos de ejemplo que no se guardan).
// =====================================================================
window.CONFIG = {
  // Supabase → Project Settings → API (o "Connect")
  SUPABASE_URL: 'https://rkpwffeeidwwhfplwirj.supabase.co',
  // Clave pública "anon": es segura en el navegador porque RLS protege los datos.
  // NUNCA pongas aquí la service_role.
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJrcHdmZmVlaWR3d2hmcGx3aXJqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3NDU4MDgsImV4cCI6MjExMjMyMTgwOH0.eH3MBe5MkzQCPxvrztfTSpuwMSjFRILXC2FN7amyro0',

  ZONA: 'America/Mexico_City',

  // Reglas del tablero
  REGLAS: {
    diasSinMovimiento: 3,     // "Sin movimiento" después de N días sin cambios
    diasAbierto: 5,           // "Abierto mucho tiempo" después de N días
    furiasParaPersonaje: 3,   // cuántas Furias abiertas hacen aparecer al personaje
  },

  // Puntos del juego
  PUNTOS: {
    aTiempo: 10,        // terminar a tiempo
    porDiaAntes: 2,     // extra por cada día de anticipación…
    maxDiasAntes: 5,    // …hasta este máximo de días
    tarde: 5,           // terminar tarde (antes de restar el retraso)
    porDiaVencido: 2,   // se resta por cada día vencido
    avance: 1,          // por registrar un avance (máx. 1 por día por pendiente)
    cambioFecha: 3,     // se resta por cada cambio de fecha compromiso
  },
};
