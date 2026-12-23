// Liveness endpoint used by the Jenkins "Health check" stage.
// It deliberately returns a fixed body: no version, hostname, uptime or
// environment details, so it reveals nothing useful to an attacker.

export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json(
    { status: "ok" },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
