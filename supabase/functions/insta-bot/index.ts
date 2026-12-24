// Paras Bot Instagram bot — REEL-ONLY mode (official Meta Developer API).
// Developer, creator, owner: Paras Sharma
// Rule: DM mein sirf bheji hui reel par reply. Normal text / faltu
// conversation / photo / voice / story mention par bilkul chup (seen bhi nahi).
// Owner control sirf owner ke liye: !bot on | !bot off | !bot status
// (pehli baar owner banne ke liye /login <ADMIN_CODE>).
import { Buffer } from "node:buffer";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { PERSONA } from "./persona.js";
import { decide, parseOwnerCommand, reelAttachments, reelCaption, fallbackReply } from "./reel-only.js";

const env = (k: string) => Deno.env.get(k) ?? "";
const NEEDED = ["META_APP_SECRET", "IG_ACCESS_TOKEN", "IG_ID", "IG_VERIFY_TOKEN", "GROQ_API_KEY", "ADMIN_CODE"];
const GROQ = "https://api.groq.com/openai/v1";
const GRAPH = "https://graph.facebook.com/v25.0";
let backoffUntil = 0, backoffMs = 60_000;
function noteRateLimit(text: string) {
  if (/"code":\s*(4|17|32|613)\b|request limit|rate limit/i.test(text)) {
    backoffUntil = Date.now() + backoffMs;
    console.error("rate limit, backoff", backoffMs / 1000, "s");
    backoffMs = Math.min(backoffMs * 2, 900_000);
    return true;
  }
  return false;
}
const igToken = () =>
  env("IG_ACCESS_TOKEN") || (env("IG_VERIFY_TOKEN").startsWith("EAA") ? env("IG_VERIFY_TOKEN") : "");

async function setup() {
  if (!igToken()) return "token nahi mila";
  const res = await fetch(`${GRAPH}/${env("IG_ID")}/subscribed_apps?subscribed_fields=messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${igToken()}` },
  });
  const body = await res.json().catch(() => ({}));
  const source = env("IG_ACCESS_TOKEN") ? "IG_ACCESS_TOKEN" : "IG_VERIFY_TOKEN";
  return `token: ${source} | subscribe: ${res.status} ${body.success ? "success" : `code ${body.error?.code} ${body.error?.message ?? ""}`}`;
}

function dbHeaders(prefer = "") {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: prefer };
}
const table = () => `${env("SUPABASE_URL")}/rest/v1/bot_state`;
async function load(key: string) {
  const res = await fetch(`${table()}?key=eq.${encodeURIComponent(key)}&select=value`, { headers: dbHeaders() });
  if (!res.ok) throw new Error(`DB load ${res.status}`);
  return (await res.json())[0]?.value ?? null;
}
async function save(key: string, value: unknown) {
  const res = await fetch(table(), { method: "POST", headers: dbHeaders("resolution=merge-duplicates"), body: JSON.stringify({ key, value }) });
  if (!res.ok) throw new Error(`DB save ${res.status}`);
}
// true sirf pehli baar: Meta ek hi webhook dobara bhej sakta hai, double reply nahi jayega
async function claim(mid: string) {
  const res = await fetch(table(), { method: "POST", headers: dbHeaders(), body: JSON.stringify({ key: `mid:${mid}`, value: Date.now() }) });
  if (res.status === 409) return false;
  if (!res.ok) throw new Error(`DB claim ${res.status}`);
  return true;
}
const hash = (v: string) => createHash("sha256").update(v).digest("hex");

function clip(text: string) {
  const chars = Array.from(text);
  while (Buffer.byteLength(chars.join("")) > 990) chars.pop();
  return chars.join("");
}
async function send(id: string, text: string, attempt = 0): Promise<void> {
  const out = clip(text);
  const res = await fetch(`${GRAPH}/${env("IG_ID")}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${igToken()}` },
    body: JSON.stringify({ recipient: { id }, message: { text: out } }),
  });
  if (!res.ok) {
    const t = await res.text();
    if (noteRateLimit(t) && attempt < 6) {
      const wait = Math.max(5_000, backoffUntil - Date.now()) + 2_000;
      console.error(`send retry ${attempt + 1} in ${Math.round(wait / 1000)}s`);
      setTimeout(() => send(id, text, attempt + 1).catch((e) => console.error("send retry fail", e.message)), wait);
      return;
    }
    throw new Error(`Send ${res.status} ${t}`);
  }
  backoffMs = 60_000;
}
// Official sender_action: mark_seen / typing_on (sirf reel par bulaya jata hai)
async function senderAction(id: string, action: string) {
  await fetch(`${GRAPH}/${env("IG_ID")}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${igToken()}` },
    body: JSON.stringify({ recipient: { id }, sender_action: action }),
  }).catch(() => {});
}

