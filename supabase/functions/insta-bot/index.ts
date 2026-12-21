// Ayanokoji Instagram bot. Developer, creator, owner: Paras Sharma
import { Buffer } from "node:buffer";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { PERSONA } from "./persona.js";

const env = (k: string) => Deno.env.get(k) ?? "";
const NEEDED = ["META_APP_SECRET", "IG_ACCESS_TOKEN", "IG_ID", "IG_VERIFY_TOKEN", "GROQ_API_KEY", "ADMIN_CODE"];
const GROQ = "https://api.groq.com/openai/v1";

// Token galti se IG_VERIFY_TOKEN mein save ho gaya ho to wahan se lo
const igToken = () =>
  env("IG_ACCESS_TOKEN") || (env("IG_VERIFY_TOKEN").startsWith("EAA") ? env("IG_VERIFY_TOKEN") : "");

// Token jaanchta hai aur account ko app se jodta hai. Koi secret wapas nahi jata.
async function setup() {
  if (!igToken()) return "token nahi mila";
  const res = await fetch(`https://graph.facebook.com/v25.0/${env("IG_ID")}/subscribed_apps?subscribed_fields=messages`, {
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
// true sirf pehli baar: Meta ek message dobara bhej sakta hai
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
async function send(id: string, text: string) {
  const out = clip(text);
  // Echo se pehle likho, taaki bot apne message ko owner ka na samjhe
  const sent = (await load(`sent:${id}`)) ?? [];
  await save(`sent:${id}`, [...sent, hash(out)].slice(-20));
  const res = await fetch(`https://graph.facebook.com/v25.0/${env("IG_ID")}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${igToken()}` },
    body: JSON.stringify({ recipient: { id }, message: { text: out } }),
  });
  if (!res.ok) throw new Error(`Send ${res.status} ${await res.text()}`);
}

async function command(user: string, text: string) {
  const [first, ...rest] = text.trim().split(/\s+/);
  const cmd = first.toLowerCase();
  const state = (await load("state")) ?? { active: true, admin: null };

  if (cmd === "/login") {
    const tries = ((await load(`tries:${user}`)) ?? []).filter((t: number) => Date.now() - t < 3_600_000);
    if (tries.length >= 5) return true;
    const code = env("ADMIN_CODE");
    if (!code || !timingSafeEqual(Buffer.from(hash(rest.join(" "))), Buffer.from(hash(code)))) {
      await save(`tries:${user}`, [...tries, Date.now()]);
      await send(user, "Galat code.");
      return true;
    }
    await save("state", { active: true, admin: user });
    await send(user, "Login ho gaya. Bot active hai. Code wala message unsend kar do.");
    return true;
  }
  if (cmd === "/logout") {
    if (state.admin === user) {
      await save("state", { active: false, admin: null });
      await send(user, "Logout. Bot band hai.");
    }
    return true;
  }
  if (!state.active) return true; // logout ke baad sab chup

  if (cmd === "/help") await send(user, "/train - practice\n/stop 30 - 30 minute chup\n/start - wapas\n/reset - purani baat hatao");
  else if (cmd === "/stop") {
    const mins = Math.min(Math.max(parseInt(rest[0], 10) || 60, 1), 1440);
    await save(`pause:${user}`, Date.now() + mins * 60_000);
    await send(user, `Theek hai. ${mins} minute chup rahunga. Wapas bulana ho to /start.`);
  } else if (cmd === "/start") {
    await save(`pause:${user}`, 0);
    await send(user, "Main Paras Sharma ka banaya AI bot hoon. Bolo, kya kaam hai.");
  } else if (cmd === "/reset") {
    await save(`chat:${user}`, []);
    await send(user, "Pichhli baatein hata di.");
  } else return false;
  return true;
}

async function loadPhoto(url: string) {
  const res = await fetch(url);
  const type = res.headers.get("content-type")?.split(";")[0] ?? "";
  if (!res.ok || !type.startsWith("image/")) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > 3 * 1024 * 1024) return null;
  return { type: "image_url", image_url: { url: `data:${type};base64,${bytes.toString("base64")}` } };
}

