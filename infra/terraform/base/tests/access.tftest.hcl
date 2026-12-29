# terraform test: against a made-up AWS, so it needs no account and creates nothing.

mock_provider "aws" {
  # Known while planning, so the roles' trust can be read.
  mock_resource "aws_iam_openid_connect_provider" {
    override_during = plan
    defaults        = { arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
  }
}

variables {
  domain_name = "hunts.example.com"
}

run "access" {
  command = plan

  # Not the email records: a made-up SES gives an empty list where the real one says "known after apply".
  plan_options {
    target = [aws_iam_role_policy.github, aws_iam_user_policy.server, aws_s3_bucket_versioning.this, aws_s3_bucket_policy.tls_only]
  }

  assert {
    condition = { for name, role in aws_iam_role.github : name => jsondecode(role.assume_role_policy).Statement[0].Condition } == {
      for name, job in { deploy = "environment:production", restore-test = "ref:refs/heads/main", seed-sync = "ref:refs/heads/main" } :
      name => {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          "token.actions.githubusercontent.com:sub" = "repo:RovingCodeMonkey@12619918/GeorgiaHuntSchedule@1478631578:${job}"
          "token.actions.githubusercontent.com:ref" = "refs/heads/main"
        }
      }
    }
    error_message = "A role trusts something other than its own job, in this repository, on main."
  }

  assert {
    condition     = !strcontains(aws_iam_role_policy.github["deploy"].policy, "base.tfstate") && !strcontains(aws_iam_role_policy.github["deploy"].policy, "tfstate/*")
    error_message = "The deploy role can read base.tfstate, which holds the server's keys."
  }

  assert {
    condition     = !strcontains(aws_iam_role_policy.github["deploy"].policy, "ReleaseStaticIp") && !strcontains(aws_iam_role_policy.github["deploy"].policy, "lightsail:*")
    error_message = "The deploy role can give up the site's address."
  }

  assert {
    condition     = !strcontains(aws_iam_user_policy.server["app"].policy, "Delete") && !strcontains(aws_iam_user_policy.server["app"].policy, "ga-hunts-db") && !strcontains(aws_iam_user_policy.server["app"].policy, "ga-hunts-trip-photos")
    error_message = "The app's key can delete archived files, or open the database copies or trip photos."
  }

  assert {
    condition     = !strcontains(aws_iam_user_policy.server["litestream"].policy, "DeleteObjectVersion") && !strcontains(aws_iam_user_policy.server["litestream"].policy, "ga-hunts-sources") && !strcontains(aws_iam_user_policy.server["litestream"].policy, "ga-hunts-trip-photos")
    error_message = "Litestream's key can destroy old versions, or open another bucket."
  }

  assert {
    condition     = strcontains(aws_iam_user_policy.server["trip_photos"].policy, "s3:DeleteObject") && !strcontains(aws_iam_user_policy.server["trip_photos"].policy, "ga-hunts-db") && !strcontains(aws_iam_user_policy.server["trip_photos"].policy, "ga-hunts-sources") && !strcontains(aws_iam_user_policy.server["trip_photos"].policy, "tfstate")
    error_message = "The trip_photos key is not strictly scoped to ga-hunts-trip-photos."
  }

  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_user_policy.server["trip_photos"].policy).Statement :
      statement.Action == "s3:ListBucket" ? statement.Condition.StringLikeIfExists["s3:prefix"] == ["photos/*"] : endswith(statement.Resource, "/photos/*")
    ])
    error_message = "The trip_photos key can open files outside photos/, or list another prefix by name."
  }

  assert {
    condition = alltrue([
      for name in ["tfstate", "db", "sources", "trip_photos"] :
      jsondecode(aws_s3_bucket_policy.tls_only[name].policy).Statement[0].Effect == "Deny" && jsondecode(aws_s3_bucket_policy.tls_only[name].policy).Statement[0].Condition.Bool["aws:SecureTransport"] == "false"
    ])
    error_message = "A bucket answers over plain HTTP."
  }

  assert {
    condition     = !contains(keys(aws_s3_bucket_versioning.this), "trip_photos")
    error_message = "The trip_photos bucket must stay unversioned so deleted means deleted."
  }
}

run "email_health" {
  command = plan

  # As above: not the email records.
  plan_options {
    target = [
      aws_cloudwatch_metric_alarm.email_health,
      aws_sesv2_account_suppression_attributes.site,
      aws_sns_topic_subscription.email_health,
    ]
  }

  assert {
    condition = { for alarm in aws_cloudwatch_metric_alarm.email_health : alarm.metric_name => alarm.threshold } == {
      "Reputation.BounceRate"    = 0.02
      "Reputation.ComplaintRate" = 0.0005
    }
    error_message = "The alarms don't come at 2% bounces and 0.05% complaints, which Amazon counts as shares of 1."
  }

  assert {
    condition     = toset(aws_sesv2_account_suppression_attributes.site.suppressed_reasons) == toset(["BOUNCE", "COMPLAINT"])
    error_message = "An address that bounced or complained would get more email."
  }

  assert {
    condition     = aws_sns_topic_subscription.email_health.protocol == "email" && aws_sns_topic_subscription.email_health.endpoint == "huntgeorgia@rovingcodemonkey.io"
    error_message = "The alarms don't go to the owner's email."
  }
}

run "not_an_alarm_email" {
  command = plan
  plan_options {
    target = [aws_sns_topic_subscription.email_health]
  }
  variables {
    alarm_email = "huntgeorgia"
  }
  expect_failures = [var.alarm_email]
}

run "not_a_host_name" {
  command = plan
  variables {
    domain_name = "https://hunts.example.com"
  }
  expect_failures = [var.domain_name]
}

run "not_a_google_value" {
  command = plan

  # As above: not the email records.
  plan_options {
    target = [aws_route53_record.google]
  }

  variables {
    google_site_verification = "abc123"
  }
  expect_failures = [var.google_site_verification]
}
