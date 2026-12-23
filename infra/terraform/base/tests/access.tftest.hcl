# terraform test: against a made-up AWS, so it needs no account and creates nothing.

mock_provider "aws" {
  override_during = plan

  mock_resource "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
  }
  mock_resource "aws_sesv2_email_identity" {
    defaults = { dkim_signing_attributes = [{ tokens = ["one", "two", "three"] }] }
  }
}

variables {
  domain_name = "hunts.example.com"
}

run "access" {
  command = plan

  assert {
    condition = alltrue([
      for role in aws_iam_role.github :
      jsondecode(role.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:ref"] == "refs/heads/main"
    ])
    error_message = "A role can be used by a workflow outside main."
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
    condition     = !strcontains(aws_iam_user_policy.server["app"].policy, "Delete") && !strcontains(aws_iam_user_policy.server["app"].policy, "ga-hunts-db")
    error_message = "The app's key can delete archived files, or open the database copies."
  }

  assert {
    condition     = !strcontains(aws_iam_user_policy.server["litestream"].policy, "DeleteObjectVersion") && !strcontains(aws_iam_user_policy.server["litestream"].policy, "ga-hunts-sources")
    error_message = "Litestream's key can destroy old versions, or open the other bucket."
  }
}

run "email_records" {
  command = plan

  assert {
    condition     = [for r in aws_route53_record.dkim : r.name] == [for t in ["one", "two", "three"] : "${t}._domainkey.hunts.example.com"]
    error_message = "The DKIM records don't match what SES gave."
  }
}

run "not_a_host_name" {
  command = plan
  variables {
    domain_name = "https://hunts.example.com"
  }
  expect_failures = [var.domain_name]
}
