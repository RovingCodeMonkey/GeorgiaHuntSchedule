output "static_ip" {
  value = aws_lightsail_static_ip.site.ip_address
}

output "name_servers" {
  description = "NS records to add for the site's name at the domain's own DNS host."
  value       = aws_route53_zone.site.name_servers
}

output "github_role_arns" {
  description = "Not secret: a role opens only to this repository's own workflows."
  value       = { for name, role in aws_iam_role.github : name => role.arn }
}

output "server_env" {
  description = "Values for the `production` environment's secrets, by their names in /opt/ga-hunts/.env."
  sensitive   = true
  value = {
    LITESTREAM_BUCKET             = local.buckets.db
    LITESTREAM_ACCESS_KEY_ID      = aws_iam_access_key.server["litestream"].id
    LITESTREAM_SECRET_ACCESS_KEY  = aws_iam_access_key.server["litestream"].secret
    SOURCE_ARCHIVE_BUCKET         = local.buckets.sources
    SOURCES_ACCESS_KEY_ID         = aws_iam_access_key.server["app"].id
    SOURCES_SECRET_ACCESS_KEY     = aws_iam_access_key.server["app"].secret
    TRIP_PHOTOS_BUCKET            = local.buckets.trip_photos
    TRIP_PHOTOS_ACCESS_KEY_ID     = aws_iam_access_key.server["trip_photos"].id
    TRIP_PHOTOS_SECRET_ACCESS_KEY = aws_iam_access_key.server["trip_photos"].secret
    SMTP_URL = join("", [
      "smtps://", aws_iam_access_key.server["mail"].id, ":",
      urlencode(aws_iam_access_key.server["mail"].ses_smtp_password_v4), "@email-smtp.us-east-1.amazonaws.com:465",
    ])
  }
}
