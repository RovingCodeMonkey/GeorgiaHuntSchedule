# What must outlive the server: storage, the address, email, and the keys and roles that open them. Applied by hand,
# rarely (../README.md). The server itself is ../box, so replacing it can't touch anything here.

terraform {
  required_version = ">= 1.11, < 2.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  # In the bucket this stack creates: the first apply keeps its state on disk, then moves it (../README.md).
  backend "s3" {
    bucket       = "ga-hunts-tfstate"
    key          = "base.tfstate"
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