async function groqReply(messages: any[], maxTokens = 180) {
  const model = env("GROQ_MODEL") || "qwen/qwen3.8-27b";
  const res = await fetch(`${GROQ}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("GROQ_API_KEY")}` },
    body: JSON.stringify({ model, ...(model.startsWith("qwen/") ? { reasoning_effort: "none", reasoning_format: "hidden" } : {}), temperature: 0.6, max_tokens: maxTokens, messages }),
  });
  if (!res.ok) { console.error("Groq", res.status, await res.text()); return ""; }
  return (await res.json()).choices?.[0]?.message?.content?.trim() ?? "";
}

async function loadPhoto(url: string) {
  const res = await fetch(url);
  const type = res.headers.get("content-type")?.split(";")[0] ?? "";
  if (!res.ok || !type.startsWith("image/")) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > 3 * 1024 * 1024) return null;
  return { type: "image_url", image_url: { url: `data:${type};base64,${bytes.toString("base64")}` } };
}

async function ownerCommand(user: string, text: string) {
  const cmd = parseOwnerCommand(text);
  const state = (await load("state")) ?? { active: true, admin: null };
  const isOwner = state.admin === user || (env("OWNER_IGSID") && env("OWNER_IGSID") === user);
  if (cmd === "login") {
    const tries = ((await load(`tries:${user}`)) ?? []).filter((t: number) => Date.now() - t < 3_600_000);
    if (tries.length >= 5) return;
    const code = env("ADMIN_CODE");
    const given = text.trim().split(/\s+/).slice(1).join(" ");
    if (!code || !timingSafeEqual(Buffer.from(hash(given)), Buffer.from(hash(code)))) {
      await save(`tries:${user}`, [...tries, Date.now()]); // galat code par chup, faltu reply nahi
      return;
    }
    await save("state", { active: true, admin: user });
    await send(user, "Login ho gaya. Reel-only bot active hai. Code wala message unsend kar do.");
    return;
  }
  if (!isOwner || !cmd) return; // owner ke alawa kisi ke command par chup
  if (cmd === "on") { await save("state", { ...state, active: true }); await send(user, "Bot ON hai. Sirf reel par reply karega."); }
  else if (cmd === "off") { await save("state", { ...state, active: false }); await send(user, "Bot OFF hai."); }
  else if (cmd === "status") await send(user, state.active === false ? "Bot OFF hai." : "Bot ON hai. Sirf reel par reply karega, baaki sab par chup.");
}

async function handle(event: any) {
  const msg = event.message;
  if (!msg || !msg.mid || msg.is_deleted || msg.is_echo) return;
  const user = event.sender?.id;
  if (!user) return;
  if (!(await claim(msg.mid))) return; // duplicate webhook -> double reply nahi

  const state = (await load("state")) ?? { active: true, admin: null };
  const isOwner = state.admin === user || (env("OWNER_IGSID") && env("OWNER_IGSID") === user);
  const action = decide(event, { isOwner });
  if (action === "ignore") return; // faltu conversation: na seen, na reply
  if (action === "owner-command") { await ownerCommand(user, msg.text ?? ""); return; }

  // Yahan sirf reel aati hai
  if (state.active === false) return;
  const times = ((await load(`rate:${user}`)) ?? []).filter((t: number) => Date.now() - t < 60_000);
  if (times.length >= 10) return;
  save(`rate:${user}`, [...times, Date.now()]).catch(() => {});

  senderAction(user, "mark_seen"); // seen sirf reel par
  const caption = reelCaption(msg);
  const parts: any[] = [];
  for (const a of reelAttachments(msg)) {
    const previewUrl = a.payload?.preview ?? a.payload?.thumbnail_url;
    const preview = previewUrl ? await loadPhoto(previewUrl).catch(() => null) : null;
    if (preview) parts.push(preview);
  }
  const seenBefore = await load(`seen:${user}`);
  parts.push({
    type: "text",
    text: `[User ne DM mein reel bheji hai. Official payload mein ${caption ? `caption mila: "${caption}"` : "caption nahi mila"}${parts.length ? ", thumbnail photo upar hai" : ", thumbnail bhi nahi mila"}. Poori reel tumne nahi dekhi — "reel dekh li" ka jhootha daava kabhi mat karo. Sirf caption/thumbnail se jo samajh aaye usi par chhota natural Ayanokoji-style react karo, aur aakhir mein ek chhota sawaal puchho ki use kya pasand aaya. 2-3 line se zyada nahi.]`,
  });
  let reply = await groqReply([
    { role: "system", content: PERSONA + "\nREEL-ONLY MODE: Tum sirf bheji hui reel par reply karte ho. Normal baatcheet par tum chup rehte ho, isliye baat aage badhane ki koshish mat karo." },
    { role: "user", content: parts },
  ]);
  if (!reply) reply = fallbackReply(caption);
  if (!seenBefore) {
    save(`seen:${user}`, Date.now()).catch(() => {});
    reply = `Salaam, main Paras Bot hoon, Paras Sharma ka banaya AI agent. Main sirf bheji hui reel par reply karta hoon.\n${reply}`;
  }
  await send(user, reply);
}

