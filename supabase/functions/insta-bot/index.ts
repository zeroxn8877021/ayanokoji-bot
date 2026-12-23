// Paras Bot Instagram bot. Developer, creator, owner: Paras Sharma
import { Buffer } from "node:buffer";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { PERSONA } from "./persona.js";

const env = (k: string) => Deno.env.get(k) ?? "";
const NEEDED = ["META_APP_SECRET", "IG_ACCESS_TOKEN", "IG_ID", "IG_VERIFY_TOKEN", "GROQ_API_KEY", "ADMIN_CODE"];
const GROQ = "https://api.groq.com/openai/v1";
// Rate limit aaye to khud dheere ho jao, bot band na ho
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
async function send(id: string, text: string, attempt = 0): Promise<void> {
  const out = clip(text);
  // Echo se pehle likho, taaki bot apne message ko owner ka na samjhe
  load(`sent:${id}`).then((sent) => save(`sent:${id}`, [...(sent ?? []), hash(out)].slice(-20))).catch(() => {});
  const res = await fetch(`https://graph.facebook.com/v25.0/${env("IG_ID")}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${igToken()}` },
    body: JSON.stringify({ recipient: { id }, message: { text: out } }),
  });
  if (!res.ok) {
    const t = await res.text();
    // Limit lage to reply kho mat do: backoff ke baad khud dobara bhejo (6 baar tak)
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

  if (cmd === "/help") await send(user, "/train - practice\n/mode dost|study|funny - andaaz badlo\n/remind 10 kaam - 10 minute baad yaad dilao\n/translate text - Hindi/English badlo\n/summary - purani baat ka summary\n/stop 30 - 30 minute chup\n/start - wapas\n/reset - purani baat hatao");
  else if (cmd === "/report") {
    if (state.admin !== user) await send(user, "Report sirf admin ke liye hai. Pehle /login karo.");
    else {
      const st = (await load(`stats:${new Date().toISOString().slice(0, 10)}`)) ?? { count: 0, users: [] };
      await send(user, `Aaj ki report: ${st.count} message, ${st.users.length} user.`);
    }
  }
  else if (cmd === "/mode") {
    const mode = ["dost", "study", "funny"].includes(rest[0]?.toLowerCase()) ? rest[0].toLowerCase() : "dost";
    await save(`mode:${user}`, mode);
    await send(user, `Mode ${mode} ho gaya.`);
  } else if (cmd === "/remind") {
    const mins = Math.min(Math.max(parseInt(rest[0], 10) || 10, 1), 10080);
    const text = rest.slice(1).join(" ") || "yaad karo";
    const all = (await load("reminders")) ?? [];
    await save("reminders", [...all, { user, text, at: Date.now() + mins * 60_000 }].slice(-200));
    await send(user, `Theek hai. ${mins} minute baad yaad dila dunga: ${text}`);
  } else if (cmd === "/translate") {
    const text = rest.join(" ");
    if (!text) await send(user, "/translate ke baad text likho.");
    else {
      const out = await groqReply([{ role: "system", content: "Text Hindi/Hinglish mein ho to English mein, English mein ho to Hinglish mein translate karo. Sirf translation do." }, { role: "user", content: text }]);
      await send(user, out || "Translate nahi ho paya.");
    }
  } else if (cmd === "/summary") {
    const past = (await load(`chat:${user}`)) ?? [];
    if (!past.length) await send(user, "Abhi koi purani baat nahi hai.");
    else {
      const out = await groqReply([{ role: "system", content: "Chat ka chhota summary Hinglish mein 3 line mein do." }, ...past]);
      await send(user, out || "Summary nahi ban paya.");
    }
  } else if (cmd === "/stop") {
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


const SPAM = ["gali", "bc", "mc", "chutiya", "madarchod", "bhenchod", "free followers", "earn money", "crypto giveaway"];
async function transcribe(url: string) {
  const res = await fetch(url);
  if (!res.ok) return "";
  const form = new FormData();
  form.append("file", new Blob([await res.arrayBuffer()]), "voice.mp4");
  form.append("model", "whisper-large-v3-turbo");
  const out = await fetch(`${GROQ}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${env("GROQ_API_KEY")}` }, body: form });
  return out.ok ? ((await out.json()).text ?? "") : "";
}
async function linkText(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) return "";
  const html = (await res.text()).slice(0, 200_000);
  return html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 2000);
}
async function reactLove(id: string, mid: string) {
  await fetch(`https://graph.facebook.com/v25.0/${env("IG_ID")}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${igToken()}` },
    body: JSON.stringify({ recipient: { id }, sender_action: "react", payload: { message_id: mid, reaction: "love" } }),
  }).then(async (r) => { if (!r.ok) console.error("react", r.status, await r.text()); }).catch((e) => console.error("react", e.message));
}
async function senderAction(id: string, action: string) {
  await fetch(`https://graph.facebook.com/v25.0/${env("IG_ID")}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${igToken()}` },
    body: JSON.stringify({ recipient: { id }, sender_action: action }),
  }).catch(() => {});
}
async function groqReply(messages: any[], maxTokens = 220) {
  const model = env("GROQ_MODEL") || "qwen/qwen3.8-27b";
  const res = await fetch(`${GROQ}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("GROQ_API_KEY")}` },
    // reasoning band = jawab tez; sirf qwen model par ye setting surakshit hai
    body: JSON.stringify({ model, ...(model.startsWith("qwen/") ? { reasoning_effort: "none", reasoning_format: "hidden" } : {}), temperature: 0.6, max_tokens: maxTokens, messages }),
  });
  if (!res.ok) { console.error("Groq", res.status, await res.text()); return ""; }
  return (await res.json()).choices?.[0]?.message?.content?.trim() ?? "";
}
async function handle(event: any) {
  if (event.mention && event.sender?.id) { await send(event.sender.id, "Story mention ke liye shukriya. Main Paras Bot hoon."); return; }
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
  senderAction(user, "mark_seen"); // seen turant, reply ko nahi rokta
  if (msg.text?.trim().toLowerCase().startsWith("/message")) {
    const body = msg.text.trim().slice(8).trim();
    if (!body) { await send(user, "Owner ko message bhejna hai to yaha type karo:\n/message tumhari baat yaha likho"); return; }
    const inbox = (await load("owner_inbox")) ?? [];
    await save("owner_inbox", [...inbox, { user, username: event.sender?.username ?? "", text: body, at: Date.now() }].slice(-100));
    const ownerChat = await load("tg_owner_chat");
    if (ownerChat && env("TG_BOT_TOKEN")) await tgCall("sendMessage", { chat_id: ownerChat, text: `Owner ke liye message (${event.sender?.username ?? user}): ${body}` }).catch(() => {});
    await send(user, "Tumhara message owner Paras Sharma tak pahuncha diya hai.");
    return;
  }
  const [stateNow, pauseUntil, rateRaw, seenBefore, profileRaw, pastRaw, modeRaw] = await Promise.all([
    load("state"), load(`pause:${user}`), load(`rate:${user}`), load(`seen:${user}`),
    load(`profile:${user}`), load(`chat:${user}`), load(`mode:${user}`),
  ]);
  if (stateNow?.active === false) return;
  if ((pauseUntil ?? 0) > Date.now()) return;
  const times = (rateRaw ?? []).filter((t: number) => Date.now() - t < 60_000);
  if (times.length >= 15) return;
  save(`rate:${user}`, [...times, Date.now()]).catch(() => {});
  const lower = (msg.text ?? "").toLowerCase();
  if (SPAM.some((w) => lower.includes(w))) return;
  const day = new Date().toISOString().slice(0, 10);
  load(`stats:${day}`).then((stats) => save(`stats:${day}`, { count: (stats?.count ?? 0) + 1, users: [...new Set([...(stats?.users ?? []), user])] })).catch(() => {});
  if (/acha|accha|mast|badhiya|shukriya|thanks|love|❤️|😍|🔥|👍/i.test(msg.text ?? "")) reactLove(user, msg.mid);
  // typing_on call hataya: har Graph call limit ka budget khata hai, seen bacha hai
  if (!seenBefore) {
    save(`seen:${user}`, Date.now()).catch(() => {});
    await send(user, "Salaam! Mera naam Paras Bot hai. Mujhe Paras Sharma ne banaya hai. Bolo, kya kaam hai?");
  }
  const profile = profileRaw ?? {};
  const nameMatch = (msg.text ?? "").match(/mera naam\s+([a-zA-Z]+)/i);
  const likeMatch = (msg.text ?? "").match(/mujhe\s+(.{2,40}?)\s+pasand/i);
  if (nameMatch) profile.name = nameMatch[1];
  if (likeMatch) profile.likes = likeMatch[1];
  if (event.sender?.username) profile.username = event.sender.username;
  save(`profile:${user}`, profile).catch(() => {});

  const parts: any[] = [];
  if (msg.text) {
    const train = msg.text.trim().toLowerCase() === "/train";
    parts.push({ type: "text", text: train ? "Mujhe ek chhoti practice situation do (logic, decision ya emotion control) aur mere jawab ka intezaar karo." : msg.text });
    const url = msg.text.match(/https?:\/\/\S+/)?.[0];
    if (url) { const t = await linkText(url).catch(() => ""); if (t) parts.push({ type: "text", text: `[Link ka content, iska chhota summary do: ${t}]` }); }
  }
  for (const a of msg.attachments ?? []) {
    const photo = a.type === "image" && a.payload?.url ? await loadPhoto(a.payload.url).catch(() => null) : null;
    const preview = !photo && a.payload?.preview ? await loadPhoto(a.payload.preview).catch(() => null) : null;
    if (photo) { parts.push(photo); parts.push({ type: "text", text: "[Photo ko dhyan se dekho: kya dikh raha hai, text ho to padho, mood samjho, phir usi par specific reply do. Generic reply mat do.]" }); }
    else if (preview) { parts.push(preview); parts.push({ type: "text", text: "[Ye reel/video ki thumbnail photo hai. Poori reel nahi dekhi, sirf thumbnail aur caption se samjho. Thumbnail par specific comment karo, poori reel dekhne ka daava mat karo.]" }); }
    else if ((a.type === "audio" || a.type === "voice") && a.payload?.url) {
      const heard = await transcribe(a.payload.url).catch(() => "");
      parts.push({ type: "text", text: heard ? `[Voice note mein user ne kaha: ${heard}] Usi bhasha mein jawab do. Sawaal ho to seedha jawab, baat ho to usi par react karo.` : "[User ne voice note bheja, sun nahi paya. Chhota reply do.]" });
    } else parts.push({ type: "text", text: `[User ne reel/video/post share kiya hai. Reel par dostana comment karo, jaise dost reel dekh kar react karta hai. Kabhi mat bolo "main reel nahi dekh sakta". Caption ya thumbnail ho to usi par baat karo, na ho to reel ke mood par chhota sa react karo aur user se puchho use kya pasand aaya.]` });
    if (a.payload?.title) parts.push({ type: "text", text: `Caption: ${a.payload.title}` });
  }
  if (!parts.length) return;

  const pastAll = pastRaw ?? [];
  const past = pastAll.slice(-12); // prompt chhota = tez, store poori 40 rehti hai
  const mode = modeRaw ?? "dost";
  const modeNote = mode === "study" ? "\nMode study: padhai, plan aur sawaal par focus." : mode === "funny" ? "\nMode funny: halka mazak, dostana." : "\nMode dost: dost ki tarah baat karo.";
  const profileNote = profile.name || profile.likes || profile.username ? `\nUser ki yaad: naam ${profile.name ?? "?"}, username ${profile.username ?? "?"}, pasand ${profile.likes ?? "?"}.` : "";
  const reply = await groqReply([{ role: "system", content: PERSONA + modeNote + profileNote }, ...past, { role: "user", content: parts }]);
  if (!reply) return send(user, "Abhi jawab nahi ban paya. Thodi der mein dobara bhejo.");

  await send(user, reply);
  const said = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n") || "[photo bheji]";
  save(`chat:${user}`, [...pastAll, { role: "user", content: said }, { role: "assistant", content: reply }].slice(-40)).catch(() => {});
}

