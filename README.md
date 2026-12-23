# Jenkins CI/CD to AWS EC2 for a Next.js App

[![CI](https://github.com/Rabin-Mishra/ci-cd-jenkins-awsec2-github-webook-nextjs/actions/workflows/ci.yml/badge.svg)](https://github.com/Rabin-Mishra/ci-cd-jenkins-awsec2-github-webook-nextjs/actions/workflows/ci.yml)

A continuous-delivery pipeline that builds, tests and deploys a Next.js application to an AWS EC2 instance every time code is pushed to `main`. A GitHub webhook triggers a Jenkins pipeline. Jenkins installs dependencies, lints, type-checks, builds and tests the app, and deploys only if every stage passes. It then reloads the app under PM2 and confirms it is healthy before the job reports success. If the new release fails its health check, the previous release is restored automatically.

The application is intentionally minimal: one page that describes the project, plus a `/api/health` endpoint. **This repository is about the delivery pipeline, not the app.**

> **History:** I built the first version of this pipeline on 14 September 2025 while learning Jenkins. It deployed every push without checks and ran the build as root. The commits since then rework it into the pipeline described below. Both versions are kept in the Git history on purpose.

> **Status:** the server-side files in `deploy/` (PM2, Nginx, systemd, sudoers) and the host notes below describe the **intended reference setup**. They are not a description of a server that is currently live. The pipeline itself (`Jenkinsfile` plus `deploy/release.sh`) has been tested end to end in a local Jenkins container, including a failed health check and an automatic rollback.

---

## Architecture

```
 Developer
    │  git push (main)
    ▼
 GitHub ── webhook (POST /github-webhook/) ──▶ Jenkins (on the same EC2 host)
    │                                              │
    │ pull requests                ┌───────────────┼──────────────────────────┐
    ▼                              │ Checkout → Install (npm ci) → Lint →     │
 GitHub Actions (same checks,      │ Type-check → Build → Test → Deploy →     │
 no deploy)                        │ Health check                             │
                                   └───────────────┼──────────────────────────┘
                                                   │ a check fails → stop, live app untouched
                                                   │ health check fails → previous release restored
                                                   ▼
                     /var/www/nextjs-app/releases/<timestamp>-<sha>/
                     /var/www/nextjs-app/current ──▶ active release (symlink)
                                                   │
                                     PM2: next start -H 127.0.0.1 -p 3000
                                     (bound to 127.0.0.1 only)
                                                   │
                                          Nginx reverse proxy
                                                   │
                                     Users (HTTP; HTTPS is an optional step)
```

## Pipeline stages

| Stage | What it does | Fails the build if |
|---|---|---|
| Checkout | `checkout scm`: checks out the commit from the job's SCM configuration (no hard-coded URL) | The repository can't be fetched |
| Install | `npm ci`: a clean, lockfile-exact install | `package-lock.json` and `package.json` disagree, or the install fails |
| Lint | `npm run lint` (ESLint) | Any lint error |
| Type-check | `npx tsc --noEmit` | Any TypeScript error |
| Build | `npm run build` | The production build fails |
| Test | `npm test` (Vitest and React Testing Library, single run) | Any test fails |
| Deploy *(main only)* | `deploy/release.sh deploy`: rsyncs the build into a new timestamped release (without `.git` and `node_modules`), runs `npm ci --omit=dev` there, atomically switches the `current` symlink, then runs `pm2 startOrReload` | The copy, install or reload fails. If `current` was already switched, it is switched back |
| Health check *(main only)* | `deploy/release.sh health`: polls `http://127.0.0.1:3000/api/health` with `curl -fsS` for about 30 seconds, then prunes old releases (keeps 5) | The app doesn't answer in time. The previous release is then restored and reloaded |

The rule is simple: **nothing reaches the server unless every check before it has passed.**

All shell steps run under `bash` with `set -euo pipefail`. The pipeline also sets `timestamps()`, a 15-minute timeout, `disableConcurrentBuilds()`, keeps the last 20 builds, and cleans the workspace after every run.

> **Note:** `when { branch 'main' }` only works in *multibranch* pipeline jobs. The Deploy and Health check stages therefore also match `GIT_BRANCH == 'origin/main'`, which is what a plain "Pipeline script from SCM" job sets.

## Security decisions

- **No root builds.** `npm` runs as the unprivileged `jenkins` user. The first version used `sudo npm install`, which let any dependency's install script run as root. That is removed.
- **No sudo for deploys.** With PM2, Jenkins needs no elevated permissions at all. For the systemd alternative, `deploy/sudoers-jenkins.example` grants exactly one command (`systemctl restart nextjs-app`) instead of general `sudo`.
- **Reproducible installs.** `npm ci` installs exactly what the lockfile pins, and the release directory gets production dependencies only.
- **Private app port.** The Next.js server listens on `127.0.0.1:3000`. Only the reverse proxy is meant to be reachable from outside.
- **Safe rollback.** Every deploy is a new release directory. Switching `current` is atomic, and a failed health check restores the previous release.
- **Minimal information disclosure.** `/api/health` returns only `{"status":"ok"}`, and a test checks that it leaks no environment variables, Node version, hostname or paths. The `X-Powered-By` header is disabled. The Nginx example sets `server_tokens off` and security headers (`X-Content-Type-Options`, `X-Frame-Options`, CSP `frame-ancestors`, `Referrer-Policy`).
- **CI supply chain.** The GitHub Actions workflow pins actions to commit SHAs and uses a read-only token. `npm audit --audit-level=high` runs on every PR as a non-blocking report.
- **No secrets in the repository.** Configuration comes from environment variables or the Jenkins credentials store.

### Recommended host hardening (reference)

These are recommendations for the EC2 host in the reference setup, not settings verified on a live server:

- Security group: SSH (22) only from your own IP, 80/443 open for Nginx, 3000 never open, and 8080 (Jenkins) not public. The GitHub webhook can reach Jenkins through the optional `/github-webhook/` location in `deploy/nginx.conf`.
- SSH: key-only login, with `PasswordAuthentication no`.
- HTTPS: optional. For example, `certbot --nginx`, then enable the redirect and the 443 server block in `deploy/nginx.conf`.
- A webhook secret configured in both GitHub and Jenkins.

## Repository layout

```
app/                        Next.js application (App Router)
  page.tsx                  The single page
  api/health/route.ts       Health endpoint used by the pipeline
tests/                      Vitest tests run in the Test stage
deploy/
  release.sh                Deploy, health check, rollback and prune (called by Jenkins)
  ecosystem.config.js       PM2 process definition (used by the pipeline)
  nextjs-app.service        Hardened systemd unit (alternative to PM2)
  sudoers-jenkins.example   Single sudo rule, only for the systemd alternative
  nginx.conf                Reverse proxy example
.github/workflows/ci.yml    GitHub Actions checks for pull requests
Jenkinsfile                 The pipeline (declarative)
SECURITY.md                 How to report a vulnerability
```

## Running it yourself

**Prerequisites:** an Ubuntu EC2 instance with Node.js 20 LTS, Jenkins (plugins: Pipeline, Git, GitHub, Timestamper, Workspace Cleanup), `rsync`, `curl`, PM2 and Nginx.

1. **PM2** (once, as an admin):
   ```bash
   sudo npm install -g pm2
   sudo pm2 startup systemd -u jenkins --hp /var/lib/jenkins   # resurrects the app on boot
   ```
2. **Release directory:**
   ```bash
   sudo mkdir -p /var/www/nextjs-app
   sudo chown jenkins:jenkins /var/www/nextjs-app
   ```
3. **Jenkins job:** create a *Pipeline* job using *Pipeline script from SCM* (Git, this repository, branch `*/main`, script path `Jenkinsfile`). Enable *GitHub hook trigger for GITScm polling*.
4. **GitHub webhook:** in *Settings → Webhooks*, set the payload URL to `http://<jenkins-host>/github-webhook/` (through the optional Nginx location; use `http://<jenkins-host>:8080/github-webhook/` if port 8080 is reachable directly), content type `application/json`, and the *push* event.
5. **Reverse proxy:** install `deploy/nginx.conf` as a site (the steps are in the file's header) and replace `<your-domain>`.
6. **Push to `main`** and follow the run in Jenkins.

**Rolling back by hand:** point `current` at an earlier release and reload:

```bash
ln -sfn /var/www/nextjs-app/releases/<release> /var/www/nextjs-app/current
pm2 startOrReload /var/www/nextjs-app/current/deploy/ecosystem.config.js --update-env
```

## Local development

```bash
nvm use          # Node 20, from .nvmrc
npm ci
npm run dev      # http://localhost:3000
npm run lint
npx tsc --noEmit
npm run build
npm test         # Vitest, single run
```

## What I learned

- A pipeline that deploys unchecked code isn't automation, it's a faster way to break production. The value is in the gates before the deploy.
- `sudo npm install` is a real supply-chain risk: install scripts run with the privileges of whoever runs npm.
- Running `next start` in the foreground of a Jenkins job either blocks the job or dies with it. A process manager owns the app's lifecycle, and Jenkins only tells it to reload.
- A deploy isn't done until a health check proves the new version is serving.

## Author

**Rabin Mishra** · [rabinmishra.com.np](https://rabinmishra.com.np) · [GitHub](https://github.com/Rabin-Mishra)
