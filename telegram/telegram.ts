// Paras Bot — Telegram control panel
// Creator: Paras Sharma (Zex Studio)
// Env: TG_BOT_TOKEN (Railway Variables mein dalo, chat/code mein kabhi nahi),
//      SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
const env = (k: string) => Deno.env.get(k) || "";
async function stateGet() {
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/bot_state?key=eq.state&select=value`,
    { headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}` } });
  const j = await r.json();
  return j?.[0]?.value ?? { active: true, admin: null };
}
async function stateSet(v: unknown) {
  await fetch(`${env("SUPABASE_URL")}/rest/v1/bot_state`, {
    method: "POST",
    headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
      "Content-Type": "application/json", Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ key: "state", value: v }),
  });
}
async function tg(method: string, body: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${env("TG_BOT_TOKEN")}/${method}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}
let offset = 0;
async function poll() {
  const j = await tg("getUpdates", { offset, timeout: 0 });
  for (const u of j.result ?? []) {
    offset = u.update_id + 1;
    const text = (u.message?.text || "").trim().toLowerCase();
    const chat = u.message?.chat?.id;
    if (!chat) continue;
    const st = await stateGet();
    if (text === "/on") { st.active = true; await stateSet(st); await tg("sendMessage", { chat_id: chat, text: "Bot ON hai." }); }
    else if (text === "/off") { st.active = false; await stateSet(st); await tg("sendMessage", { chat_id: chat, text: "Bot OFF hai." }); }
    else if (text === "/status") await tg("sendMessage", { chat_id: chat, text: st.active ? "Bot ON hai." : "Bot OFF hai." });
    else if (text === "/report") await tg("sendMessage", { chat_id: chat, text: "Report jald aayegi. Abhi status: " + (st.active ? "ON" : "OFF") });
    else if (text === "/help" || text === "/start") await tg("sendMessage", { chat_id: chat, text: 'Paras Bot Telegram Control\n/on - bot chalu\n/off - bot band\n/status - bot on hai ya off\n/report - aaj ki report\n/help - ye list\n\nInstagram user commands (DM mein):\n/train - practice\n/quiz - chhota quiz\n/mode dost|study|funny - andaaz badlo\n/remind 10 kaam - yaad dilao\n/translate text - Hindi/English\n/summary - purani baat ka summary\n/stop 30 - 30 minute chup\n/start - wapas chalu\n/reset - purani baat hatao' });
    else await tg("sendMessage", { chat_id: chat, text: "Samajh nahi aaya. /help likho." });
  }
}
setInterval(() => poll().catch(() => {}), 3000);
console.log("Telegram control chalu");
