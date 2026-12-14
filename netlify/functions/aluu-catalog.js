/* Netlify Function — /api/aluu-catalog
   GET /.netlify/functions/aluu-catalog           -> aluu GET /api/v.1/games
   GET ?game=mlbb                                 -> aluu GET /api/v.1/products/mlbb
   GET ?check=1                                   -> aluu GET /api/check
   Read-only price/catalog proxy. Keys come from Netlify environment variables only. */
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

function json(status, obj) {
  return {
    statusCode: status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    body: JSON.stringify(obj)
  };
}

exports.handler = async function (event) {
  const method = String(event.httpMethod || "GET").toUpperCase();
  const query = event.queryStringParameters || {};

  const key = process.env.ALUU_API_KEY;
  const secret = process.env.ALUU_SECRET_KEY;
  if (!key || !secret) {
    return json(500, {
      ok: false,
      error: "not_configured",
      missing: [!key ? "ALUU_API_KEY" : null, !secret ? "ALUU_SECRET_KEY" : null].filter(Boolean)
    });
  }
  if (method !== "GET") return json(405, { ok: false, error: "method_not_allowed" });

  const pathWithQuery = buildPath(query);
  if (!pathWithQuery) return json(400, { ok: false, error: "game_not_allowed", allowed: ALLOWED_GAMES });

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
    return json(502, {
      ok: false,
      error: "upstream_unreachable",
      detail: String((e && e.message) || e),
      signed_path: pathWithQuery
    });
  }

  let body;
  try { body = JSON.parse(text); } catch (e) { body = text.slice(0, 2000); }

  return json(200, {
    ok: upstream.ok,
    signed_path: pathWithQuery,
    upstream_status: upstream.status,
    upstream_body: body
  });
};
