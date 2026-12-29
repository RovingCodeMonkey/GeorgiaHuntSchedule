# The server's access keys. Lightsail can't give a server a role, so each program gets a user that can do only its own
# job. The secrets are in this stack's state and nowhere else in AWS.

locals {
  server_users = {
    # Copies the database, puts it back, and uploads the copy made before a migration.
    litestream = [
      { Effect = "Allow", Action = "s3:ListBucket", Resource = local.arns.db },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${local.arns.db}/litestream/*"
      },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${local.arns.db}/snapshots/*" },
    ]

    # The app's archive of DNR files. No delete. Without ListBucket, S3 answers "forbidden" for a file that isn't there.
    app = [
      { Effect = "Allow", Action = "s3:ListBucket", Resource = local.arns.sources },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${local.arns.sources}/*" },
    ]

    # Trip photos: private, encrypted, unversioned. This key may read, write and delete only photos/ in this bucket.
    trip_photos = [
      {
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = local.arns.trip_photos
        # "IfExists": reading a photo that isn't there names no prefix, and without this S3 answers "forbidden", not "not
        # found" (as for the app's key above). So a list that names no prefix is allowed too, and shows every name in the
        # bucket: keep nothing but photos/ here.
        Condition = { StringLikeIfExists = { "s3:prefix" = ["photos/*"] } }
      },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${local.arns.trip_photos}/photos/*"
      },
    ]

    # The app's email, over SMTP. Limited by sender and not by identity: until SES lifts its sandbox it also asks for
    # permission on the address written to.
    mail = [
      {
        Effect    = "Allow"
        Action    = "ses:SendRawEmail"
        Resource  = "*"
        Condition = { StringLike = { "ses:FromAddress" = "*@${var.domain_name}" } }
      },
    ]
  }
}

resource "aws_iam_user" "server" {
  for_each = local.server_users
  name     = "ga-hunts-${each.key}"
}

resource "aws_iam_user_policy" "server" {
  for_each = local.server_users
  name     = "only-its-job"
  user     = aws_iam_user.server[each.key].name
  policy   = jsonencode({ Version = "2012-10-17", Statement = each.value })
}

resource "aws_iam_access_key" "server" {
  for_each = local.server_users
  user     = aws_iam_user.server[each.key].name
}
