# Instagram Unofficial Bot

Account `ze.paras.zx` ke liye unofficial login (instagrapi) wala DM bot.
Official Meta Graph API wala purana bot `supabase/functions/insta-bot/` mein backup hai.
Dono ek saath mat chalao, warna double reply jayega.

## Railway setup
- Service is repo se banti hai, Dockerfile: `instagram-unofficial/Dockerfile`
- Volume `/data` par lagao, session wahi save hoti hai.
- Variables (Railway dashboard mein hi daalo, chat/GitHub mein kabhi nahi):
  - `IG_USERNAME` = ze.paras.zx
  - `IG_PASSWORD` = account password (tum khud daaloge)
  - `IG_TOTP_SECRET` = 2FA authenticator secret (agar 2FA on hai)
  - `GROQ_API_KEY`
- Password daalte hi Railway redeploy karega aur bot login kar lega.
- Checkpoint aaye to Instagram app mein "This was me" confirm karo, phir redeploy.
  Bot baar-baar login try nahi karta, taaki account lock na ho.

## Commands (apne account se kisi thread mein)
- `!bot on` / `!bot off` / `!bot status`
- Owner khud reply kare to us thread mein bot 30 minute chup rehta hai.
- User `/message <text>` bheje to message owner ko forward ho jata hai.

## Risk
Ye unofficial method hai, Instagram Terms ke khilaf hai. Checkpoint, temporary
block ya permanent ban ho sakta hai. Railway trial ke baad paise mangta hai.
