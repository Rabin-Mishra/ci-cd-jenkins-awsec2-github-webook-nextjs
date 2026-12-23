const stages = [
  "Checkout",
  "Install (npm ci)",
  "Lint",
  "Type-check",
  "Build",
  "Test",
  "Deploy",
  "Health check",
];

export default function Home() {
  return (
    <main className="font-sans mx-auto max-w-2xl min-h-screen px-6 py-16 flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Jenkins CI/CD to AWS EC2
        </h1>
        <p className="text-base/7 opacity-80">
          This minimal Next.js app exists to demonstrate a delivery pipeline. A
          push to <code className="font-mono">main</code> triggers a GitHub
          webhook, and Jenkins checks, builds, tests and deploys the app to an
          EC2 instance. It only reports success once a health check passes.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Pipeline stages</h2>
        <ol className="font-mono text-sm/6 list-decimal list-inside">
          {stages.map((stage) => (
            <li key={stage}>{stage}</li>
          ))}
        </ol>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">What it demonstrates</h2>
        <ul className="text-base/7 list-disc list-inside">
          <li>Quality gates: nothing is deployed unless every check passes.</li>
          <li>No root builds: npm runs as an unprivileged user.</li>
          <li>Timestamped releases with automatic rollback on a failed health check.</li>
          <li>The app listens on 127.0.0.1 only, behind a reverse proxy.</li>
        </ul>
      </section>

      <footer className="text-sm opacity-70">
        Source and documentation:{" "}
        <a
          className="underline underline-offset-4"
          href="https://github.com/Rabin-Mishra/ci-cd-jenkins-awsec2-github-webook-nextjs"
          rel="noopener noreferrer"
        >
          GitHub repository
        </a>
      </footer>
    </main>
  );
}
