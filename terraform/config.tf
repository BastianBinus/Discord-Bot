terraform {
  required_version = ">= 1.5"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.4"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "bucket_name" {
  description = "S3-Bucket, weltweit eindeutig"
  type        = string
}

variable "allowed_ssh_cidr" {
  description = "Deine oeffentliche IP, Format x.x.x.x/32"
  type        = string
}

variable "instance_type" {
  type    = string
  default = "t3.medium"
}

variable "key_name" {
  description = "Vorhandenes Key Pair (Learner Lab: vockey)"
  type        = string
  default     = "vockey"
}

variable "instance_profile_name" {
  description = "Vorhandenes Instance Profile (Learner Lab: LabInstanceProfile)"
  type        = string
  default     = "LabInstanceProfile"
}

variable "minecraft_version" {
  type    = string
  default = "1.21.11"
}

variable "ansible_dir" {
  type    = string
  default = "../ansible"
}

variable "create_test_instance" {
  type    = bool
  default = false
}

variable "use_baked_ami" {
  description = "Vorgebautes AMI aus scripts/bake-ami.sh verwenden (schnellerer Start)"
  type        = bool
  default     = false
}