// Webhook na aaye to polling: khaali samay 8 second, baatcheet chal rahi ho to 3 second (2 minute tak).
// 3 second lagataar polling se 2026-12-23 ko limit (#4) lag gaya tha, is liye adaptive rakha hai.
// claim() dedupe karta hai, is liye webhook aur polling dono se duplicate reply nahi jayega.
const BOOT = Date.now();
async function graph(path: string) {
  const res = await fetch(`https://graph.facebook.com/v25.0/${path}`, {
    headers: { Authorization: `Bearer ${igToken()}` },
  });
  if (!res.ok) { const t = await res.text(); noteRateLimit(t); throw new Error(`Graph ${res.status} ${t}`); }
  return res.json();
}
let polling = false;
async function poll() {
  if (polling || !igToken() || !env("IG_ID")) return;
  polling = true;
  try { await pollInner(); } finally { polling = false; }
}
const convSeen = new Map<string, string>();
const midSeen = new Set<string>();
let lastActivity = 0; // naya message aaye to kuch der tez polling
async function pollInner() {
  const convs = await graph(`${env("IG_ID")}/conversations?platform=instagram&fields=id,updated_time&limit=10`);
  for (const conv of convs.data ?? []) {
    if (Date.parse(conv.updated_time) < BOOT - 120_000) continue;
    if (convSeen.get(conv.id) === conv.updated_time) continue; // kuch naya nahi, call bachao
    convSeen.set(conv.id, conv.updated_time);
    const msgs = await graph(`${conv.id}/messages?fields=id,created_time,from,message,attachments,shares&limit=3`);
    for (const m of (msgs.data ?? []).reverse()) {
      if (m.from?.id === env("IG_ID") || midSeen.has(m.id)) continue;
      midSeen.add(m.id); if (midSeen.size > 500) midSeen.clear();
      const atts = [...(m.attachments?.data ?? []), ...(m.shares?.data ?? [])].map((a: any) => ({
        type: a.mime_type?.startsWith("image/") ? "image" : a.mime_type?.startsWith("audio/") ? "audio" : a.video_data ? "video" : a.image_data ? "image" : "share",
        payload: { url: a.file_url ?? a.image_data?.url ?? a.video_data?.url, preview: a.video_data?.preview_url ?? a.image_data?.preview_url, title: a.name ?? a.title },
      }));
      if (atts.length) console.log("attachment:", atts.map((a: any) => `${a.type} url:${!!a.payload.url} preview:${!!a.payload.preview} title:${!!a.payload.title}`).join(", "));
      if (!m.message && !atts.length) continue; // reel/post share par reply nahi
      if (Date.parse(m.created_time) < BOOT - 120_000) continue;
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
    await poll().catch((err) => console.error("poll", err.message));
    const interval = Date.now() - lastActivity < 120_000 ? 3_000 : 8_000;
    const wait = Math.max(interval, backoffUntil - Date.now());
    await new Promise((r) => setTimeout(r, wait));
  }
})();

