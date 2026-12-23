// PM2 process definition for the Next.js app (reference setup).
// Started and reloaded by deploy/release.sh as the jenkins user:
//   pm2 startOrReload /var/www/nextjs-app/current/deploy/ecosystem.config.js --update-env
//
// cwd is the `current` symlink, so every restart runs whatever release it
// points at. The app binds to 127.0.0.1 only; Nginx is the public entry point.
const APP_ROOT = process.env.APP_ROOT || "/var/www/nextjs-app";

module.exports = {
  apps: [
    {
      name: "nextjs-app",
      cwd: `${APP_ROOT}/current`,
      script: "node_modules/next/dist/bin/next",
      args: "start -H 127.0.0.1 -p 3000",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      max_restarts: 10,
      env: {
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
};
