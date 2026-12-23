# Jenkins CI/CD to AWS EC2 for a Next.js App

A continuous-delivery pipeline that builds, tests and deploys a Next.js application to an AWS EC2 instance every time code is pushed to `main`. A GitHub webhook triggers a Jenkins pipeline. Jenkins installs dependencies, lints, type-checks, builds and tests the app, and deploys only if every stage passes. It then restarts the app under a process manager and confirms it is healthy before the job reports success.

The application is intentionally minimal (a Next.js starter page). **This repository is about the delivery pipeline, not the app.**

> **History:** I built the first version of this pipeline on 14 September 2025 while learning Jenkins. It deployed every push without checks and ran the build as root. The commits since then rework it into the pipeline described below. Both versions are kept in the Git history on purpose.

---

## Architecture

```
 Developer
    │  git push (main)
    ▼
 GitHub ── webhook (POST /github-webhook/) ──▶ Jenkins (on EC2)
                                                   │
                     ┌─────────────────────────────┼──────────────────────────┐
                     │ Checkout → Install (npm ci) → Lint → Type-check →      │
                     │ Build → Test → Deploy → Health check                   │
                     └─────────────────────────────┼──────────────────────────┘
                                                   │ any stage fails → stop,
                                                   │ live app is left untouched
                                                   ▼
                                 /var/www/nextjs-app  (release directory)
                                                   │
                                       PM2 / systemd: next start :3000
                                       (bound to 127.0.0.1 only)
                                                   │
                                          Nginx reverse proxy
                                                   │
                                               Users (HTTPS)
```

## Pipeline stages

| Stage | What it does | Fails the build if |
|---|---|---|
| Checkout | Clones the commit that triggered the webhook | The repository can't be fetched |
| Install | `npm ci`: a clean, lockfile-exact install | `package-lock.json` and `package.json` disagree |
| Lint | `npm run lint` (ESLint) | Any lint error |
| Type-check | `npx tsc --noEmit` | Any TypeScript error |
| Build | `npm run build` | The production build fails |
| Test | `npm test` | Any test fails |
| Deploy | Syncs the build to the release directory and reloads the app under the process manager | The copy or the reload fails |
| Health check | Requests the app locally and expects HTTP 200 | The app doesn't answer in time, in which case the previous release is restored |

The rule is simple: **nothing reaches the server unless every check before it has passed.**

## Security decisions

- **No root builds.** `npm` runs as the unprivileged `jenkins` user. The first version used `sudo npm install`, which let any dependency's install script run as root. That is removed.
- **Least privilege for deploys.** The only elevated permission Jenkins needs (if any, such as reloading a systemd unit) is granted for that single command through a narrow `sudoers` rule, not general `sudo`.
- **Reproducible installs.** `npm ci` installs exactly what the lockfile pins.
- **Private app port.** The Next.js server listens on `127.0.0.1:3000`. Only the reverse proxy is reachable from outside.
- **No secrets in the repository.** Configuration comes from environment variables or the Jenkins credentials store.

<!-- VERIFY BEFORE PUSHING: keep only what is true for THIS deployment.
- EC2 security group: inbound SSH restricted to my IP; 80/443 open (or none if behind Cloudflare Tunnel); 8080 (Jenkins) not public.
- SSH key-only login, password authentication disabled.
- HTTPS via Let's Encrypt / Cloudflare.
-->

## Repository layout

```
app/              Next.js application (App Router)
tests/            Smoke tests run in the Test stage
deploy/           Process-manager config and Nginx example
Jenkinsfile       The pipeline (declarative)
```

## Running it yourself

**Prerequisites:** an Ubuntu EC2 instance with Node.js 20 LTS, Jenkins, Nginx, and PM2 or systemd.

1. **Jenkins job:** create a Pipeline job pointing at this repository and using the `Jenkinsfile` from SCM. Enable *GitHub hook trigger for GITScm polling*.
2. **GitHub webhook:** in *Settings → Webhooks*, set the payload URL to `http://<jenkins-host>/github-webhook/`, content type `application/json`, and the *push* event.
3. **Release directory:**
   ```bash
   sudo mkdir -p /var/www/nextjs-app
   sudo chown jenkins:jenkins /var/www/nextjs-app
   ```
4. **Reverse proxy:** use the example in `deploy/nginx.conf`.
5. **Push to `main`** and follow the run in Jenkins.

## Local development

```bash
npm ci
npm run dev      # http://localhost:3000
npm run lint
npm test
```

## What I learned

- A pipeline that deploys unchecked code isn't automation, it's a faster way to break production. The value is in the gates before the deploy.
- `sudo npm install` is a real supply-chain risk: install scripts run with the privileges of whoever runs npm.
- Running `next start` in the foreground of a Jenkins job either blocks the job or dies with it. A process manager owns the app's lifecycle, and Jenkins only tells it to reload.
- A deploy isn't done until a health check proves the new version is serving.

## Author

**Rabin Mishra** · [rabinmishra.com.np](https://rabinmishra.com.np) · [GitHub](https://github.com/Rabin-Mishra)
