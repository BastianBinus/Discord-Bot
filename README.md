# M346 LB3 – Minecraft-Server per Discord

Discord-Bot, der auf AWS einen Minecraft-Server startet, den Status meldet und ihn wieder herunterfahren lässt.

## Aufbau

| Ordner | Inhalt | Verantwortlich |
|---|---|---|
| `bot/` | Discord-Bot: Lambda `mc-interactions` und `mc-worker` (Node.js 24), Tests, Skripte | Bastian |
| `ansible/` | Playbook (Rolle `minecraft`): Java, Server-JAR, Konfiguration, Welt aus S3, systemd-Dienst, Bereit-Meldung, Backup und automatisches Abschalten | Denis + Lion |
| `terraform/` | Ganze AWS-Basis: Launch Template, Security Group, Playbook-Upload, Bot-Lambdas, HTTP API | Denis + Bastian |
| `docs/` | Implementierungsplan, Doku EC2/Ansible (`ec2-ansible-denis.md`), Übergabe an Lion (`uebergabe-lion.md`) | – |

## Schnittstellen (gelten für alle Teile)

| Was | Wert |
|---|---|
| Region | `us-east-1` |
| Launch Template | `minecraft-server` (Version `$Default` = neueste) |
| Tag, an dem der Bot den Server erkennt | `app=mc` |
| Status-Tag `mc-status` | `provisioning` (Start) → `ready` (Playbook, nach «Done») → `stopping` (Shutdown-Skript) |
| Stop-Anforderung vom Bot | Tag `stop-requested=true`, die Lambda terminiert nie selbst. Danach wartet der Worker, bis die Instanz herunterfährt, und bestätigt es in Discord |
| Welt in S3 | `world/world.tar.gz`, erstellt mit `tar -czf world.tar.gz world` in `/opt/minecraft/server` |
| Minecraft-Port | 25565 |
| Automatisches Abschalten | Timer `minecraft-idle` auf der Instanz, jede Minute: bei `stop-requested=true` oder nach 10 Min. ohne Spieler (`idle_minutes`) Welt sichern und herunterfahren. Log: `journalctl -u minecraft-idle` |

## Alles aufbauen (neuer Learner-Lab-Account)

1. Lab starten, Zugangsdaten unter «AWS Details → AWS CLI» in `~/.aws/credentials` eintragen (ändern sich bei jedem Start, nie ins Git).
2. S3-Bucket von Hand anlegen (us-east-1) und Versionierung einschalten:
   `aws s3api put-bucket-versioning --bucket <name> --versioning-configuration Status=Enabled`.
   Terraform darf den Bucket im Learner Lab nicht verwalten. Ohne Versionierung überschreibt jedes Backup die vorherige Welt endgültig.
3. Terraform:
   ```bash
   cd terraform
   cp terraform.tfvars.example terraform.tfvars   # bucket_name und allowed_ssh_cidr eintragen
   terraform init
   terraform apply
   ```
   Nur **eine Person** führt `apply` aus (lokaler Zustand).
4. Ausgabe `discord_interactions_url` im Discord Developer Portal unter «Interactions Endpoint URL» eintragen.

Die Slash-Commands liegen bei Discord und müssen nach einem Account-Wechsel nicht neu registriert werden.

## Bot entwickeln

```bash
cd bot
npm ci
npm test              # alle Tests
```

- `bot/scripts/register-commands.mjs` registriert /start, /status, /stop bei Discord (Bot-Token nur in der Shell setzen, nie committen).
- `bot/scripts/deploy.sh` ist der alte Weg ohne Terraform (CloudShell, nur für einen leeren Account).
