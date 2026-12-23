# The server, and nothing that can't be made again: the data and the address are in ../base. The rebuild workflow applies
# this (docs/plans/2026-12-aws-deployment.md, section 4.2). By hand, any change to the server's own settings or to
# bootstrap.sh REPLACES the server, so stop the app and Litestream on it first.

terraform {
  required_version = ">= 1.11, < 2.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  backend "s3" {
    bucket       = "ga-hunts-tfstate"
    key          = "box.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = "us-east-1"

  default_tags {
    tags = { Project = "ga-hunts" }
  }
}
