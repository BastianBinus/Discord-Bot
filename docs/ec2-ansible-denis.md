# M346 LB3 – Minecraft-Server per Discord (Teil Denis: EC2, Ansible, Welt aus S3)

Inhalt dieses Pakets:

```
ansible/     Playbook (Rolle "minecraft"): Java, Server-JAR, Konfiguration, Welt aus S3, systemd-Dienst
terraform/   AWS-Basis: Launch Template "minecraft-server", Security Group, Playbook-Upload nach S3
.gitignore   hält tfvars, Zustand und Schlüssel aus Git
```

## So funktioniert es

1. Lambda startet eine EC2-Instanz aus dem Launch Template `minecraft-server`.
2. Die Instanz führt beim Booten das User-Data-Skript aus (siehe `terraform/compute.tf`).
3. Das Skript installiert Ansible und AWS CLI, holt `ansible/ansible.zip` aus dem S3-Bucket und führt `site.yml` lokal aus.
4. Das Playbook richtet den Server ein und lädt die Welt von `world/world.tar.gz` (falls vorhanden).
5. Log auf der Instanz: `/var/log/minecraft-bootstrap.log`

Dauer vom Start bis zum erreichbaren Server: ca. 3–5 Minuten.

## Vereinbarungen (Schnittstellen)

| Thema | Wert |
|---|---|
| Region | us-east-1 |
| Launch Template | `minecraft-server` (Version `$Latest`) |
| Bucket | `m346-minecraft-lb3-denis-2026` (von Hand angelegt, Versionierung an) |
| Welt-Backup (Lion) | `world/world.tar.gz`, erstellt im Serverordner mit `tar -czf world.tar.gz world` |
| Serverordner auf der Instanz | `/opt/minecraft/server` |
| Minecraft-Version | 1.21.11 (Java 21) |
| Port | 25565 |

## Playbook lokal testen (WSL / Ubuntu 24.04)

```bash
sudo apt update && sudo apt install -y ansible-core git unzip curl
cd ansible
ansible-playbook site.yml --syntax-check
ansible-playbook site.yml -K        # fragt nach dem sudo-Passwort
sudo systemctl status minecraft --no-pager
ansible-playbook site.yml -K        # zweiter Lauf: Idempotenz prüfen
sudo systemctl stop minecraft && sudo systemctl disable minecraft
```

Hinweis: Dafür muss systemd in WSL laufen (`ps -p 1 -o comm=` muss `systemd` zeigen; sonst in `/etc/wsl.conf` `[boot] systemd=true` setzen und `wsl --shutdown`).

## Terraform ausführen

Voraussetzungen: Terraform installiert, Learner Lab gestartet, Zugangsdaten unter «AWS Details → AWS CLI → Show» in `~/.aws/credentials` eingetragen (ändern sich bei jedem Lab-Start, nie ins Git).

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars
# eigene IP:  curl -s https://checkip.amazonaws.com
# in terraform.tfvars: allowed_ssh_cidr = "<IP>/32" und bucket_name prüfen
terraform init
terraform validate
terraform plan
terraform apply
```

**Der Bucket muss vorher von Hand in der Konsole existieren** (S3 → Create bucket, us-east-1, Versionierung aktivieren). Das Learner Lab verbietet Terraform das Verwalten.

Test-Instanz starten / entfernen:

```bash
terraform apply -var="create_test_instance=true"
terraform apply -var="create_test_instance=false"          # Instanz wieder entfernen
terraform apply -replace='aws_instance.test[0]' -var="create_test_instance=true"   # neu erzeugen
```

Nur **eine Person** führt `terraform apply` aus (lokaler Zustand), sonst gibt es Konflikte.

## Prüfen, ob der Server läuft

```bash
nc -zv <öffentliche IP> 25565                                   # Port offen?
ssh -i ~/.ssh/labsuser.pem ubuntu@<IP>                          # Key: Lab → AWS Details → Download PEM
sudo tail -60 /var/log/minecraft-bootstrap.log
sudo grep -A2 "Welt in den Serverordner" /var/log/minecraft-bootstrap.log   # "changed" = Welt aus S3 geladen
systemctl is-active minecraft
```

## Für Bastian (Lambda) – Vorschlag, nicht getestet

```python
import boto3

ec2 = boto3.client("ec2", region_name="us-east-1")

resp = ec2.run_instances(
    LaunchTemplate={"LaunchTemplateName": "minecraft-server", "Version": "$Latest"},
    MinCount=1,
    MaxCount=1,
)
instance_id = resp["Instances"][0]["InstanceId"]

ec2.get_waiter("instance_running").wait(InstanceIds=[instance_id])
desc = ec2.describe_instances(InstanceIds=[instance_id])
ip = desc["Reservations"][0]["Instances"][0].get("PublicIpAddress")
# ip nach Discord schicken. Server ist erst ca. 3-5 Minuten nach "running" bereit.
```

Offen und zu prüfen: Ob die LabRole für Lambda `ec2:RunInstances` und `iam:PassRole` (für `LabInstanceProfile`) erlaubt. Zum Löschen: `ec2.terminate_instances(InstanceIds=[...])` – erst nachdem Lions Backup nach `world/world.tar.gz` fertig ist.

## Für Lion (Backup)

Auf der Instanz liegt die Welt in `/opt/minecraft/server/world`. Der Dienst heisst `minecraft` (`systemctl stop minecraft` vor dem Backup, damit alles gespeichert ist). Das Archiv muss oben den Ordner `world` enthalten:

```bash
cd /opt/minecraft/server
sudo tar -czf /tmp/world.tar.gz world
aws s3 cp /tmp/world.tar.gz s3://m346-minecraft-lb3-denis-2026/world/world.tar.gz --region us-east-1
```

## Wichtig

- Keine Zugangsdaten, `.pem`-Dateien oder `terraform.tfvars` ins Git.
- Die Minecraft-EULA wird mit `minecraft_eula: true` in `ansible/roles/minecraft/defaults/main.yml` bestätigt – bitte vorher lesen: https://aka.ms/MinecraftEULA
- Nicht getestet: Beitritt mit Minecraft-Client, Zusammenspiel mit Lambda und Backup-Skript.
