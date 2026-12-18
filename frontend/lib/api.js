const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
export async function api(path, { method = "GET", body, token } = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok)
    throw new Error(d.error || "Something went wrong. Please try again.");
  return d;
}
export const inr = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
