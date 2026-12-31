# Public edition: local development and isolated deployment

The repository is a public source snapshot of the DormDeal campus marketplace. All supplied IDs are examples, not working credentials. No original cloud resources are available through this repository.

## Local checks

Use Node.js 22 LTS, pnpm 9 and npm 10 for the mini program. From the root:

```bash
pnpm install --frozen-lockfile
pnpm run ci
npm --prefix WAPP ci
npm --prefix WAPP run check
```

For MySQL integration, use the provided **local test** Compose stack and synthetic fixtures. Review the test configuration before running it. Do not point integration tests at a live database. See [MySQL integration tests](runbooks/mysql-integration-tests.md).

## Create your own isolated environment

1. Create an isolated CloudBase environment in an account you administer. Choose your own database, cloud storage, and permissions. Do not reuse another project's environment identifiers.
2. Set your own CloudBase environment ID in `cloudbaserc.json`, local `.env` (from `.env.example`), and the mini program configuration `WAPP/services/env.ts`. Set your own storage bucket in that file and set `TCB_COS_BUCKET` in the server environment. The bundled example environment and bucket are nonfunctional placeholders.
3. Obtain your own WeChat mini program AppID. `WAPP/project.config.json` uses the developer-tools test identifier `touristappid`; it is not a production AppID. Bind an authorized mini program to your isolated environment for actual cloud calls.
4. For the admin app, set `VITE_CLOUDBASE_ENV_ID`, `VITE_CLOUDBASE_REGION`, and any required public frontend configuration in an ignored local environment file. Keep server secrets out of Vite and mini program code.
5. Provision server-side credentials with environment variables or secret management, following `.env.example`. Leave unrelated integrations disabled. Use an approved CAS provider, Tencent IM account and AI service only when you have permission. Use synthetic identity fixtures for development.
6. Run `pnpm build:functions` and inspect the generated artifacts. Apply schema migrations only to your isolated database. Deploy explicit functions to the selected environment; do not run a global deployment against an unverified environment.
7. Perform real-account, authorization, recovery and release checks in your own environment before offering a hosted service. Passing local tests does not prove the live flows work and does not authorize processing real student records.

## Public repository boundary

The private deployment history, trace IDs, team email metadata, original environment bindings, and business data are excluded. Example fixtures are not actual user records. Do not submit credentials, private logs or campus authentication data in public issues. For sensitive security findings, coordinate a private report with the maintainers rather than posting exploit details or user data.

The public version is independent of the original operator environment and does not automatically sync commits from it.
