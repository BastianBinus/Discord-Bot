import { pathToFileURL } from 'node:url';

// type 1 = CHAT_INPUT, also ein Slash-Command
export const commandDefinitions = [
  { name: 'start', description: 'Minecraft-Server starten', type: 1 },
  { name: 'status', description: 'Zustand des Servers anzeigen', type: 1 },
  { name: 'stop', description: 'Server speichern und herunterfahren', type: 1 },
];

// Entfernt Leerzeichen, Zeilenumbrüche, Steuerzeichen und unsichtbare Zeichen
// (z. B. Zero-Width-Space), die beim Einfügen in die Shell hineinrutschen.
export function cleanToken(raw) {
  return raw.replace(/[\s\p{Cc}\p{Cf}]/gu, '');
}

// Bot-Tokens haben drei Base64url-Teile mit Punkt getrennt; die Länge schwankt je nach Bot.
export function isPlausibleToken(token) {
  return token.length >= 50 && token.length <= 100
    && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

// Guild-Commands erscheinen sofort, globale Commands erst nach bis zu einer Stunde.
// PUT ersetzt alle Commands der Guild durch genau diese Liste.
async function register() {
  const { DISCORD_APP_ID, DISCORD_GUILD_ID, DISCORD_BOT_TOKEN } = process.env;
  if (!DISCORD_APP_ID || !DISCORD_GUILD_ID || !DISCORD_BOT_TOKEN) {
    console.error('Fehlt: DISCORD_APP_ID, DISCORD_GUILD_ID und DISCORD_BOT_TOKEN müssen in der Shell gesetzt sein.');
    process.exit(1);
  }
  const token = cleanToken(DISCORD_BOT_TOKEN);
  if (!isPlausibleToken(token)) {
    // Den Token selbst nie ausgeben, nur seine Länge.
    console.error(`DISCORD_BOT_TOKEN sieht nicht wie ein Bot-Token aus (Länge ${token.length}, erwartet 50–100 Zeichen in drei Teilen mit Punkt). Kein Request gesendet.`);
    process.exit(1);
  }
  const res = await fetch(
    `https://discord.com/api/v10/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands`,
    {
      method: 'PUT',
      headers: { Authorization: `Bot ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(commandDefinitions),
    },
  );
  console.log(`Status ${res.status}`);
  if (!res.ok) {
    console.error(await res.text());
    process.exit(1);
  }
}

// Nur ausführen, wenn die Datei direkt gestartet wird, nicht beim Import im Test.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await register();
}
