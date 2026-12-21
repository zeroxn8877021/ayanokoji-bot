// Paras Bot — WhatsApp version (WhatsApp Business Cloud API)
// Creator: Paras Sharma (Zex Studio)
// Env chahiye: WA_TOKEN, WA_PHONE_ID, WA_VERIFY_TOKEN, GROQ_API_KEY
import { PERSONA } from "../supabase/functions/insta-bot/persona.js";
const env = (k: string) => Deno.env.get(k) || "";
async function groq(text: string): Promise<string> {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("GROQ_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: env("GROQ_MODEL") || "qwen/qwen3.8-27b",
      messages: [{ role: "system", content: PERSONA.replace("Instagram DM bot", "WhatsApp bot") },
                 { role: "user", content: text }] }),
  });
  const j = await r.json();
  return j.choices?.[0]?.message?.content?.trim() || "Samajh nahi aaya. Phir se bolo.";
}
async function send(to: string, body: string) {
  await fetch(`https://graph.facebook.com/v21.0/${env("WA_PHONE_ID")}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("WA_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body } }),
  });
}
Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") { // webhook verify
    if (url.searchParams.get("hub.verify_token") === env("WA_VERIFY_TOKEN"))
      return new Response(url.searchParams.get("hub.challenge") || "");
    return new Response("no", { status: 403 });
  }
  const j = await req.json().catch(() => null);
  const msg = j?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
  if (msg?.type === "text" && msg.from) {
    const reply = await groq(msg.text.body);
    await send(msg.from, reply);
  }
  return new Response("ok");
});
