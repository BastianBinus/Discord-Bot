# M346 LB3 – Minecraft-Server per Discord

Discord-Bot, der auf AWS einen Minecraft-Server startet, den Status meldet und ihn wieder herunterfahren lässt.

## Aufbau

| Ordner | Inhalt | Verantwortlich |
|---|---|---|
| `bot/` | Discord-Bot: Lambda `mc-interactions` und `mc-worker` (Node.js 24), Tests, Skripte | Bastian |
| `ansible/` | Playbook (Rolle `minecraft`): Java, Server-JAR, Konfiguration, Welt aus S3, systemd-Dienst | Denis |
| `terraform/` | AWS-Basis: Launch Template `minecraft-server`, Security Group, Playbook-Upload nach S3 | Denis |
| `docs/` | Implementierungsplan, Doku EC2/Ansible (`ec2-ansible-denis.md`) | – |

## Bot

```bash
cd bot
npm ci
npm test              # alle Tests
npm run package       # erzeugt dist/bot.zip für Lambda
```

- `bot/scripts/register-commands.mjs` registriert /start, /status, /stop bei Discord (Bot-Token nur in der Shell setzen, nie committen).
- `bot/scripts/deploy.sh` legt in CloudShell beide Lambdas, die HTTP API und die Berechtigung an (nur für einen leeren Account; wird später durch Terraform ersetzt).
