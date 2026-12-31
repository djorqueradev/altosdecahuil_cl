/** Script de Google (Apps Script) que se instala en la cuenta de Gmail que recibe los correos de Airbnb y Booking. */
export function inboxAppsScript(url: string, token: string) {
  return `// Altos de Cahuil: manda al panel los correos de reservas de Airbnb y Booking.com
// y le pide a la web que relea los calendarios al tiro. Reemplaza al script anterior (Altos_sync).
// Solo lee correos de airbnb.com y booking.com. Revisa cada minuto.
const URL_PANEL = '${url}';
const CLAVE = '${token}';
const BUSQUEDA = 'from:(airbnb.com OR booking.com)';
const MARGEN = 15 * 60 * 1000; // 15 minutos (Gmail a veces tarda en mostrar un correo; el panel ignora los repetidos)

function revisarCorreos() {
  // Si la vuelta anterior sigue corriendo, esta se salta (así nunca se acumulan ni se pasan del tiempo)
  const candado = LockService.getScriptLock();
  if (!candado.tryLock(1000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const ahora = Date.now();
    const ultimo = Number(props.getProperty('ultimo') || ahora - 24 * 60 * 60 * 1000);
    const desde = ultimo - MARGEN;
    const mensajes = [];
    GmailApp.search(BUSQUEDA + ' after:' + Math.floor(desde / 1000), 0, 10).forEach(function (hilo) {
      hilo.getMessages().forEach(function (m) {
        if (mensajes.length >= 15 || m.getDate().getTime() < desde) return;
        mensajes.push({ id: m.getId(), from: m.getFrom(), subject: m.getSubject(), date: m.getDate().toISOString(), text: m.getPlainBody().slice(0, 25000) });
      });
    });
    if (!mensajes.length) {
      props.setProperty('ultimo', String(ahora));
      return;
    }
    const r = UrlFetchApp.fetch(URL_PANEL, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-altos-token': CLAVE },
      payload: JSON.stringify({ messages: mensajes }),
      muteHttpExceptions: true,
    });
    if (r.getResponseCode() === 200) props.setProperty('ultimo', String(ahora));
    else console.log('El panel respondió ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  } finally {
    candado.releaseLock();
  }
}

// Ejecuta esta función una vez: borra los activadores viejos de este proyecto y deja la revisión cada minuto.
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarCorreos').timeBased().everyMinutes(1).create();
  PropertiesService.getScriptProperties().setProperty('ultimo', String(Date.now() - 24 * 60 * 60 * 1000));
  revisarCorreos();
}
`
}