// Webhook ke saath halki polling fallback (webhook miss ho jaye to).
// Reel-only rule yahan bhi wahi hai: handle() normal text ko ignore karta hai.
const BOOT = Date.now();
async function graph(path: string) {
  const res = await fetch(`${GRAPH}/${path}`, { headers: { Authorization: `Bearer ${igToken()}` } });
  if (!res.ok) { const t = await res.text(); noteRateLimit(t); throw new Error(`Graph ${res.status} ${t}`); }
  return res.json();
}
let polling = false;
const convSeen = new Map<string, string>();
const midSeen = new Set<string>();
let lastActivity = 0;
async function pollInner() {
  const convs = await graph(`${env("IG_ID")}/conversations?platform=instagram&fields=id,updated_time&limit=10`);
  for (const conv of convs.data ?? []) {
    if (Date.parse(conv.updated_time) < BOOT - 120_000) continue;
    if (convSeen.get(conv.id) === conv.updated_time) continue;
    convSeen.set(conv.id, conv.updated_time);
    const msgs = await graph(`${conv.id}/messages?fields=id,created_time,from,message,attachments,shares&limit=3`);
    for (const m of (msgs.data ?? []).reverse()) {
      if (m.from?.id === env("IG_ID") || midSeen.has(m.id)) continue;
      midSeen.add(m.id); if (midSeen.size > 500) midSeen.clear();
      if (Date.parse(m.created_time) < BOOT - 120_000) continue;
      const atts = [...(m.attachments?.data ?? []), ...(m.shares?.data ?? [])].map((a: any) => {
        const url = a.file_url ?? a.image_data?.url ?? a.video_data?.url ?? a.link ?? "";
        const isReel = /instagram\.com\/(reel|reels)\//i.test(url) || a.video_data?.id && a.name === "reel";
        return {
          type: isReel ? "ig_reel" : a.mime_type?.startsWith("image/") ? "image" : a.mime_type?.startsWith("audio/") ? "audio" : "share",
          payload: { url, preview: a.video_data?.preview_url ?? a.image_data?.preview_url, title: a.name ?? a.title },
        };
      });
      lastActivity = Date.now();
      await handle({
        sender: { id: m.from.id, username: m.from.username },
        recipient: { id: env("IG_ID") },
        message: { mid: m.id, text: m.message, attachments: atts },
      }).catch((err) => console.error("poll handle", err.message));
    }
  }
}
(async function pollLoop() {
  for (;;) {
    if (!polling && igToken() && env("IG_ID")) {
      polling = true;
      await pollInner().catch((err) => console.error("poll", err.message));
      polling = false;
    }
    const interval = Date.now() - lastActivity < 120_000 ? 3_000 : 8_000;
    await new Promise((r) => setTimeout(r, Math.max(interval, backoffUntil - Date.now())));
  }
})();

console.log("Reel-only bot chalu");

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (url.pathname.endsWith("/privacy")) {
    return new Response("Privacy: Ye AI bot sirf DM mein bheji gayi reel par reply karta hai. Reply banane ke liye reel ka caption/thumbnail Groq ko jata hai. Normal baatcheet par bot chup rehta hai. Data becha nahi jata. Sampark: owner Paras Sharma ko DM karein.");
  }
  if (req.method === "GET" && url.pathname.endsWith("/setup")) return new Response(await setup());
  if (req.method === "GET") {
    const token = env("IG_VERIFY_TOKEN");
    if (token && url.searchParams.get("hub.verify_token") === token) return new Response(url.searchParams.get("hub.challenge"));
    const missing = NEEDED.filter((k) => (k === "IG_ACCESS_TOKEN" ? !igToken() : !env(k)));
    return new Response(missing.length ? `Bot deployed. Secrets baaki: ${missing.length}` : "Reel-only bot chal raha hai");
  }
  const raw = await req.text();
  const secret = env("META_APP_SECRET");
  const expected = Buffer.from("sha256=" + createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(req.headers.get("x-hub-signature-256") ?? "");
  if (!secret || got.length !== expected.length || !timingSafeEqual(got, expected)) {
    return new Response("bad signature", { status: 401 });
  }
  const events = (JSON.parse(raw).entry ?? []).flatMap((e: any) => e.messaging ?? []);
  const work = (async () => {
    for (const e of events) await handle(e).catch((err) => console.error(err.message));
  })();
  // @ts-ignore Supabase deta hai
  EdgeRuntime.waitUntil(work);
  return new Response("ok");
});
