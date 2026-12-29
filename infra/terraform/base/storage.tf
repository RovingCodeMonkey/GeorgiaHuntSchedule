locals {
  buckets = {
    tfstate     = "${var.bucket_prefix}-tfstate"     # base.tfstate and box.tfstate
    db          = "${var.bucket_prefix}-db"          # litestream/ (the running copy) and snapshots/ (before each migration)
    sources     = "${var.bucket_prefix}-sources"     # raw/ (DNR's files) and seeds/
    trip_photos = "${var.bucket_prefix}-trip-photos" # private, encrypted, unversioned trip photos
  }

  # Written out rather than read from the resources, so the tests can check the policies that use them.
  arns = { for name, bucket in local.buckets : name => "arn:aws:s3:::${bucket}" }
}

resource "aws_s3_bucket" "this" {
  for_each = local.buckets
  bucket   = each.value

  lifecycle {
    prevent_destroy = true
  }
}

# Trip photos are NOT versioned, so deleted means deleted.
resource "aws_s3_bucket_versioning" "this" {
  for_each = { for name, bucket in aws_s3_bucket.this : name => bucket if name != "trip_photos" }
  bucket   = each.value.bucket

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "this" {
  for_each = aws_s3_bucket.this
  bucket   = each.value.bucket

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "this" {
  for_each = aws_s3_bucket.this
  bucket   = each.value.bucket

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Nothing reads or writes these over plain HTTP, whoever holds a key.
resource "aws_s3_bucket_policy" "tls_only" {
  for_each = aws_s3_bucket.this
  bucket   = each.value.bucket
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "TlsOnly"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [local.arns[each.key], "${local.arns[each.key]}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      },
    ]
  })

  # S3 refuses two changes to one bucket's access at the same moment.
  depends_on = [aws_s3_bucket_public_access_block.this]
}

# Litestream deletes its own files after 7 days (deploy/litestream.yml). Its key can't delete versions, so what a broken
# or stolen server deletes can still be brought back for 30 days.
resource "aws_s3_bucket_lifecycle_configuration" "db" {
  bucket     = aws_s3_bucket.this["db"].bucket
  depends_on = [aws_s3_bucket_versioning.this]

  rule {
    id     = "old-versions"
    status = "Enabled"
    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 30
    }
    expiration {
      expired_object_delete_marker = true
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  rule {
    id     = "snapshots"
    status = "Enabled"
    filter {
      prefix = "snapshots/"
    }

    expiration {
      days = 90
    }
  }
}

# Nothing expires here: DNR's files are kept for good.
resource "aws_s3_bucket_lifecycle_configuration" "sources" {
  bucket     = aws_s3_bucket.this["sources"].bucket
  depends_on = [aws_s3_bucket_versioning.this]

  rule {
    id     = "unfinished-uploads"
    status = "Enabled"
    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

# Trip photos are deleted by the app and weekly sweep; only clear unfinished multipart uploads here.
resource "aws_s3_bucket_lifecycle_configuration" "trip_photos" {
  bucket = aws_s3_bucket.this["trip_photos"].bucket

  rule {
    id     = "unfinished-uploads"
    status = "Enabled"
    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}
