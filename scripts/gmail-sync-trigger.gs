/**
 * Altos de Cahuil · Avisar a la web apenas llega un correo de Airbnb o Booking.
 * Va en script.google.com, en la cuenta de Gmail que recibe los correos de Airbnb y Booking.
 * Se ejecuta cada 1 minuto (activador). Cuando ve un correo nuevo de Airbnb/Booking, le pide a la web
 * que lea los calendarios ese minuto y los 6 siguientes (Airbnb/Booking a veces tardan en actualizarlos).
 */
const URL_SYNC = 'https://www.altosdecahuil.com/api/sync/canales'
const SECRET = 'PEGA_AQUI_TU_CRON_SECRET' // el mismo CRON_SECRET de Vercel
const FROM = 'from:(airbnb.com OR booking.com)'
const MINUTOS = 6

function revisarCorreos() {
  const props = PropertiesService.getScriptProperties()
  const ahora = Math.floor(Date.now() / 1000)
  const ultimo = Number(props.getProperty('ultimo') || ahora - 120)
  const hay = GmailApp.search(`${FROM} after:${ultimo - 60}`, 0, 1).length > 0
  props.setProperty('ultimo', String(ahora))

  let hasta = Number(props.getProperty('hasta') || 0)
  if (hay) {
    hasta = ahora + MINUTOS * 60
    props.setProperty('hasta', String(hasta))
  }
  if (ahora <= hasta) {
    const r = UrlFetchApp.fetch(URL_SYNC, { method: 'post', headers: { Authorization: 'Bearer ' + SECRET }, muteHttpExceptions: true })
    console.log(r.getResponseCode(), r.getContentText())
  }
}

/** Para probar a mano: llama a la web una vez y muestra la respuesta. */
function probar() {
  const r = UrlFetchApp.fetch(URL_SYNC, { method: 'post', headers: { Authorization: 'Bearer ' + SECRET }, muteHttpExceptions: true })
  console.log(r.getResponseCode(), r.getContentText())
}
