async function verifySession(request, secret) {
  const match = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)kuro_session=([^;]+)/);
  if (!match) return null;
  const [payloadB64, sig] = match[1].split(".");
  if (!payloadB64 || !sig) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expectedBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  if (sig !== btoa(String.fromCharCode(...new Uint8Array(expectedBuf)))) return null;
  const session = JSON.parse(atob(payloadB64));
  return session.exp < Math.floor(Date.now() / 1000) ? null : session;
}

export async function onRequest({ request, env, params }) {
  const session = await verifySession(request, env.SESSION_SECRET);
  if (!session) {
    return new Response(JSON.stringify({ error: "Not authenticated", loginUrl: "/auth/login" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const url = new URL(request.url);
  const subPath = Array.isArray(params.path) ? params.path.join("/") : (params.path || "");
  const targetUrl = `${env.KURO_API_URL.replace(/\/+$/, "")}/api/${subPath}${url.search}`;

  const headers = new Headers();
  headers.set("Authorization", `Bearer ${env.KURO_SHARED_KEY}`);
  if (request.headers.has("Content-Type")) headers.set("Content-Type", request.headers.get("Content-Type"));

  const upstream = await fetch(targetUrl, {
    method: request.method,
    headers,
    body: request.method !== "GET" && request.method !== "HEAD" ? await request.text() : undefined,
  });

  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" },
  });
}
