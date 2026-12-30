/** Pick the local house unless the page opts into a remote API with ?api=<url>. */
export function pickTransport(search = "") {
  const api = (new URLSearchParams(search).get("api") || "").trim();
  if (api) return { kind: "remote", apiBase: api.replace(/\/+$/, "") };
  return { kind: "local", apiBase: "" };
}
