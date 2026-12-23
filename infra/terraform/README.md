# The AWS side of the production server

Terraform, in two parts, so that replacing the server can't touch the data or the address
([plan](../../docs/plans/2026-12-aws-deployment.md), section 3.3):

| Folder         | What it makes                                                                                                     | Who applies it                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| [`base`](base) | Three S3 buckets, the fixed IP address, DNS, email (SES), the server's access keys, the roles GitHub's jobs use   | The owner, by hand, rarely     |
| [`box`](box)   | The Lightsail server, its firewall, and [`bootstrap.sh`](box/bootstrap.sh), which installs Docker on a new server | The rebuild workflow (planned) |

About $13 a month, nearly all of it the server: `base` alone costs under $1. What runs on the server is in [`deploy/`](../../deploy/compose.yaml).

CI's `infra` job checks both without an AWS account: `terraform fmt`, `validate`, the tests in `tests/` (made-up AWS), and
`bootstrap.sh` for real on a throwaway machine.

## The first time

You need an AWS account, [Terraform](https://developer.hashicorp.com/terraform/install) and the
[AWS CLI](https://aws.amazon.com/cli/), signed in as an administrator (`aws sts get-caller-identity` names your account).

1. **On GitHub first:** in the repository's settings, create the environment `production` and limit its deployment branches to
   `main`. The deploy role trusts that environment.
2. **Apply `base`.** It creates the bucket that will hold its own state, so the first run keeps the state on this computer. In
   `infra/terraform/base`, make a file `backend_override.tf` (git ignores it) with:

   ```hcl
   terraform {
     backend "local" {}
   }
   ```

   Then:

   ```bash
   terraform init
   terraform apply -var domain_name=huntgeorgia.rovingcodemonkey.io
   ```

   If a bucket name is taken (names are shared by all of AWS), change `bucket_prefix` and the bucket in both `versions.tf` files.

3. **Move the state into the bucket,** then delete the copies here. They hold the server's keys.

   ```bash
   rm backend_override.tf
   terraform init -migrate-state
   terraform plan -var domain_name=huntgeorgia.rovingcodemonkey.io   # must say: No changes
   rm terraform.tfstate*
   ```

4. **DNS:** at the domain's own DNS host (Namecheap, Advanced DNS), add one NS record with the host `huntgeorgia` for each of
   the four names in `terraform output name_servers`. Within an hour or so the SES console shows the domain as verified.
5. **Email:** in the SES console (US East, N. Virginia), request production access. Until it is given, SES only writes to
   addresses you have verified. Usually answered in a day.
6. **Make two SSH keys,** and keep the private halves out of the repository:

   ```bash
   ssh-keygen -t rsa -b 4096 -f ga-hunts-owner       # yours, for the ubuntu user, who has sudo
   ssh-keygen -t ed25519 -N '' -f ga-hunts-deploy    # the workflows', for the deploy user
   ```

7. **Fill the `production` environment.** The names and values for the server's `.env` come from
   `terraform output -json server_env`, which prints secrets. The roles are in `terraform output github_role_arns`.

The server itself comes from the rebuild workflow, once it is built (section 5, item 12 of the plan).

## Later changes

- **`base`:** `terraform init`, then `terraform plan` before every `apply`. The buckets, the address and the DNS zone refuse to be
  destroyed.
- **`box`:** nearly any change, a new line in `bootstrap.sh` included, **replaces the server**. Always go through the rebuild
  workflow, which stops the app and Litestream first so that the last writes are copied.
- **Provider versions** are in each folder's `.terraform.lock.hcl`. After `terraform init -upgrade`, run
  `terraform providers lock -platform=linux_amd64 -platform=windows_amd64 -platform=darwin_arm64`, or CI refuses the file.
