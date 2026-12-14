import { pathToFileURL } from 'node:url';

// type 1 = CHAT_INPUT, also ein Slash-Command
export const commandDefinitions = [
  { name: 'start', description: 'Minecraft-Server starten', type: 1 },
  { name: 'status', description: 'Zustand des Servers anzeigen', type: 1 },
  { name: 'stop', description: 'Server speichern und herunterfahren', type: 1 },
];

// Guild-Commands erscheinen sofort, globale Commands erst nach bis zu einer Stunde.
// PUT ersetzt alle Commands der Guild durch genau diese Liste.
async function register() {
  const { DISCORD_APP_ID, DISCORD_GUILD_ID, DISCORD_BOT_TOKEN } = process.env;
  if (!DISCORD_APP_ID || !DISCORD_GUILD_ID || !DISCORD_BOT_TOKEN) {
    console.error('Fehlt: DISCORD_APP_ID, DISCORD_GUILD_ID und DISCORD_BOT_TOKEN müssen in der Shell gesetzt sein.');
    process.exit(1);
  }
  const res = await fetch(
    `https://discord.com/api/v10/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands`,
    {
      method: 'PUT',
      headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}`, 'content-type': 'application/json' },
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
