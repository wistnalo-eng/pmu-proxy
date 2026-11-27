// ══════════════════════════════════════════════════════
//  PAPER TRADING — lecture des paris enregistrés par api/alerte.js
//  GET /api/paper?secret=XXX  (même secret que alerte.js)
// ══════════════════════════════════════════════════════
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.ALERT_SECRET || req.query.secret !== process.env.ALERT_SECRET) {
    return res.status(401).json({ error: "secret invalide" });
  }
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return res.status(200).json({ enabled: false, bets: [] });

  const redis = async (cmd) => {
    const r = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmd)
    });
    if (!r.ok) throw new Error("Redis HTTP " + r.status);
    const j = await r.json();
    if (j.error) throw new Error("Redis: " + j.error);
    return j.result;
  };

  try {
    const keys = await redis(["SMEMBERS", "paper:keys"]);
    if (!keys || !keys.length) return res.status(200).json({ enabled: true, bets: [] });
    const vals = await redis(["MGET", ...keys]);
    const bets = vals
      .map(v => { try { return v ? JSON.parse(v) : null; } catch (e) { return null; } })
      .filter(Boolean)
      .sort((a, b) => Date.parse(b.depart) - Date.parse(a.depart));
    return res.status(200).json({ enabled: true, bets });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}