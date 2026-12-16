// Alle Texte, die Nutzer in Discord sehen. Wortlaut laut Plan, Task 4.
export const NO_SERVER = 'Es läuft kein Server.';
export const STOP_REQUESTED = 'Stop angefordert. Die Welt wird gespeichert, der Server fährt in etwa einer Minute herunter.';
export const ALREADY_STOPPING = 'Der Server fährt bereits herunter.';
export const START_TIMEOUT = 'Der Start dauert länger als erwartet. Prüfe es mit /status.';
export const UNKNOWN_COMMAND = 'Unbekannter Befehl.';

export const startFailed = (message) => `Start fehlgeschlagen: ${message}`;

// Bestätigung nach /stop (der Worker bearbeitet die Antwort "Stop angefordert …")
export const STOPPED_SAVED = 'Server gestoppt, Welt gesichert.';
export const STOPPED_NO_BACKUP = 'Server gestoppt. Er war noch nicht bereit, deshalb wurde nichts gesichert.';
export const STOP_TIMEOUT = 'Der Stop dauert länger als erwartet. Prüfe es mit /status.';
export const stopCheckFailed = (message) => `Stop angefordert, aber die Bestätigung ist fehlgeschlagen: ${message}`;

// Prüfreihenfolge: kein Server → herunterfahren → bereit → eingerichtet
export function statusText(server) {
  if (!server) return 'Server ist aus. Starte ihn mit /start.';
  if (server.mcStatus === 'stopping' || server.stopRequested) return 'Server speichert die Welt und fährt herunter.';
  if (server.mcStatus === 'ready') return `Server ist bereit: ${server.publicIp}`;
  return `Server wird eingerichtet … IP: ${server.publicIp ?? 'folgt'}`;
}
