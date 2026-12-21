// Una sola descarga autenticada. No se genera una URL firmada reutilizable.
const base = Deno.env.get('SUPABASE_URL')!;
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = { apikey: key, Authorization: 'Bearer ' + key };
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const deny = (status = 403) => new Response(null, { status, headers });

async function cleanup() {
  const endpoint = base + '/rest/v1/chat_purge';
  const rows = await fetch(endpoint + '?select=bucket,path&due=lte.now&order=due.asc&limit=50', {
    headers: admin,
  });
  if (!rows.ok) return deny(503);
  const pending: { bucket: string; path: string }[] = await rows.json();
  for (const bucket of ['chat-once', 'chat-private']) {
    const prefixes = pending.filter((row) => row.bucket === bucket).map((row) => row.path);
    if (!prefixes.length) continue;
    const result = await fetch(base + '/storage/v1/object/' + bucket, {
      method: 'DELETE',
      headers: { ...admin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes }),
    });
    if (!result.ok) return deny(503);
    const confirmed = await fetch(
      endpoint + '?bucket=eq.' + bucket + '&path=in.(' + prefixes.map((p) => encodeURIComponent('"' + p + '"')).join(',') + ')',
      {
        method: 'DELETE',
        headers: admin,
      },
    );
    if (!confirmed.ok) return deny(503);
  }
  return deny(204);
}

Deno.serve(async (req) => {
  try {
    if (req.method === 'POST') {
      const candidate = req.headers.get('x-cleanup');
      if (!candidate || candidate.length < 32 || candidate.length > 128) return deny();
      const check = await fetch(base + '/rest/v1/rpc/chat_cleanup_authorized', {
        method: 'POST',
        headers: { ...admin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidate }),
      });
      if (!check.ok || (await check.json()) !== true) return deny();
      return await cleanup();
    }
    const mid = new URL(req.url).searchParams.get('id');
    const auth = req.headers.get('authorization');
    if (req.method !== 'GET' || !auth || !mid || !/^[-0-9a-f]{36}$/i.test(mid)) return deny();
    const user = await fetch(base + '/auth/v1/user', { headers: { apikey: key, Authorization: auth } });
    if (!user.ok) return deny(401);
    const { id: viewer } = await user.json();
    const claim = await fetch(base + '/rest/v1/rpc/chat_claim', {
      method: 'POST',
      headers: { ...admin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mid, viewer }),
    });
    if (!claim.ok) return deny(503);
    const path = await claim.json();
    if (!path) return deny(410);
    const object = await fetch(base + '/storage/v1/object/authenticated/chat-once/' + path, { headers: admin });
    if (!object.ok) return deny(502);
    return new Response(object.body, {
      headers: { ...headers, 'Content-Type': object.headers.get('content-type') || 'application/octet-stream' },
    });
  } catch {
    return deny(503);
  }
});
