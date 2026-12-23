# Workflows sign in with a token GitHub signs for each run, so no AWS key is stored there.

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

locals {
  github_roles = {
    # rebuild.yml applies ../box, and deploys read the server's SSH host key. Only jobs in the `production` environment,
    # and only from main even if that environment's branch rule is ever lost.
    deploy = {
      subject = "${var.github_subject}:environment:production"
      statements = [
        { Effect = "Allow", Action = "s3:ListBucket", Resource = local.arns.tfstate },
        # Never base.tfstate: it holds the server's keys.
        { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${local.arns.tfstate}/box.tfstate" },
        {
          Effect   = "Allow"
          Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
          Resource = "${local.arns.tfstate}/box.tfstate.tflock"
        },
        # What ../box needs. Not ReleaseStaticIp, so nothing a workflow does can lose the address.
        {
          Effect = "Allow"
          Action = [
            "lightsail:AttachStaticIp",
            "lightsail:CloseInstancePublicPorts",
            "lightsail:CreateInstances",
            "lightsail:DeleteInstance",
            "lightsail:DeleteKeyPair",
            "lightsail:DetachStaticIp",
            "lightsail:GetInstance",
            "lightsail:GetInstanceAccessDetails",
            "lightsail:GetInstancePortStates",
            "lightsail:GetKeyPair",
            "lightsail:GetOperation",
            "lightsail:GetStaticIp",
            "lightsail:ImportKeyPair",
            "lightsail:PutInstancePublicPorts",
            "lightsail:SetIpAddressType",
            "lightsail:TagResource",
            "lightsail:UntagResource",
          ]
          Resource  = "*"
          Condition = { StringEquals = { "aws:RequestedRegion" = "us-east-1" } }
        },
      ]
    }

    # restore-test.yml reads the running copy of the database.
    restore-test = {
      subject = "${var.github_subject}:ref:refs/heads/main"
      statements = [
        { Effect = "Allow", Action = ["s3:GetBucketLocation", "s3:ListBucket"], Resource = local.arns.db },
        { Effect = "Allow", Action = "s3:GetObject", Resource = "${local.arns.db}/litestream/*" },
      ]
    }

    # seed-sync.yml (docs/plans/2026-12-source-archive-s3.md) copies the seed files into the repository.
    seed-sync = {
      subject = "${var.github_subject}:ref:refs/heads/main"
      statements = [
        {
          Effect    = "Allow"
          Action    = "s3:ListBucket"
          Resource  = local.arns.sources
          Condition = { StringLike = { "s3:prefix" = "seeds/*" } }
        },
        { Effect = "Allow", Action = "s3:GetObject", Resource = "${local.arns.sources}/seeds/*" },
      ]
    }
  }
}

resource "aws_iam_role" "github" {
  for_each = local.github_roles
  name     = "ga-hunts-${each.key}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRoleWithWebIdentity"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          "token.actions.githubusercontent.com:sub" = each.value.subject
          "token.actions.githubusercontent.com:ref" = "refs/heads/main"
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "github" {
  for_each = local.github_roles
  name     = "only-its-job"
  role     = aws_iam_role.github[each.key].name
  policy   = jsonencode({ Version = "2012-10-17", Statement = each.value.statements })
}
