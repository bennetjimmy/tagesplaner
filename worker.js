// Tagesplaner – Notification Worker (Cloudflare)
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST,DELETE,GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,X-Secret',
  'Content-Type': 'application/json'
};
const ok  = d => new Response(JSON.stringify(d), { headers: CORS });
const err = (d,s) => new Response(JSON.stringify({error:d}), { status:s||400, headers: CORS });

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status:204, headers:CORS });
    if (request.headers.get('X-Secret') !== env.API_SECRET) return err('Unauthorized', 401);

    const url = new URL(request.url);
    try {
      // POST /schedule
      if (request.method === 'POST' && url.pathname === '/schedule') {
        const { id, title, body, sendAt } = await request.json();
        if (!id||!title||!sendAt) return err('Missing: id, title, sendAt');
        const exp = Math.floor(new Date(sendAt).getTime()/1000) + 10800;
        await env.KV.put('n:'+id, JSON.stringify({title, body:body||title, sendAt}), {expiration:exp});
        return ok({ok:true, id});
      }
      // DELETE /schedule/:id
      if (request.method === 'DELETE' && url.pathname.startsWith('/schedule/')) {
        await env.KV.delete('n:'+url.pathname.split('/').pop());
        return ok({ok:true});
      }
      // POST /test
      if (request.method === 'POST' && url.pathname === '/test') {
        await ntfy(env, '🎯 Test erfolgreich!', 'Tagesplaner-Benachrichtigungen funktionieren ✓');
        return ok({ok:true});
      }
      // GET /pending (debug)
      if (request.method === 'GET' && url.pathname === '/pending') {
        const {keys} = await env.KV.list({prefix:'n:'});
        const items = [];
        for (const k of keys) { const v=await env.KV.get(k.name); if(v) items.push(JSON.parse(v)); }
        return ok({count:items.length, items});
      }
      return err('Not found', 404);
    } catch(e) { return err(e.message, 500); }
  },

  async scheduled(event, env) {
    const now = Date.now();
    const {keys} = await env.KV.list({prefix:'n:'});
    for (const key of keys) {
      const raw = await env.KV.get(key.name);
      if (!raw) continue;
      let n; try { n = JSON.parse(raw); } catch(e) { continue; }
      const t = new Date(n.sendAt).getTime();
      if (t <= now + 150_000 && t > now - 300_000) {
        try {
          await ntfy(env, n.title, n.body || n.title);
          await env.KV.delete(key.name);
        } catch(e) { console.error('ntfy error:', e.message); }
      }
    }
  }
};

async function ntfy(env, title, body) {
  const topic = env.NTFY_TOPIC;
  if (!topic) throw new Error('NTFY_TOPIC not set');
  const r = await fetch('https://ntfy.sh/'+topic, {
    method: 'POST',
    headers: { 'Title': title, 'Priority': 'high', 'Tags': 'bell,spiral_notepad', 'Content-Type': 'text/plain' },
    body
  });
  if (!r.ok) throw new Error('ntfy HTTP '+r.status);
}
