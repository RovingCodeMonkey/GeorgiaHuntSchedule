# Keeps the site allowed to send email. Amazon reviews, and may pause, an account whose mail bounces or is reported as
# spam too often. What to do about an alarm: docs/ops/runbook.md, "Too many emails bounce".

# An address that bounced or complained gets nothing more, whatever the app sends it.
resource "aws_sesv2_account_suppression_attributes" "site" {
  suppressed_reasons = ["BOUNCE", "COMPLAINT"]
}

resource "aws_sns_topic" "email_health" {
  name = "ga-hunts-email-health"
}

# Amazon sends this address a link first. Until it is opened, no alarm arrives.
resource "aws_sns_topic_subscription" "email_health" {
  topic_arn = aws_sns_topic.email_health.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

locals {
  # Shares of all mail, not percent. Amazon wants bounces under 2% and complaints under 0.1%.
  email_alarms = {
    bounces    = { metric = "Reputation.BounceRate", above = 0.02, words = "2% of the site's emails bounce" }
    complaints = { metric = "Reputation.ComplaintRate", above = 0.0005, words = "0.05% of the site's emails are reported as spam" }
  }
}

resource "aws_cloudwatch_metric_alarm" "email_health" {
  for_each = local.email_alarms

  alarm_name          = "ga-hunts-email-${each.key}"
  alarm_description   = "More than ${each.value.words}. Amazon may stop the site's email. See docs/ops/runbook.md, \"Too many emails bounce\"."
  namespace           = "AWS/SES"
  metric_name         = each.value.metric
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = each.value.above
  # The numbers only come while the site sends: a quiet night changes nothing.
  treat_missing_data = "ignore"

  alarm_actions = [aws_sns_topic.email_health.arn]
  ok_actions    = [aws_sns_topic.email_health.arn]
}
