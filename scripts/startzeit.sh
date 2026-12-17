#!/usr/bin/env bash
# Zeigt, wie lange ein Start gedauert hat.
# Aufruf: scripts/startzeit.sh [instance-id]   (ohne: neueste Instanz mit app=mc)
set -euo pipefail
export AWS_DEFAULT_REGION="${AWS_REGION:-us-east-1}"

ID="${1:-$(aws ec2 describe-instances --filters Name=tag:app,Values=mc \
  --query 'sort_by(Reservations[].Instances[],&LaunchTime)[-1].InstanceId' --output text)}"
LAUNCH=$(aws ec2 describe-instances --instance-ids "$ID" \
  --query 'Reservations[0].Instances[0].LaunchTime' --output text)
echo "Instanz $ID"
echo "Gestartet (UTC): $LAUNCH"
# Konsolen-Log kann ein paar Minuten nachhinken
aws ec2 get-console-output --instance-id "$ID" --latest --query Output --output text \
  | grep -oE 'ZEIT [a-z-]+ [0-9:]+|Done \([0-9.]+s\)' | sort -u || echo "Noch keine Zeitmarken im Konsolen-Log"
