// Inlined in a pinned actions/github-script step before gh-aw needs the key.
// Keep credentials scoped to this step and its explicit consumers.
const origin = "https://app.infisical.com";
async function request(path, options) {
  const response = await fetch(new URL(path, origin), {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    // Infisical's error body names the rejected check (e.g. "OIDC claim not
    // allowed") and a reqId; it carries no credentials.
    const body = await response.json().catch(() => ({}));
    const detail = [body.message, body.reqId && `reqId ${body.reqId}`].filter(Boolean).join(", ");
    throw new Error(
      `Infisical ${path.split("?")[0]} returned HTTP ${response.status}${detail ? `: ${detail}` : ""}`,
    );
  }
  return response.json();
}

const jwt = await core.getIDToken("hoshuhoo-infisical");
const { accessToken } = await request("/api/v1/auth/oidc-auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ identityId: process.env.IDENTITY_ID, jwt }),
});
if (!accessToken) throw new Error("Infisical returned no access token");
core.setSecret(accessToken);

const query = new URLSearchParams({
  projectId: process.env.PROJECT_ID,
  environment: "prod",
  secretPath: "/",
  expandSecretReferences: "false",
});
const { secret } = await request(`/api/v4/secrets/GEMINI_API_KEY?${query}`, {
  headers: { Authorization: `Bearer ${accessToken}` },
});
if (secret?.secretValueHidden || !secret?.secretValue) throw new Error("GEMINI_API_KEY is empty");
core.setSecret(secret.secretValue);
core.setOutput("key", secret.secretValue);
