export const dynamic = 'force-dynamic';

const PYTHON_URL = process.env.PYTHON_SERVICE_URL ?? 'http://localhost:8000';

export async function GET() {
  try {
    const res = await fetch(`${PYTHON_URL}/predict`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(35_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return Response.json(
        { error: `Python service error ${res.status}: ${text.slice(0, 200)}` },
        { status: 502 },
      );
    }
    const data = await res.json();
    return Response.json(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    const isDown = msg.includes('ECONNREFUSED') || msg.includes('fetch failed');
    return Response.json(
      {
        error: isDown
          ? 'Python service is not running. Start it with: cd python-service && uvicorn main:app --reload --port 8000'
          : msg,
      },
      { status: 503 },
    );
  }
}
