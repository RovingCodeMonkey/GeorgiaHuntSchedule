variable "owner_public_key" {
  description = "The owner's own SSH key, for the `ubuntu` user (who has sudo). RSA is what Lightsail's own documents show."
  type        = string

  validation {
    condition     = can(regex("^ssh-(rsa|ed25519) [A-Za-z0-9+/=]+( [A-Za-z0-9@._-]+)?$", var.owner_public_key))
    error_message = "One line of a .pub file: ssh-rsa or ssh-ed25519, the key, and at most a one-word comment."
  }
}

variable "deploy_public_key" {
  description = "The workflows' SSH key, for the `deploy` user. Its private half is a secret of the `production` environment."
  type        = string

  # No quotes or spaces beyond these: it is written into the launch script.
  validation {
    condition     = can(regex("^ssh-(rsa|ed25519) [A-Za-z0-9+/=]+( [A-Za-z0-9@._-]+)?$", var.deploy_public_key))
    error_message = "One line of a .pub file: ssh-rsa or ssh-ed25519, the key, and at most a one-word comment."
  }
}

variable "availability_zone" {
  type    = string
  default = "us-east-1a"
}

variable "bundle_id" {
  description = "The size and price. small_3_0: 2 GB, 2 vCPUs, 60 GB disk, 3 TB a month."
  type        = string
  default     = "small_3_0"
}