async function handle(event: any) {
  const msg = event.message;
  if (!msg || msg.is_deleted || !(await claim(msg.mid))) return;

  if (msg.is_echo) {
    // Owner ne khud reply kiya: us chat mein 30 minute chup
    const to = event.recipient?.id;
    if (to && msg.text && !msg.text.startsWith("/") && !((await load(`sent:${to}`)) ?? []).includes(hash(msg.text))) {
      await save(`pause:${to}`, Date.now() + 30 * 60_000);
    }
    return;
  }

  const user = event.sender.id;
  if (msg.text && (await command(user, msg.text))) return;
  if ((await load("state"))?.active === false) return;
  if (((await load(`pause:${user}`)) ?? 0) > Date.now()) return;

  const times = ((await load(`rate:${user}`)) ?? []).filter((t: number) => Date.now() - t < 60_000);
  if (times.length >= 15) return;
  await save(`rate:${user}`, [...times, Date.now()]);

  const parts: any[] = [];
  if (msg.text) {
    const train = msg.text.trim().toLowerCase() === "/train";
    parts.push({ type: "text", text: train ? "Mujhe ek chhoti practice situation do (logic, decision ya emotion control) aur mere jawab ka intezaar karo." : msg.text });
  }
  for (const a of msg.attachments ?? []) {
    const photo = a.type === "image" && a.payload?.url ? await loadPhoto(a.payload.url).catch(() => null) : null;
    parts.push(photo ?? { type: "text", text: `[User ne ${a.type} bheja. Tumne use dekha nahi. Chhota reply do, dekhne ka daava mat karo.]` });
    if (a.payload?.title) parts.push({ type: "text", text: `Caption: ${a.payload.title}` });
  }
  if (!parts.length) return;

  const past = (await load(`chat:${user}`)) ?? [];
  const res = await fetch(`${GROQ}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("GROQ_API_KEY")}` },
    body: JSON.stringify({
      model: env("GROQ_MODEL") || "qwen/qwen3.8-27b",
      reasoning_format: "hidden",
      temperature: 0.6,
      messages: [{ role: "system", content: PERSONA }, ...past, { role: "user", content: parts }],
    }),
  });
  let reply = "";
  if (res.ok) reply = (await res.json()).choices?.[0]?.message?.content?.trim() ?? "";
  else console.error("Groq", res.status, await res.text());
  if (!reply) return send(user, "Abhi jawab nahi ban paya. Thodi der mein dobara bhejo.");

  await send(user, reply);
  const said = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n") || "[photo bheji]";
  await save(`chat:${user}`, [...past, { role: "user", content: said }, { role: "assistant", content: reply }].slice(-16));
}

// Webhook na aaye to polling: har 12 second mein naye DM khud check karo.
// claim() dedupe karta hai, is liye webhook aur polling dono se duplicate reply nahi jayega.
const BOOT = Date.now();
async function graph(path: string) {
  const res = await fetch(`https://graph.facebook.com/v25.0/${path}`, {
    headers: { Authorization: `Bearer ${igToken()}` },
  });
  if (!res.ok) throw new Error(`Graph ${res.status} ${await res.text()}`);
  return res.json();
}
async function poll() {
  if (!igToken() || !env("IG_ID")) return;
  const convs = await graph(`${env("IG_ID")}/conversations?platform=instagram&fields=id,updated_time&limit=20`);
  for (const conv of convs.data ?? []) {
    if (Date.parse(conv.updated_time) < BOOT - 120_000) continue;
    const msgs = await graph(`${conv.id}/messages?fields=id,created_time,from,message&limit=5`);
    for (const m of (msgs.data ?? []).reverse()) {
      if (!m.message || m.from?.id === env("IG_ID")) continue;
      if (Date.parse(m.created_time) < BOOT - 120_000) continue;
      await handle({
        sender: { id: m.from.id },
        recipient: { id: env("IG_ID") },
        message: { mid: m.id, text: m.message },
      }).catch((err) => console.error("poll handle", err.message));
    }
  }
}
setInterval(() => poll().catch((err) => console.error("poll", err.message)), 12_000);
console.log("Polling chalu");

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (url.pathname.endsWith("/privacy")) {
    return new Response("Privacy: Ye AI bot reply banane ke liye aapke DM aur photo Groq ko bhejta hai. Haal ki chat history Supabase database mein rehti hai aur /reset se hata sakte hain. Data becha nahi jata. Sampark: owner Paras Sharma ko DM karein.");
  }
  if (req.method === "GET" && url.pathname.endsWith("/setup")) return new Response(await setup());
  if (req.method === "GET") {
    const token = env("IG_VERIFY_TOKEN");
    if (token && url.searchParams.get("hub.verify_token") === token) return new Response(url.searchParams.get("hub.challenge"));
    const missing = NEEDED.filter((k) => (k === "IG_ACCESS_TOKEN" ? !igToken() : !env(k)));
    return new Response(missing.length ? `Bot deployed. Secrets baaki: ${missing.length}` : "Bot chal raha hai");
  }
  const raw = await req.text();
  const secret = env("META_APP_SECRET");
  const expected = Buffer.from("sha256=" + createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(req.headers.get("x-hub-signature-256") ?? "");
  if (!secret || got.length !== expected.length || !timingSafeEqual(got, expected)) {
    return new Response("bad signature", { status: 401 });
  }
  const events = (JSON.parse(raw).entry ?? []).flatMap((e: any) => e.messaging ?? []);
  // Meta ko turant ok, kaam peeche
  const work = (async () => {
    for (const e of events) await handle(e).catch((err) => console.error(err.message));
  })();
  // @ts-ignore Supabase deta hai
  EdgeRuntime.waitUntil(work);
  return new Response("ok");
});
