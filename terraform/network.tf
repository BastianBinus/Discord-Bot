data "aws_vpc" "default" {
  default = true
}

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"]

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

# Neuestes eigenes Basis-Image aus scripts/bake-ami.sh
data "aws_ami" "baked" {
  count       = var.use_baked_ami ? 1 : 0
  most_recent = true
  owners      = ["self"]

  filter {
    name   = "name"
    values = ["minecraft-base-*"]
  }
}

resource "aws_security_group" "minecraft" {
  name        = "minecraft-sg"
  description = "SSH (nur eigene IP) und Minecraft"
  vpc_id      = data.aws_vpc.default.id

  tags = {
    Project = "m346-lb3-minecraft"
  }
}

resource "aws_vpc_security_group_ingress_rule" "ssh" {
  security_group_id = aws_security_group.minecraft.id
  description       = "SSH nur von der eigenen IP"
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
  cidr_ipv4         = var.allowed_ssh_cidr
}

resource "aws_vpc_security_group_ingress_rule" "minecraft" {
  security_group_id = aws_security_group.minecraft.id
  description       = "Minecraft Java"
  ip_protocol       = "tcp"
  from_port         = 25565
  to_port           = 25565
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "all_out" {
  security_group_id = aws_security_group.minecraft.id
  description       = "Ausgehend alles erlaubt"
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}
