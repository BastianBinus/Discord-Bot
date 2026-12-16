# Der Bucket wird von Hand in der Konsole angelegt (Learner-Lab-SCP verbietet
# Terraform das Auslesen mancher Bucket-Einstellungen) und hier nur referenziert.
data "aws_s3_bucket" "minecraft" {
  bucket = var.bucket_name
}

data "archive_file" "ansible" {
  type        = "zip"
  source_dir  = var.ansible_dir
  output_path = "${path.module}/build/ansible.zip"
}

resource "aws_s3_object" "ansible_zip" {
  bucket = data.aws_s3_bucket.minecraft.id
  key    = "ansible/ansible.zip"
  source = data.archive_file.ansible.output_path
  etag   = data.archive_file.ansible.output_md5
}
