# Instagram Reel-Only Bot (Official Meta Developer API)

Rule ek hi hai: **DM mein sirf bheji hui reel par reply. Normal text, faltu
conversation, photo, voice, story mention, post share — sab par bilkul chup,
seen bhi nahi.**

- Shared reel official payload mein `message.attachments[]` type `ig_reel` /
  `reel` bankar aati hai. Reel link (instagram.com/reel/...) bhi reel mana jata hai.
- Reply Ayanokoji persona mein, pehli baar AI-agent intro ke saath.
  Caption/thumbnail mile to usi par react; poori reel dekhne ka jhootha daava nahi.
- Seen (`mark_seen`) sirf reel par.
- Owner control sirf owner ke liye: `!bot on`, `!bot off`, `!bot status`.
  Pehli baar owner banne ke liye DM mein `/login <ADMIN_CODE>`.
  Owner ke alawa kisi ke command par bot chup rehta hai.
- Duplicate webhook par double reply nahi (Supabase `bot_state` mein mid claim).

## Live karne ke steps (secret chat mein kabhi mat bhejo)

1. Meta Developers (developers.facebook.com) mein khud login karo, Business
   type app banao, Instagram product add karo.
2. Instagram account professional (Business/Creator) hona chahiye aur
   Facebook Page se linked (Facebook Login route) — ya Instagram Login route.
   Permissions: `instagram_basic`, `instagram_manage_messages`,
   `pages_manage_metadata` (Facebook Login) ya
   `instagram_business_basic`, `instagram_business_manage_messages`
   (Instagram Login).
3. Instagram app mein: Settings → Messages and story replies → Message
   controls → Connected tools → **Allow access to messages** ON karo.
4. Supabase Edge Function `insta-bot` deploy karo. Secrets sirf Supabase
   dashboard ke Secrets section mein dalo (chat mein nahi):
   `META_APP_SECRET`, `IG_ACCESS_TOKEN`, `IG_ID`, `IG_VERIFY_TOKEN`
   (khud banaya hua random word), `GROQ_API_KEY`, `ADMIN_CODE`.
   `SUPABASE_URL` aur `SUPABASE_SERVICE_ROLE_KEY` Supabase khud deta hai.
   Database mein `bot_state` table (key text primary key, value jsonb) chahiye.
5. Meta app dashboard mein Webhooks → Instagram → callback URL = Supabase
   function URL, verify token = wahi `IG_VERIFY_TOKEN`, field `messages`
   subscribe karo. App ko Live mode mein karo; dusre users ke liye
   messaging permission par App Review lagega, apne/tester account par
   pehle test ho sakta hai.
6. Function URL ke aakhir mein `/setup` kholo — token aur subscription ka
   result dikhega (secret nahi dikhta).
7. Test: dusre account se reel bhejo → reply aana chahiye. Normal text
   bhejo → koi reply, koi seen nahi aana chahiye.

## Sach limits

- Reply sirf user ke message ke **24 ghante** ke andar ja sakta hai
  (reel bhejte hi reply jata hai, isliye ye rukawat nahi hai).
- Bot reel ko sach mein "dekh" nahi sakta: official payload mein caption
  aur kabhi thumbnail milta hai, poori video ka content nahi. Isliye reply
  caption/thumbnail par hota hai, jhootha daava nahi.
- Group DM official API mein support nahi hai.
- Unofficial login wala purana bot band hai, ye usse alag official tareeka hai.
