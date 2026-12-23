variable "domain_name" {
  description = "The site's host name. Its DNS zone is created for this name only, not for the domain above it."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.domain_name))
    error_message = "A host name in lower case, such as hunts.example.com: no https:// and no dot at the end."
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
