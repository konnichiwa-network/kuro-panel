async function signPayload(payloadB64, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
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
