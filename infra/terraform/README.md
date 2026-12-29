# The AWS side of the production server

Terraform, in two parts, so that replacing the server can't touch the data or the address
([plan](../../docs/plans/2026-12-aws-deployment.md), section 3.3):

| Folder         | What it makes                                                                                                                 | Who applies it             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| [`base`](base) | Four S3 buckets, the fixed IP address, DNS, email (SES) and its alarms, the server's access keys, the roles GitHub's jobs use | The owner, by hand, rarely |
| [`box`](box)   | The Lightsail server, its firewall, and [`bootstrap.sh`](box/bootstrap.sh), which installs Docker on a new server             | The rebuild workflow       |

About $13 a month, nearly all of it the server. Until there is a server, `base` alone costs about $4: AWS charges for a fixed
address that nothing uses. What runs on the server is in [`deploy/`](../../deploy/compose.yaml).

CI's `infra` job checks both without an AWS account: `terraform fmt`, `validate`, the tests in `tests/` (made-up AWS), and
`bootstrap.sh` for real on a throwaway machine.

## The first time

You need an AWS account, [Terraform](https://developer.hashicorp.com/terraform/install) and the
[AWS CLI](https://aws.amazon.com/cli/), signed in as an administrator (`aws sts get-caller-identity` names your account).

1. **On GitHub first:** in the repository's settings, create the environment `production` and limit its deployment branches to
   `main`. The deploy role trusts that environment.
2. **Check that the bucket names are free.** Names are shared by all of AWS.

   ```bash
   for name in tfstate db sources trip-photos; do aws s3api head-bucket --bucket ga-hunts-$name; done
   ```

   "Not Found" (404) four times is what you want. "Forbidden" (403) means someone has it: choose another `bucket_prefix`
   (`base/variables.tf`), and put its `…-tfstate` name in both `versions.tf` files. Do it now, because the buckets refuse to be
   renamed later.

3. **Apply `base`.** It creates the bucket that will hold its own state, so the first run keeps the state on this computer. In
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

4. **Move the state into the bucket,** then delete the copies here. They hold the server's keys.

   ```bash
   rm backend_override.tf
   terraform init -migrate-state
   terraform plan -var domain_name=huntgeorgia.rovingcodemonkey.io   # must say: No changes
   rm terraform.tfstate*
   ```

5. **DNS:** at the domain's own DNS host (Namecheap, Advanced DNS), add one NS record with the host `huntgeorgia` for each of
   the four names in `terraform output name_servers`. Within an hour or so the SES console shows the domain as verified.
6. **Email:** in the SES console (US East, N. Virginia), request production access. Until it is given, SES only writes to
   addresses you have verified. Usually answered in a day.

   Amazon also writes to `alarm_email` (`base/variables.tf`) with the subject "AWS Notification - Subscription Confirmation". Open its link, or
   no alarm about bouncing email ever arrives. The address must [receive mail](../../docs/ops/runbook.md#the-contact-address) first. If the email was
   missed, choose **Request confirmation** beside the subscription in the SNS console.

7. **Make two SSH keys,** outside the repository, which is public:

   ```bash
   ssh-keygen -t rsa -b 4096 -f ~/.ssh/ga-hunts-owner       # yours, for the ubuntu user, who has sudo
   ssh-keygen -t ed25519 -N '' -f ~/.ssh/ga-hunts-deploy    # the workflows', for the deploy user
   ```

8. **Fill in GitHub's secrets and variables** ([below](#what-github-needs)).

The server itself comes from the [rebuild workflow](../../.github/workflows/rebuild.yml): Actions, Rebuild environment, Run workflow.
The [runbook](../../docs/ops/runbook.md#first-deploy) has the order, and everything after the first deploy.

## What GitHub needs

What each setting does is in [`deploy/.env.example`](../../deploy/.env.example). None may hold a single quote or a backslash.

**Secrets, in the `production` environment** (never as repository secrets, which every workflow could read):

| Name                                                                                       | Where it comes from                                                             |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `DEPLOY_SSH_KEY`                                                                           | The whole file `~/.ssh/ga-hunts-deploy`                                         |
| `BETTER_AUTH_SECRET`                                                                       | `openssl rand -base64 32`                                                       |
| `SMTP_URL`, `LITESTREAM_ACCESS_KEY_ID`, `LITESTREAM_SECRET_ACCESS_KEY`                     | `terraform output -json server_env`, which prints secrets                       |
| `SOURCES_ACCESS_KEY_ID`, `SOURCES_SECRET_ACCESS_KEY`                                       | The same output                                                                 |
| `TRIP_PHOTOS_ACCESS_KEY_ID`, `TRIP_PHOTOS_SECRET_ACCESS_KEY`                               | The same output                                                                 |
| `VAPID_PRIVATE_KEY`                                                                        | [Turn on notifications](../../docs/ops/runbook.md#turn-on-notifications), later |
| `BETTER_AUTH_SECRETS`, `GEMINI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_SECRET` | Only if used                                                                    |

**Variables, for the repository** (not secret). `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` and `CONTACT_EMAIL` may stand in the
`production` environment instead, where the [runbook](../../docs/ops/runbook.md) puts them: only the deploy reads them. Jobs
outside that environment read `DEPLOY_ENABLED`, `LITESTREAM_BUCKET`, `SOURCE_ARCHIVE_BUCKET`, `RESTORE_TEST_ROLE_ARN` and
`SEED_SYNC_ROLE_ARN`, so those must be repository variables.

| Name                                                              | Value                                                                                                       |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `SITE_HOST`                                                       | The site's host name, without `https://`                                                                    |
| `MAIL_FROM`                                                       | Such as `Georgia Hunts <no-reply@huntgeorgia.rovingcodemonkey.io>`                                          |
| `LITESTREAM_BUCKET`                                               | `ga-hunts-db`, or what `server_env` says                                                                    |
| `SOURCE_ARCHIVE_BUCKET`                                           | `ga-hunts-sources`, or what `server_env` says                                                               |
| `TRIP_PHOTOS_BUCKET`                                              | `ga-hunts-trip-photos`, or what `server_env` says. With the two keys above, or photos stay on the server    |
| `DEPLOY_ROLE_ARN`, `RESTORE_TEST_ROLE_ARN`, `SEED_SYNC_ROLE_ARN`  | `deploy`, `restore-test`, `seed-sync` in `terraform output github_role_arns`                                |
| `OWNER_PUBLIC_KEY`, `DEPLOY_PUBLIC_KEY`                           | The one line in `ga-hunts-owner.pub` and in `ga-hunts-deploy.pub`                                           |
| `SIGNUP_MODE`                                                     | `invite` until SES gives production access, then `open` (blank means `open`)                                |
| `REQUIRE_EXISTING_DB`                                             | `false` for the very first start only, then delete it                                                       |
| `DEPLOY_ENABLED`                                                  | `true` once the server runs: merges deploy, and the weekly restore test runs                                |
| `GOOGLE_CLIENT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_TENANT_ID`  | Only if used                                                                                                |
| `SEARCH_CACHE_MB`, `EXPORT_WORKERS`, `PUBLIC_REQUESTS_PER_MINUTE` | Only to tune the server; `API/.env.example` has the defaults                                                |
| `CONTACT_EMAIL`                                                   | `huntgeorgia@rovingcodemonkey.io`, once [mail to it arrives](../../docs/ops/runbook.md#the-contact-address) |
| `STATS_URL`                                                       | Blank until you [turn on the visit counts](../../docs/ops/runbook.md#turn-on-the-visit-counts)              |
| `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`                               | Blank until you [turn on notifications](../../docs/ops/runbook.md#turn-on-notifications)                    |
| `ASSISTANTS`, `NEARBY_ASKS`                                       | Blank: [the feature switches](../../docs/ops/runbook.md#feature-switches)                                   |

## Later changes

- **`base`:** `terraform init`, then `terraform plan` before every `apply`. The buckets, the address and the DNS zone refuse to be
  destroyed.
- **`box`:** nearly any change, a new line in `bootstrap.sh` included, **replaces the server**. Always go through the rebuild
  workflow, which stops the app and Litestream first so that the last writes are copied.
- **Provider versions** are in each folder's `.terraform.lock.hcl`. After `terraform init -upgrade`, run
  `terraform providers lock -platform=linux_amd64 -platform=windows_amd64 -platform=darwin_arm64`, so the file fits every computer.
