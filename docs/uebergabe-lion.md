# Übergabe an Lion: Backup und automatisches Abschalten

Stand 16.12.2026. Bot (Bastian) und Einrichtung (Denis) sind fertig und aufeinander abgestimmt. Es fehlt dein Teil: Welt sichern und Server herunterfahren.

## Was dein Teil tun muss

Ein Skript auf der Instanz, das jede Minute läuft (systemd-Timer oder Cron) und den Server herunterfährt, wenn

- der Bot es verlangt: Tag `stop-requested=true` auf der eigenen Instanz, **oder**
- seit X Minuten niemand mehr spielt (X legst du fest, z. B. 10).

## Ablauf beim Herunterfahren (eine einzige Funktion für beide Fälle)

1. Tag `mc-status` lesen und sofort auf `stopping` setzen (dann zeigt /status «fährt herunter»).
2. **Nur wenn `mc-status` vorher `ready` war:** Welt sichern
   - `systemctl stop minecraft`. Minecraft speichert die Welt beim Beenden.
   - `cd /opt/minecraft/server && tar -czf /tmp/world.tar.gz world`
   - `aws s3 cp /tmp/world.tar.gz s3://<bucket>/world/world.tar.gz`
3. War der Server nie `ready`, **kein** Backup. Sonst könnte eine halb eingerichtete Instanz (z. B. ein doppelter Start, den der Bot wieder aufräumt) eine leere Welt über das echte Backup schreiben.
4. `shutdown -h now`. Das Launch Template steht auf «terminate», die Instanz wird gelöscht.

## Was auf der Instanz schon vorbereitet ist

| Was | Wie |
|---|---|
| Eigene Tags lesen | Instance Metadata, Tags sind aktiviert: `/latest/meta-data/tags/instance/stop-requested` |
| Metadaten-Zugriff | IMDSv2 ist Pflicht: zuerst Token mit `PUT /latest/api/token` holen, dann mit Header `X-aws-ec2-metadata-token` lesen |
| Tags setzen, S3 schreiben | AWS CLI liegt unter `/usr/local/bin/aws`, Rechte über `LabInstanceProfile` (keine Keys nötig) |
| Serverordner / Dienst | `/opt/minecraft/server`, systemd-Dienst `minecraft`, Benutzer `minecraft` |
| Bucket | Name kommt als Ansible-Variable `world_bucket` an |

## Wie du es einbaust

Am besten als Tasks in Denis' Ansible-Rolle (`ansible/roles/minecraft/`): Skript als Template ablegen, dazu `minecraft-idle.service` + `minecraft-idle.timer`. So ist es Teil des Fokusthemas Konfigurationsmanagement, und Terraform muss nicht angepasst werden.

Spieler zählen geht zum Beispiel über RCON (`enable-rcon=true` in `server.properties.j2`, dann Befehl `list`) oder über das Log («joined the game» / «left the game»). Die Wahl liegt bei dir.

## Offen / zuerst testen

- Ob `LabInstanceProfile` die Rechte `ec2:CreateTags` hat, ist noch **ungetestet**. Denis' Playbook setzt damit `mc-status=ready`, dein Skript damit `stopping`. Als Erstes auf einer Test-Instanz einen einzigen `aws ec2 create-tags`-Befehl ausprobieren.
- Architekturdiagramm: Discord → API Gateway → Lambda `mc-interactions` → (asynchron) Lambda `mc-worker` → EC2 (Launch Template, User Data → Ansible) ↔ S3 (Playbook, Welt).
