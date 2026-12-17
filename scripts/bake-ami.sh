#!/usr/bin/env bash
# Baut das Basis-Image "minecraft-base-*" fuer schnellere Starts.
# Laeuft in CloudShell. Vorher: ansible.zip in S3 aktuell (terraform apply).
# Aufruf: scripts/bake-ami.sh <bucket> [minecraft-version]
set -euo pipefail

BUCKET="${1:?Bucket angeben}"
MC_VERSION="${2:-1.21.11}"
REGION="${AWS_REGION:-us-east-1}"
export AWS_DEFAULT_REGION="$REGION"

UBUNTU_AMI=$(aws ec2 describe-images --owners 099720109477 \
  --filters "Name=name,Values=ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*" \
  --query 'sort_by(Images,&CreationDate)[-1].ImageId' --output text)
SG_ID=$(aws ec2 describe-security-groups --group-names minecraft-sg \
  --query 'SecurityGroups[0].GroupId' --output text)

USER_DATA=$(mktemp)
cat > "$USER_DATA" <<UD
#!/bin/bash
set -euxo pipefail
# Ergebnis als Tag an die eigene Instanz haengen und danach ausschalten
# (das Konsolen-Log einer gestoppten Instanz ist leer)
fertig() {
  rc=\$?
  set +e
  TOKEN=\$(curl -s -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60")
  ID=\$(curl -s -H "X-aws-ec2-metadata-token: \$TOKEN" http://169.254.169.254/latest/meta-data/instance-id)
  /usr/local/bin/aws ec2 create-tags --region $REGION --resources "\$ID" --tags Key=bake-result,Value=\$rc
  shutdown -h now
}
trap fertig EXIT
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get upgrade -y
apt-get install -y ansible-core unzip curl
curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscliv2.zip
unzip -q -o /tmp/awscliv2.zip -d /tmp
/tmp/aws/install --update
/usr/local/bin/aws s3 cp "s3://$BUCKET/ansible/ansible.zip" /tmp/ansible.zip --region $REGION
mkdir -p /opt/ansible-bake
unzip -o /tmp/ansible.zip -d /opt/ansible-bake
cd /opt/ansible-bake
ansible-playbook site.yml -e minecraft_bake=true -e minecraft_version=$MC_VERSION
# Sicherstellen, dass keine Welt im Image liegt
test ! -e /opt/minecraft/server/world
rm -rf /opt/ansible-bake /tmp/ansible.zip /tmp/awscliv2.zip /tmp/aws
apt-get clean
cloud-init clean --logs
UD

echo "Starte Bau-Instanz aus $UBUNTU_AMI ..."
# Bewusst OHNE Tag app=mc: der Discord-Bot soll diese Instanz ignorieren
INSTANCE_ID=$(aws ec2 run-instances --image-id "$UBUNTU_AMI" --instance-type t3.medium \
  --iam-instance-profile Name=LabInstanceProfile --security-group-ids "$SG_ID" \
  --instance-initiated-shutdown-behavior stop \
  --user-data "file://$USER_DATA" \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=minecraft-bake}]' \
  --query 'Instances[0].InstanceId' --output text)
rm -f "$USER_DATA"
echo "Bau-Instanz: $INSTANCE_ID (dauert ein paar Minuten)"

aws ec2 wait instance-running --instance-ids "$INSTANCE_ID"
aws ec2 wait instance-stopped --instance-ids "$INSTANCE_ID"

RESULT=$(aws ec2 describe-tags --filters "Name=resource-id,Values=$INSTANCE_ID" Name=key,Values=bake-result \
  --query 'Tags[0].Value' --output text)
if [ "$RESULT" != "0" ]; then
  echo "Bau fehlgeschlagen (bake-result=$RESULT)."
  echo "Instanz $INSTANCE_ID bleibt gestoppt zum Nachschauen."
  exit 1
fi

NAME="minecraft-base-$MC_VERSION-$(date +%Y%m%d-%H%M)"
AMI_ID=$(aws ec2 create-image --instance-id "$INSTANCE_ID" --name "$NAME" \
  --description "Ubuntu 24.04 + Java + Ansible + AWS CLI + Minecraft $MC_VERSION" \
  --tag-specifications "ResourceType=image,Tags=[{Key=Project,Value=m346-lb3-minecraft}]" \
  --query ImageId --output text)
echo "Erstelle $NAME ($AMI_ID) ..."
aws ec2 wait image-available --image-ids "$AMI_ID"
aws ec2 terminate-instances --instance-ids "$INSTANCE_ID" >/dev/null
echo "Fertig: $AMI_ID"
echo "Jetzt: cd terraform && terraform apply -var use_baked_ami=true"
