/**
 * Central AI proxy (Vercel Serverless Function).
 * The system key lives ONLY here (env var ANTHROPIC_API_KEY, optional AI_MODEL). Never put it in the app.
 * GET  -> { ok: true } when the key is configured (the app uses this to detect the gateway)
 * POST -> { prompt, images:[{mime,b64}], plan } -> { text }
 * POST { mode:'recipe_image', images:[{mime,b64}] (exactly 1), cats:'pasta=פסטה,...' } -> { data:{ is_recipe, title, cats, time, serv, ing:[{name,q,u,raw}], basics, steps, confidence }, text }
 *   Dedicated recipe-photo extraction: fixed system prompt, structured JSON validated server-side, own (higher) rate bucket for bulk folder imports.
 * Limits: per-IP rate limit below. Per-user monthly quotas are enforced in the app; for hard server-side
 * enforcement, verify the RevenueCat entitlement / Supabase user here before calling the model.
 */
const hits = new Map(), hitsImg = new Map();
const MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const UNITS = ['יחידות', 'ק״ג', 'גרם', 'ליטר'];
const RECIPE_SYSTEM = 'You extract recipes from a single photo or screenshot of a recipe (Hebrew or English; printed, handwritten or a social-media screenshot). ' +
  'Return ONLY one JSON object, no prose, no code fences, with this exact shape: ' +
  '{"is_recipe":true,"title":"","cats":[],"time":30,"serv":4,"ing":[{"name":"","q":1,"u":"יחידות","raw":""}],"basics":"","steps":[],"confidence":0.0}. ' +
  'Rules: (1) Never invent ingredients, quantities or steps that are not visible; if the image is not a recipe set is_recipe=false and leave lists empty. ' +
  '(2) ing[].name is the plain product name in Hebrew, singular/base form, without adjectives or preparation words (e.g. "ביצים", "בצל", "קמח", "חלב", "חזה עוף") so it can be matched against a fridge inventory; keep the original wording in raw. ' +
  '(3) u must be one of: יחידות, ק״ג, גרם, ליטר. Convert kg/g/l/ml when possible (250 מ"ל = 0.25 ליטר); cups, tablespoons and teaspoons are NOT units here: put them in "basics" as short text and still list the ingredient with q=1,u="יחידות" only if it is a main ingredient. If a quantity is missing use q=1,u="יחידות". ' +
  '(4) steps: one short sentence per step, no leading numbering, in the language of the recipe. (5) cats: up to 4 keys from the allowed list provided by the user message. (6) confidence: 0..1 for how readable the image was.';
function cleanRecipe(d, allowed) {
  if (!d || typeof d !== 'object') return null;
  const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const ing = (Array.isArray(d.ing) ? d.ing : []).slice(0, 80).map((x) => ({ name: str(x && x.name, 60), q: Number(x && x.q) > 0 ? Math.round(Number(x.q) * 1000) / 1000 : 1, u: UNITS.includes(x && x.u) ? x.u : 'יחידות', raw: str(x && x.raw, 120) })).filter((x) => x.name);
  const steps = (Array.isArray(d.steps) ? d.steps : []).slice(0, 60).map((x) => str(x, 400).replace(/^\d+[.)]\s*/, '')).filter(Boolean);
  const cats = (Array.isArray(d.cats) ? d.cats : []).filter((k) => allowed.length ? allowed.includes(k) : typeof k === 'string').slice(0, 4);
  return { is_recipe: d.is_recipe !== false && (ing.length > 0 || steps.length > 0), title: str(d.title, 80), cats, time: Number(d.time) > 0 ? Math.min(1440, Math.round(d.time)) : 30, serv: Number(d.serv) > 0 ? Math.min(100, Math.round(d.serv)) : 4, ing, basics: str(d.basics, 300), steps, confidence: Math.max(0, Math.min(1, Number(d.confidence) || 0)) };
}
function parseJson(t) {
  const s = String(t || '').replace(/```json|```/gi, '').trim(), a = s.indexOf('{'), z = s.lastIndexOf('}');
  if (a < 0 || z <= a) return null;
  try { return JSON.parse(s.slice(a, z + 1)); } catch (e) { return null; }
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.ANTHROPIC_API_KEY;
  if (req.method === 'GET') return res.status(200).json({ ok: !!key });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!key) return res.status(503).json({ error: 'not_configured' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x', now = Date.now();
  let b;
  try { b = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); } catch (e) { return res.status(400).json({ error: 'bad_json' }); }
  const imgMode = b.mode === 'recipe_image', bucket = imgMode ? hitsImg : hits, cap = imgMode ? 40 : 12;
  const arr = (bucket.get(ip) || []).filter((t) => now - t < 60000); arr.push(now); bucket.set(ip, arr);
  if (arr.length > cap) { res.setHeader('Retry-After', '10'); return res.status(429).json({ error: 'rate_limited' }); }
  if (imgMode) {
    const im = Array.isArray(b.images) ? b.images[0] : null;
    if (!im || !im.b64) return res.status(400).json({ error: 'no_image' });
    const mime = String(im.mime || 'image/jpeg');
    if (!MIMES.includes(mime)) return res.status(415).json({ error: 'mime' });
    if (String(im.b64).length > 4.2e6) return res.status(413).json({ error: 'too_large' });
    const allowed = String(b.cats || '').split(',').map((x) => x.split('=')[0].trim()).filter(Boolean);
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-sonnet-4-5', max_tokens: 2500, temperature: 0, system: RECIPE_SYSTEM, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mime, data: String(im.b64) } }, { type: 'text', text: 'Extract the recipe from this image. Allowed cats: ' + (String(b.cats || '').slice(0, 1500) || 'none') + '. File name hint: ' + String(b.hint || '').slice(0, 120) }] }] }) });
      if (!r.ok) { if (r.status === 429) res.setHeader('Retry-After', '10'); return res.status(r.status === 429 ? 429 : 502).json({ error: 'upstream' }); }
      const j = await r.json(), text = j && j.content && j.content[0] && j.content[0].text || '';
      const data = cleanRecipe(parseJson(text), allowed);
      if (!data) return res.status(422).json({ error: 'unreadable' });
      return res.status(200).json({ data, text });
    } catch (e) { return res.status(500).json({ error: 'server' }); }
  }
  try {
    const prompt = String(b.prompt || '').slice(0, 20000), imgs = Array.isArray(b.images) ? b.images.slice(0, 3) : [];
    if (!prompt) return res.status(400).json({ error: 'empty' });
    const content = [...imgs.map((i) => ({ type: 'image', source: { type: 'base64', media_type: String(i.mime || 'image/jpeg'), data: String(i.b64 || '') } })), { type: 'text', text: prompt }];
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-sonnet-4-5', max_tokens: 4096, messages: [{ role: 'user', content }] }) });
    if (!r.ok) return res.status(r.status === 429 ? 429 : 502).json({ error: 'upstream' });
    const j = await r.json();
    return res.status(200).json({ text: j && j.content && j.content[0] && j.content[0].text || '' });
  } catch (e) { return res.status(500).json({ error: 'server' }); }
};
module.exports._test = { cleanRecipe, parseJson };
