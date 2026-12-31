/** Script de Google (Apps Script) que se instala en la cuenta de Gmail que recibe los correos de Airbnb y Booking. */
export function inboxAppsScript(url: string, token: string) {
  return `// Altos de Cahuil: manda al panel los correos de reservas de Airbnb y Booking.com.
// Solo lee correos de airbnb.com y booking.com. Revisa cada minuto.
const URL_PANEL = '${url}';
const CLAVE = '${token}';
const BUSQUEDA = 'from:(airbnb.com OR booking.com) newer_than:2d';

function revisarCorreos() {
  const props = PropertiesService.getScriptProperties();
  const ultimo = Number(props.getProperty('ultimo') || 0);
  const desde = ultimo - 15 * 60 * 1000; // 15 minutos de margen (el panel ignora los repetidos)
  let masNuevo = ultimo;
  const mensajes = [];
  GmailApp.search(BUSQUEDA, 0, 30).forEach(function (hilo) {
    hilo.getMessages().forEach(function (m) {
      const t = m.getDate().getTime();
      if (t < desde) return;
      if (t > masNuevo) masNuevo = t;
      mensajes.push({ id: m.getId(), from: m.getFrom(), subject: m.getSubject(), date: m.getDate().toISOString(), text: m.getPlainBody().slice(0, 25000) });
    });
  });
  if (!mensajes.length) return;
  const r = UrlFetchApp.fetch(URL_PANEL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-altos-token': CLAVE },
    payload: JSON.stringify({ messages: mensajes.slice(0, 40) }),
    muteHttpExceptions: true,
  });
  if (r.getResponseCode() === 200) props.setProperty('ultimo', String(masNuevo));
  else console.log('El panel respondió ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
}

// Ejecuta esta función una vez: deja la revisión programada cada minuto.
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarCorreos').timeBased().everyMinutes(1).create();
  PropertiesService.getScriptProperties().setProperty('ultimo', String(Date.now() - 24 * 60 * 60 * 1000));
  revisarCorreos();
}
`
}
