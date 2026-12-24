---
paths:
  - 'deploy/**'
  - 'infra/**'
  - 'Dockerfile'
  - '.dockerignore'
  - '.github/workflows/**'
  - 'API/src/config/env.ts'
  - 'API/.env.example'
---

# Server and AWS rules

- **`deploy/`** and the root `Dockerfile` are the production server ([plan](../../docs/plans/2026-12-aws-deployment.md)). A setting production changes is also named in `deploy/compose.yaml`, `deploy/.env.example` and `.github/workflows/deploy.yml` (tests compare the three).
- **Memory:** each container has a `mem_limit`, and together they leave the 2 GB server about 300 MB (`scripts/deploy-settings.test.mjs`). The app's heap is set beside its limit (`NODE_OPTIONS`): change both together.
- **The [runbook](../../docs/ops/runbook.md)** has the owner's steps for the live site: change it with the script, workflow or setting it describes.
- A merge into `main` runs `release.yml`. CI runs practice deploys (`deploy/test/`) in its `image` job.
- **`infra/terraform/`** ([README](../../infra/terraform/README.md)): `base` (data, address, keys) is applied by the owner only; `box` is the server, and nearly any change to it replaces the server.
- **NEVER run `terraform apply` or `terraform destroy` from a session.** CI's `infra` job checks the files without an account.
- NEVER open Terraform state, `*.tfvars` or a `ga-hunts-*` key file: they hold secrets.
