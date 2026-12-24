// Reel-only decision logic. Pure functions, taaki simulated tests chal sakein.
// Official Meta payload: DM mein shared reel message.attachments[] mein
// type "ig_reel" ya "reel" bankar aata hai (payload.url ke saath).
// Legacy "share" / "ig_post" tabhi reel mana jayega jab URL mein /reel/ ho.

export const REEL_TYPES = new Set(["ig_reel", "reel"]);

export function isReelAttachment(a) {
  if (!a || typeof a.type !== "string") return false;
  if (REEL_TYPES.has(a.type)) return true;
  const url = a.payload?.url ?? a.payload?.link ?? "";
  if ((a.type === "share" || a.type === "ig_post") && /instagram\.com\/(reel|reels)\//i.test(url)) return true;
  return false;
}

export function reelAttachments(msg) {
  return (msg?.attachments ?? []).filter(isReelAttachment);
}

export function hasReelLink(text) {
  return /instagram\.com\/(reel|reels)\/[A-Za-z0-9_-]+/i.test(text ?? "");
}

// Owner control: "!bot on|off|status" (aur purana /login sirf owner banne ke liye)
export function parseOwnerCommand(text) {
  const t = (text ?? "").trim().toLowerCase();
  const m = t.match(/^!bot\s+(on|off|status)$/);
  if (m) return m[1];
  if (t.startsWith("/login ")) return "login";
  return null;
}

// Ek event par kya karna hai: "reel-reply" | "owner-command" | "ignore"
// Faltu conversation, normal text, photo, voice, story mention -> ignore (chup).
export function decide(event, { isOwner = false } = {}) {
  const msg = event?.message;
  if (!msg || msg.is_deleted || msg.is_echo) return "ignore";
  const cmd = parseOwnerCommand(msg.text);
  if (cmd === "login") return "owner-command"; // code check andar hota hai, galat code par chup
  if (cmd) return isOwner ? "owner-command" : "ignore";
  if (reelAttachments(msg).length > 0) return "reel-reply";
  if (hasReelLink(msg.text)) return "reel-reply";
  return "ignore";
}

export function reelCaption(msg) {
  for (const a of reelAttachments(msg)) {
    if (a.payload?.title) return String(a.payload.title).slice(0, 500);
  }
  return "";
}

export function fallbackReply(caption) {
  if (caption) {
    return `Reel mil gayi. Caption padha: "${caption.slice(0, 120)}". Thumbnail aur caption se mood samajh aa raha hai, poori reel dekhne ka daava nahi karunga. Tumhe isme sabse zyada kya pasand aaya?`;
  }
  return "Reel mil gayi. Official payload mein caption nahi aaya, isliye poori reel dekhne ka daava nahi karunga. Tumhe isme sabse zyada kya pasand aaya?";
}