async function pollComments() {
  if (!igToken() || !env("IG_ID")) return;
  if ((await load("state"))?.active === false) return;
  const media = await graph(`${env("IG_ID")}/media?fields=id&limit=5`);
  for (const post of media.data ?? []) {
    const comments = await graph(`${post.id}/comments?fields=id,text,username,timestamp&limit=10`);
    for (const c of comments.data ?? []) {
      if (!c.text || c.username === "ze.paras.zx") continue;
      if (Date.parse(c.timestamp) < BOOT - 120_000) continue;
      if (SPAM.some((w) => c.text.toLowerCase().includes(w))) {
        if (await claim(`hide:${c.id}`)) await fetch(`https://graph.facebook.com/v25.0/${c.id}?hide=true`, { method: "POST", headers: { Authorization: `Bearer ${igToken()}` } }).catch(() => {});
        continue;
      }
      if (!(await claim(`comment:${c.id}`))) continue;
      const reply = await groqReply([{ role: "system", content: PERSONA + "\nYe Instagram comment hai. Ek chhoti line mein reply do." }, { role: "user", content: c.text }], 80);
      if (!reply) continue;
      const res = await fetch(`https://graph.facebook.com/v25.0/${c.id}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${igToken()}` },
        body: JSON.stringify({ message: clip(reply) }),
      });
      if (!res.ok) console.error("comment reply", res.status, await res.text());
    }
  }
}
setInterval(() => pollComments().catch((err) => console.error("comments", err.message)), 300_000);
setInterval(async () => {
  const all = (await load("reminders").catch(() => [])) ?? [];
  const due = all.filter((r: any) => r.at <= Date.now());
  if (!due.length) return;
  await save("reminders", all.filter((r: any) => r.at > Date.now()));
  for (const r of due) await send(r.user, `Reminder: ${r.text}`).catch(() => {});
}, 30_000);
// Telegram control panel: /on /off /status /report /help
// Token Railway Variables mein TG_BOT_TOKEN naam se dalo.
let tgOffset = 0;
async function tgCall(method: string, body: any) {
  const r = await fetch(`https://api.telegram.org/bot${env("TG_BOT_TOKEN")}/${method}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}
async function tgPoll() {
  if (!env("TG_BOT_TOKEN")) return;
  const j = await tgCall("getUpdates", { offset: tgOffset, timeout: 0 });
  for (const u of j.result ?? []) {
    tgOffset = u.update_id + 1;
    const text = (u.message?.text || "").trim().toLowerCase();
    const chat = u.message?.chat?.id;
    if (!chat) continue;
    await save("tg_owner_chat", chat);
    const st = (await load("state")) ?? { active: true, admin: null };
    if (text === "/on") { st.active = true; await save("state", st); await tgCall("sendMessage", { chat_id: chat, text: "Bot ON hai." }); }
    else if (text === "/off") { st.active = false; await save("state", st); await tgCall("sendMessage", { chat_id: chat, text: "Bot OFF hai." }); }
    else if (text === "/status") await tgCall("sendMessage", { chat_id: chat, text: st.active ? "Bot ON hai." : "Bot OFF hai." });
    else if (text === "/messages") {
      const inbox = (await load("owner_inbox")) ?? [];
      await tgCall("sendMessage", { chat_id: chat, text: inbox.length ? inbox.slice(-10).map((m: any) => `${m.username || m.user}: ${m.text}`).join("\n") : "Koi message nahi hai." });
    }
    else if (text === "/report") {
      const s = (await load(`stats:${new Date().toISOString().slice(0, 10)}`)) ?? { count: 0, users: [] };
      await tgCall("sendMessage", { chat_id: chat, text: `Aaj ki report: ${s.count} message, ${s.users.length} user. Bot ${st.active ? "ON" : "OFF"} hai.` });
    }
    else if (text === "/help" || text === "/start")
      await tgCall("sendMessage", { chat_id: chat, text: "Paras Bot Telegram Control\n/on - bot chalu\n/off - bot band\n/status - on ya off\n/report - aaj ki report\n/messages - owner ke message\n/help - ye list" });
    else await tgCall("sendMessage", { chat_id: chat, text: "Samajh nahi aaya. /help likho." });
  }
}
console.log("Telegram token:", env("TG_BOT_TOKEN") ? "hai" : "nahi hai");
setInterval(() => tgPoll().catch((e) => console.error("tg", e.message)), 3000);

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

