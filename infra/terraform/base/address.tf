# The site's address and the email sent from it.

resource "aws_lightsail_static_ip" "site" {
  name = "ga-hunts" # ../box attaches it by this name

  lifecycle {
    prevent_destroy = true
  }
}

# A zone for the site's own host name. Whoever runs the domain above it adds the four name servers once (../README.md).
resource "aws_route53_zone" "site" {
  name = var.domain_name

  # A new zone gets other name servers. Moving to another name means a second zone beside this one, not a changed one.
  lifecycle {
    prevent_destroy = true
  }
}

# No AAAA record: Docker can hide IPv6 visitors behind one address, and they would share one rate limit
# (docs/plans/2026-12-security-hygiene.md, item 7).
resource "aws_route53_record" "site" {
  zone_id = aws_route53_zone.site.zone_id
  name    = var.domain_name
  type    = "A"
  ttl     = 300
  records = [aws_lightsail_static_ip.site.ip_address]
}

# The visit counter, on the same server.
resource "aws_route53_record" "stats" {
  zone_id = aws_route53_zone.site.zone_id
  name    = "stats.${var.domain_name}"
  type    = "A"
  ttl     = 300
  records = [aws_lightsail_static_ip.site.ip_address]
}

# Shows Google Search Console that the site is ours.
resource "aws_route53_record" "google" {
  count   = var.google_site_verification == "" ? 0 : 1
  zone_id = aws_route53_zone.site.zone_id
  name    = var.domain_name
  type    = "TXT"
  ttl     = 3600
  records = [var.google_site_verification]
}

resource "aws_sesv2_email_identity" "site" {
  email_identity = var.domain_name
}

resource "aws_route53_record" "dkim" {
  count   = 3 # SES always gives three
  zone_id = aws_route53_zone.site.zone_id
  name    = "${aws_sesv2_email_identity.site.dkim_signing_attributes[0].tokens[count.index]}._domainkey.${var.domain_name}"
  type    = "CNAME"
  ttl     = 3600
  records = ["${aws_sesv2_email_identity.site.dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"]
}

# Bounces come back to a name of ours, so SPF passes for our domain and not only for Amazon's.
resource "aws_sesv2_email_identity_mail_from_attributes" "site" {
  email_identity   = aws_sesv2_email_identity.site.email_identity
  mail_from_domain = "mail.${var.domain_name}"
}

resource "aws_route53_record" "mail_from_mx" {
  zone_id = aws_route53_zone.site.zone_id
  name    = "mail.${var.domain_name}"
  type    = "MX"
  ttl     = 3600
  records = ["10 feedback-smtp.us-east-1.amazonses.com"]
}

resource "aws_route53_record" "mail_from_spf" {
  zone_id = aws_route53_zone.site.zone_id
  name    = "mail.${var.domain_name}"
  type    = "TXT"
  ttl     = 3600
  records = ["v=spf1 include:amazonses.com ~all"]
}

# Mail that claims to be from this name but isn't signed goes to spam. Says nothing about the domain above.
resource "aws_route53_record" "dmarc" {
  zone_id = aws_route53_zone.site.zone_id
  name    = "_dmarc.${var.domain_name}"
  type    = "TXT"
  ttl     = 3600
  records = ["v=DMARC1; p=quarantine"]
}
