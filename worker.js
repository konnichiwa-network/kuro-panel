async function signPayload(payloadB64, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

async function verifySession(request, secret) {
  const match = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)kuro_session=([^;]+)/);
  if (!match || !secret) return null;
  const [payloadB64, sig] = match[1].split(".");
  if (!payloadB64 || !sig) return null;
  const expectedSig = await signPayload(payloadB64, secret);
  if (sig !== expectedSig) return null;
  const session = JSON.parse(atob(payloadB64));
  return session.exp < Math.floor(Date.now() / 1000) ? null : session;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/auth/login") {
      const state = crypto.randomUUID();
      const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: `${url.origin}/auth/callback`,
        response_type: "code",
        scope: "openid email profile",
        state,
        prompt: "select_account",
      });
      return new Response(null, {
        status: 302,
        headers: {
          Location: `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
          "Set-Cookie": `oauth_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
        },
      });
    }

    if (url.pathname === "/auth/callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const cookies = Object.fromEntries((request.headers.get("Cookie") || "").split(";").map((c) => c.trim().split("=")));
      if (!code || !state || state !== cookies.oauth_state) return new Response("Invalid OAuth state", { status: 400 });

      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: `${url.origin}/auth/callback`,
          grant_type: "authorization_code",
        }),
      });
      const tokens = await tokenRes.json();
      if (!tokens.id_token) return new Response("Failed to verify Google login", { status: 401 });

      const claims = JSON.parse(atob(tokens.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (env.ALLOWED_HD && claims.hd !== env.ALLOWED_HD) return new Response("Forbidden: Workspace account required", { status: 403 });

      const sessionData = btoa(JSON.stringify({ email: claims.email, name: claims.name, exp: Math.floor(Date.now() / 1000) + 604800 }));
      const sig = await signPayload(sessionData, env.SESSION_SECRET);
      return new Response(null, {
        status: 302,
        headers: {
          Location: "/",
          "Set-Cookie": `kuro_session=${sessionData}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`,
        },
      });
    }

    if (url.pathname.startsWith("/api/")) {
      const session = await verifySession(request, env.SESSION_SECRET);
      if (!session) {
        return new Response(JSON.stringify({ error: "Not authenticated", loginUrl: "/auth/login" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      const targetUrl = `${env.KURO_API_URL.replace(/\/+$/, "")}${url.pathname}${url.search}`;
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

    return env.ASSETS.fetch(request);
  },
};
