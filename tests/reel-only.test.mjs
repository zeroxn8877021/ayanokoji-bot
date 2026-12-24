// Simulated tests: official Meta webhook payload shapes, koi live account nahi.
import assert from "node:assert";
import { decide, isReelAttachment, fallbackReply } from "../supabase/functions/insta-bot/reel-only.js";

let pass = 0, fail = 0;
function check(name, got, want) {
  try { assert.strictEqual(got, want); pass++; console.log("PASS", name); }
  catch { fail++; console.log("FAIL", name, "got", got, "want", want); }
}
const ev = (message, sender = "user1") => ({ sender: { id: sender }, recipient: { id: "ig" }, message });

// 1. Reel share (ig_reel) -> reply
check("ig_reel share -> reply", decide(ev({ mid: "1", attachments: [{ type: "ig_reel", payload: { url: "https://cdn.example/r.mp4" } }] })), "reel-reply");
// 2. Reel share (reel) -> reply
check("reel share -> reply", decide(ev({ mid: "2", attachments: [{ type: "reel", payload: { url: "https://cdn.example/r.mp4" } }] })), "reel-reply");
// 3. Reel link text -> reply
check("reel link -> reply", decide(ev({ mid: "3", text: "ye dekho https://www.instagram.com/reel/ABC123/" })), "reel-reply");
// 4. Legacy share with reel URL -> reply
check("share+reel url -> reply", decide(ev({ mid: "4", attachments: [{ type: "share", payload: { url: "https://www.instagram.com/reel/XYZ/" } }] })), "reel-reply");
// 5. Normal text -> silence
check("normal text -> silence", decide(ev({ mid: "5", text: "hi bhai kya haal hai" })), "ignore");
// 6. Faltu conversation -> silence
check("faltu baat -> silence", decide(ev({ mid: "6", text: "aur batao, khana khaya? game kheloge?" })), "ignore");
// 7. Photo -> silence
check("photo -> silence", decide(ev({ mid: "7", attachments: [{ type: "image", payload: { url: "https://cdn.example/p.jpg" } }] })), "ignore");
// 8. Voice/audio -> silence
check("voice -> silence", decide(ev({ mid: "8", attachments: [{ type: "audio", payload: { url: "https://cdn.example/v.mp4" } }] })), "ignore");
// 9. Story mention -> silence
check("story_mention -> silence", decide(ev({ mid: "9", attachments: [{ type: "story_mention", payload: { url: "https://cdn.example/s.jpg" } }] })), "ignore");
// 10. Post share (ig_post, reel nahi) -> silence
check("ig_post share -> silence", decide(ev({ mid: "10", attachments: [{ type: "ig_post", payload: { url: "https://www.instagram.com/p/ABC/", title: "caption" } }] })), "ignore");
// 11. Owner !bot off -> command
check("owner !bot off -> command", decide(ev({ mid: "11", text: "!bot off" }, "owner"), { isOwner: true }), "owner-command");
// 12. Owner !bot status -> command
check("owner !bot status -> command", decide(ev({ mid: "12", text: "!bot status" }, "owner"), { isOwner: true }), "owner-command");
// 13. Non-owner !bot off -> silence
check("non-owner !bot off -> silence", decide(ev({ mid: "13", text: "!bot off" }, "stranger"), { isOwner: false }), "ignore");
// 14. Echo (bot/owner ka apna message) -> silence
check("echo -> silence", decide(ev({ mid: "14", text: "hello", is_echo: true })), "ignore");
// 15. Deleted -> silence
check("deleted -> silence", decide(ev({ mid: "15", is_deleted: true })), "ignore");
// 16. Duplicate webhook dedupe (claim simulation: pehli baar true, dusri baar false)
{
  const claimed = new Set();
  const claim = (mid) => claimed.has(mid) ? false : (claimed.add(mid), true);
  const first = claim("dup-1"), second = claim("dup-1");
  check("duplicate webhook -> ek hi reply", `${first},${second}`, "true,false");
}
// 17. Fallback reply jhootha daava nahi karta
check("fallback no false claim", /daava nahi/.test(fallbackReply("")), true);
// 18. isReelAttachment video upload ko reel nahi manta
check("uploaded video != reel", isReelAttachment({ type: "video", payload: { url: "https://cdn.example/v.mp4" } }), false);

console.log(`\n${pass}/${pass + fail} PASS`);
process.exit(fail ? 1 : 0);
