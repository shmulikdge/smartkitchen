/**
 * Central AI proxy (Vercel Serverless Function).
 * The system key lives ONLY here (env var ANTHROPIC_API_KEY, optional AI_MODEL). Never put it in the app.
 * GET  -> { ok: true } when the key is configured (the app uses this to detect the gateway)
 * POST -> { prompt, images:[{mime,b64}], plan } -> { text }
 * Limits: per-IP rate limit below. Per-user monthly quotas are enforced in the app; for hard server-side
 * enforcement, verify the RevenueCat entitlement / Supabase user here before calling the model.
 */
const hits = new Map();
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.ANTHROPIC_API_KEY;
  if (req.method === 'GET') return res.status(200).json({ ok: !!key });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!key) return res.status(503).json({ error: 'not_configured' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x', now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000); arr.push(now); hits.set(ip, arr);
  if (arr.length > 12) return res.status(429).json({ error: 'rate_limited' });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const prompt = String(b.prompt || '').slice(0, 20000), imgs = Array.isArray(b.images) ? b.images.slice(0, 3) : [];
    if (!prompt) return res.status(400).json({ error: 'empty' });
    const content = [...imgs.map((i) => ({ type: 'image', source: { type: 'base64', media_type: String(i.mime || 'image/jpeg'), data: String(i.b64 || '') } })), { type: 'text', text: prompt }];
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-sonnet-4-5', max_tokens: 4096, messages: [{ role: 'user', content }] }) });
    if (!r.ok) return res.status(r.status === 429 ? 429 : 502).json({ error: 'upstream' });
    const j = await r.json();
    return res.status(200).json({ text: j && j.content && j.content[0] && j.content[0].text || '' });
  } catch (e) { return res.status(500).json({ error: 'server' }); }
};
