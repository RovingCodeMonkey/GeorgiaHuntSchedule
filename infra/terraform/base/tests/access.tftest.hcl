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
    target = [aws_iam_role_policy.github, aws_iam_user_policy.server]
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
    condition     = !strcontains(aws_iam_user_policy.server["app"].policy, "Delete") && !strcontains(aws_iam_user_policy.server["app"].policy, "ga-hunts-db")
    error_message = "The app's key can delete archived files, or open the database copies."
  }

  assert {
    condition     = !strcontains(aws_iam_user_policy.server["litestream"].policy, "DeleteObjectVersion") && !strcontains(aws_iam_user_policy.server["litestream"].policy, "ga-hunts-sources")
    error_message = "Litestream's key can destroy old versions, or open the other bucket."
  }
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
