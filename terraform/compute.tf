locals {
  user_data = <<-EOT
    #!/bin/bash
    set -euxo pipefail
    exec > >(tee -a /var/log/minecraft-bootstrap.log) 2>&1

    echo "ZEIT bootstrap-start $(date +%T)"

    # Im vorgebauten AMI (scripts/bake-ami.sh) ist beides schon da
    export DEBIAN_FRONTEND=noninteractive
    if ! command -v ansible-playbook >/dev/null; then
      apt-get update
      apt-get install -y ansible-core unzip curl
    fi

    if [ ! -x /usr/local/bin/aws ]; then
      curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscliv2.zip
      unzip -q -o /tmp/awscliv2.zip -d /tmp
      /tmp/aws/install --update
    fi
    echo "ZEIT pakete-fertig $(date +%T)"

    mkdir -p /opt/ansible
    /usr/local/bin/aws s3 cp "s3://${data.aws_s3_bucket.minecraft.bucket}/ansible/ansible.zip" /tmp/ansible.zip --region ${var.aws_region}
    unzip -o /tmp/ansible.zip -d /opt/ansible

    export PATH=$PATH:/usr/local/bin
    cd /opt/ansible
    ansible-playbook site.yml \
      -e minecraft_version=${var.minecraft_version} \
      -e world_bucket=${data.aws_s3_bucket.minecraft.bucket} \
      -e aws_region=${var.aws_region} \
      -e tag_instance_ready=true
    echo "ZEIT ansible-fertig $(date +%T)"
  EOT
}

resource "aws_launch_template" "minecraft" {
  name        = "minecraft-server"
  description = "Minecraft-Server, per Ansible eingerichtet"
  # Mit use_baked_ami: vorgebautes AMI (Java, Ansible, AWS CLI, Server-JAR)
  image_id               = var.use_baked_ami ? data.aws_ami.baked[0].id : data.aws_ami.ubuntu.id
  instance_type          = var.instance_type
  key_name               = var.key_name
  vpc_security_group_ids = [aws_security_group.minecraft.id]
  user_data              = base64encode(local.user_data)
  update_default_version = true

  # Lions Shutdown-Skript beendet mit "shutdown -h": die Instanz wird dann
  # terminiert statt nur gestoppt (die Welt liegt in S3, nicht auf der Platte).
  instance_initiated_shutdown_behavior = "terminate"

  iam_instance_profile {
    name = var.instance_profile_name
  }

  block_device_mappings {
    device_name = "/dev/sda1"

    ebs {
      volume_size           = 20
      volume_type           = "gp3"
      delete_on_termination = true
    }
  }

  metadata_options {
    http_endpoint = "enabled"
    http_tokens   = "required"
    # Instanz kann ihre eigenen Tags (z. B. stop-requested) ueber die Metadaten lesen
    instance_metadata_tags = "enabled"
  }

  tag_specifications {
    resource_type = "instance"

    tags = {
      Name    = "minecraft-server"
      Project = "m346-lb3-minecraft"
      # Schnittstelle zum Bot: daran erkennt die Lambda "unseren" Server
      app = "mc"
      # Status fuer /status; das Playbook setzt ihn am Ende auf "ready"
      "mc-status" = "provisioning"
    }
  }
}

resource "aws_instance" "test" {
  count = var.create_test_instance ? 1 : 0

  launch_template {
    id      = aws_launch_template.minecraft.id
    version = "$Latest"
  }

  depends_on = [aws_s3_object.ansible_zip]
}

output "bucket_name" {
  value = data.aws_s3_bucket.minecraft.bucket
}

output "launch_template_name" {
  value = aws_launch_template.minecraft.name
}

output "security_group_id" {
  value = aws_security_group.minecraft.id
}

output "test_instance_public_ip" {
  value = try(aws_instance.test[0].public_ip, "keine Test-Instanz")
}

output "ssh_command" {
  value = try("ssh -i labsuser.pem ubuntu@${aws_instance.test[0].public_ip}", "keine Test-Instanz")
}
