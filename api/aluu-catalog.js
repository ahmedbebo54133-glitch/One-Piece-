/**
 * GET /api/aluu-catalog              -> aluu GET /api/v.1/games        (list of top-up games)
 * GET /api/aluu-catalog?game=mlbb    -> aluu GET /api/v.1/products/mlbb (prices for one game)
 * GET /api/aluu-catalog?check=1      -> aluu GET /api/check             (plan, usage, the IP aluu sees)
 *
 * Read-only price/catalog proxy. No ordering, no wallet spend.
 * Keys come from Vercel environment variables only (ALUU_API_KEY, ALUU_SECRET_KEY).
 * They are never written into this repo and never reach the browser.
 */
const crypto = require("crypto");

const BASE = "https://aluu.in";
const ALLOWED_GAMES = ["mlbb", "freefire_global", "hok", "pubgm"];

function buildPath(query) {
  if (String(query.check || "") === "1") return "/api/check";
  const game = String(query.game || "").trim();
  if (!game) return "/api/v.1/games";
  if (ALLOWED_GAMES.indexOf(game) === -1) return null;
  return "/api/v.1/products/" + encodeURIComponent(game);
}

function sign(secret, ts, method, pathWithQuery, rawBody) {
  const stringToSign = ts + "." + method + "." + pathWithQuery + "." + rawBody;
  return crypto.createHmac("sha256", secret).update(stringToSign).digest("hex");
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const key = process.env.ALUU_API_KEY;
  const secret = process.env.ALUU_SECRET_KEY;
  if (!key || !secret) {
    res.status(500).json({
      ok: false,
      error: "not_configured",
      missing: [!key ? "ALUU_API_KEY" : null, !secret ? "ALUU_SECRET_KEY" : null].filter(Boolean)
    });
    return;
  }
  if (req.method !== "GET") {
    res.status(405).json({ ok: false, error: "method_not_allowed" });
    return;
  }
  const pathWithQuery = buildPath(req.query || {});
  if (!pathWithQuery) {
    res.status(400).json({ ok: false, error: "game_not_allowed", allowed: ALLOWED_GAMES });
    return;
  }
  const ts = Math.floor(Date.now() / 1000).toString();
  const rawBody = "";
  const headers = {
    "x-api-key": key,
    "X-Timestamp": ts,
    "X-Signature": sign(secret, ts, "GET", pathWithQuery, rawBody),
    Accept: "application/json"
  };
  let upstream, text;
  try {
    upstream = await fetch(BASE + pathWithQuery, { method: "GET", headers });
    text = await upstream.text();
  } catch (e) {
    res.status(502).json({
      ok: false,
      error: "upstream_unreachable",
      detail: String((e && e.message) || e),
      signed_path: pathWithQuery
    });
    return;
  }
  let body;
  try { body = JSON.parse(text); } catch (e) { body = text.slice(0, 2000); }
  res.status(200).json({
    ok: upstream.ok,
    signed_path: pathWithQuery,
    upstream_status: upstream.status,
    upstream_body: body
  });
};
 
