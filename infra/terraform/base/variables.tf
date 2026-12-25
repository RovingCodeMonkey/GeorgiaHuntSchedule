variable "domain_name" {
  description = "The site's host name. Its DNS zone is created for this name only, not for the domain above it."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.domain_name))
    error_message = "A host name in lower case, such as hunts.example.com: no https:// and no dot at the end."
  }
}

variable "google_site_verification" {
  description = "The TXT value Google Search Console gives, google-site-verification=... included. Not secret: put it here as the default, so that no later apply forgets it (docs/ops/runbook.md)."
  type        = string
  default     = ""

  validation {
    condition     = can(regex("^(google-site-verification=[A-Za-z0-9_-]+)?$", var.google_site_verification))
    error_message = "The whole value, such as google-site-verification=abc123, or nothing."
  }
}

variable "alarm_email" {
  description = "Who hears when the site's email bounces or is reported as spam. The contact address, which forwards to the owner. It is public already, so it stands here, and no later apply forgets it. Changing it sends a new confirmation link (../README.md)."
  type        = string
  default     = "huntgeorgia@rovingcodemonkey.io"

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alarm_email))
    error_message = "One email address, such as you@example.org."
  }
}

variable "bucket_prefix" {
  description = "Start of every bucket name. Names are shared by all of AWS: ../README.md checks them first. The bucket in both versions.tf files must match."
  type        = string
  default     = "ga-hunts"
}

variable "github_subject" {
  description = "How GitHub names this repository when a workflow signs in to AWS: sub_claim_prefix from `gh api repos/<owner>/<repo>/actions/oidc/customization/sub`. The numbers are the owner's and repository's ids, so a new repository with the same name doesn't match."
  type        = string
  default     = "repo:RovingCodeMonkey@12619918/GeorgiaHuntSchedule@1478631578"
}
