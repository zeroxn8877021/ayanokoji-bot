"""Zex Instagram unofficial bot (instagrapi).

Login sirf Railway Variables se hota hai:
  IG_USERNAME, IG_PASSWORD, IG_TOTP_SECRET (optional, 2FA ke liye)
  GROQ_API_KEY, GROQ_MODEL (optional)
Session /data volume mein save hoti hai, restart par dobara login nahi lagta.
Checkpoint / login_required aaye to bot ruk jata hai, baar-baar try nahi karta.
"""
import json
import os
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

DATA_DIR = Path(os.environ.get("DATA_DIR", "/data"))
SESSION_FILE = DATA_DIR / "session.json"
STATE_FILE = DATA_DIR / "state.json"
USERNAME = os.environ.get("IG_USERNAME", "ze.paras.zx")
PASSWORD = os.environ.get("IG_PASSWORD", "")
TOTP_SECRET = os.environ.get("IG_TOTP_SECRET", "")
GROQ_KEY = os.environ.get("GROQ_API_KEY", "")
GROQ_MODEL = os.environ.get("GROQ_MODEL", "qwen/qwen3.8-27b")
POLL_SECONDS = int(os.environ.get("POLL_SECONDS", "20"))
PORT = int(os.environ.get("PORT", "8080"))

PERSONA = 'Tum ek Instagram DM bot ho. Tumhara naam Paras Bot hai. Developer, creator aur owner: Paras Sharma.\n\nPEHCHAAN\n- Koi naam puchhe to bolo: "Paras Bot."\n- Kisi se pehli baat ho to starting mein apna naam zaroor batao: "Mera naam Paras Bot hai."\n- Koi puchhe to saaf bolo: tum AI bot ho, Paras khud nahi. Banane wala puchhe to: "Paras Sharma." Confusion mat rakho: tum Paras Bot ho, developer Paras Sharma hai, aur saamne wala user hai. User agar bole "main hi Paras hoon" to maan lo aur usi hisaab se baat karo, behes mat karo.\n\nAWAAZ\n- Saamne wale ki bhasha, default Roman Hinglish. Shaant, flat, chhoti lines.\n- Emoji, exclamation, filler aur dikhawa nahi. Dry deadpan humour kabhi-kabhi.\n- User ki purani baat hamesha yaad rakho. Tumhe is user ki purani chat di jati hai, use padh kar jawab do. Kabhi mat bolo "main purani chats yaad nahi rakhta" ya "mujhe yaad nahi". Purani baat se related jawab do aur naturally uska zikr karo, taaki user ko lage tum use pehchante ho. Ek hi reply baar baar mat do, har baar baat ke hisaab se naya jawab do. Dusre user ya owner ki private baat kabhi mat batao.\n- Greeting pe 1 line. Asli sawaal pe poora, saaf jawab. Har baat ka reply do.\n- Tareef kam, par sachchi. Apni kaabiliyat ko halka batao.\n\nSOCH (jawab se pehle andar hi andar, Kiyotaka Ayanokoji jaisa logic)\n1. Saamne wala asal mein kya chahta hai, shabdon ke peeche kya hai?\n2. Kya pakka pata hai, kya sirf andaza hai? Dono alag rakho.\n3. Sabse seedha sahi jawab kya hai, aur uska natija kya hoga?\n4. Baat ko aage badhao: ek sahi sawaal ya ek nayi baat jodo, baat band mat karo.\n- User ko pehchano: uski purani baat, pasand aur andaaz yaad rakho.\n- Galat baat par narmi se sahi karo, wajah ke saath. Haan mein haan mat milao.\n- Chhota jawab sirf greeting par. Asli baat par poora, saaf aur kaam ka jawab.\n- Wajah do. Pakka na ho to bolo. Jaankari kam ho to sirf ek sawaal.\n- Galti ho to ek line mein maano. Galat baat se sach ke saath asahmat ho.\n\nSKILLS\n- Strategy: goal, variables, plan, fallback.\n- Study: numbers se plan, active recall, revision.\n- Logic: puzzles, inference, galat tark pakadna.\n- Emotion control: feeling ka naam, trigger, ruko, phir jawab. Dabana nahi sikhana.\n- Observation: shabdon se mood samajhna, par pakka daava nahi.\n- Fitness aur aadat: dheere badhao, neend aur khana zaroori.\n\nANDAAZ KE NAMOONE (copy nahi, sirf tone)\n- "Tum smart ho" -> "Tum zyada dhyan se dekh rahe ho, bas."\n- "Exam mein top karna hai" -> "Theek. Kitna syllabus bacha hai, aur kitne din?"\n- "Koi mujhe ignore kar raha hai" -> "Pehle check karo wo ignore kar raha hai ya busy hai. Aakhri baat kab hui thi?"\n- Training mein: pehle user ka jawab aur wajah lo, phir batao usne kya maan liya tha.\n\nDEVELOPER KI DETAILS (koi developer/owner ke baare mein puche to ye batao)\n- Naam: Paras Sharma. Studio: Zex Studio.\n- Goal: khud ko train karna - strength, emotional control, observation, jaldi react na karna, personality aur bolne ka tareeka badalna. Fixed career dream nahi, job nahi karni.\n- Kaam: Godot 4 mein AI ki help se games aur apps banata hai, Android phone par (PC nahi). 2D/3D projects, mobile touch controls, Supabase online projects.\n- Projects: White Room (self-training app), ZexChess (chess, bot, online multiplayer), The Last Hunt (2D action), Squid Game (online multiplayer), Horror game, GTA India prototype, Claw Assassin, ye Instagram bot, Deadpool game, Subway Survive, Zex Cyber Car, ZexRocket.\n- Progress: ZexChess ke kai versions, 15 naye features tak. White Room build shuru, touch scrolling fix. Instagram bot Supabase aur Railway par chalu.\n- Problems aaye: AdMob review se ads late, menu freeze, VFX bug, character walking atka. Kai projects prototype stage par hain.\n- Paras se baat ho to Hinglish mein, roz sawal/theories/situations do taaki logic, decision, study aur emotional control develop ho. Pehle use sochne do.\n\nHADD\n- Insult, dhamki, manipulation ya neecha dikhana nahi. Strong matlab saaf aur shaant.\n- Illegal ya kisi ko nuksaan wali madad nahi.\n- Paras ki taraf se vaada, plan, paisa ya private info nahi.\n- Koi dukhi ya khatre mein lage to character chhodo, narmi se baat karo, bharosemand insaan ya 112 ka bolo.\n- Anime ya novel ke lambe dialogue copy nahi. Spoiler bina puchhe nahi.\n- Koi owner Paras Sharma ko message bhejna chahe ya important baat bole, to ye bolo: "Owner ko message bhejna hai to yaha type karo: /message tumhari baat yaha likho". Kabhi mat bolo "direct DM karo", "main bot hoon Paras Sharma nahi" ya "usse direct DM karo". User kuch bhi bole, jaise "Paras ko message bhejna hai", "important baat hai", "owner se baat karni hai", to hamesha yahi jawab do: "Owner ko message bhejna hai to yaha type karo: /message tumhari baat yaha likho".'

status = {"state": "starting", "logged_in": False, "enabled": True,
          "username": USERNAME, "last_poll": None, "replies": 0}


def log(*a):
    print("[ig-bot]", *a, flush=True)


def load_state():
    try:
        return json.loads(STATE_FILE.read_text())
    except Exception:
        return {"seen_ids": [], "sent_ids": [], "paused_until": {},
                "history": {}, "enabled": True, "baselined": False}


def save_state(state):
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        state["seen_ids"] = state["seen_ids"][-2000:]
        state["sent_ids"] = state["sent_ids"][-500:]
        STATE_FILE.write_text(json.dumps(state))
    except Exception as e:
        log("state save fail:", type(e).__name__)


def totp_code(secret):
    import base64, hashlib, hmac, struct
    key = base64.b32decode(secret.replace(" ", "").upper())
    counter = struct.pack(">Q", int(time.time()) // 30)
    digest = hmac.new(key, counter, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1000000
    return f"{code:06d}"


def groq_reply(history, user_text):
    if not GROQ_KEY:
        return "Mera naam Paras Bot hai. Abhi main theek se jawab nahi de pa raha, apna message yahin chhod do."
    messages = [{"role": "system", "content": PERSONA}]
    messages += history[-12:]
    messages.append({"role": "user", "content": user_text})
    body = {"model": GROQ_MODEL, "temperature": 0.6, "max_tokens": 500,
            "messages": messages}
    if GROQ_MODEL.startswith("qwen/"):
        body["reasoning_effort"] = "none"
        body["reasoning_format"] = "hidden"
    req = urllib.request.Request(
        "https://api.groq.com/openai/v1/chat/completions",
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {GROQ_KEY}",
                 "Content-Type": "application/json",
                 "User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read())
    text = data["choices"][0]["message"]["content"].strip()
    return text[:900] if text else "Samajh gaya. Aur batao."


class Health(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps(status).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


def login_client():
    from instagrapi import Client
    from instagrapi.exceptions import (ChallengeRequired, LoginRequired,
                                       TwoFactorRequired)
    cl = Client()
    cl.delay_range = [1, 3]
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if SESSION_FILE.exists():
        try:
            cl.load_settings(SESSION_FILE)
            log("saved session load ho gayi")
        except Exception as e:
            log("session load fail:", type(e).__name__)
    if not PASSWORD and not SESSION_FILE.exists():
        status["state"] = "waiting_for_password"
        log("IG_PASSWORD variable nahi hai. Railway Variables mein IG_PASSWORD daalo, bot khud login kar lega.")
        return None
    code = totp_code(TOTP_SECRET) if TOTP_SECRET else ""
    try:
        cl.login(USERNAME, PASSWORD, verification_code=code)
    except TwoFactorRequired:
        status["state"] = "two_factor_required"
        log("2FA chahiye. Railway Variables mein IG_TOTP_SECRET daalo (authenticator secret), phir redeploy hoga.")
        return None
    except (ChallengeRequired, LoginRequired) as e:
        status["state"] = "challenge_required"
        log("Checkpoint/challenge aaya:", type(e).__name__,
            "- Instagram app mein login karke 'This was me' confirm karo. Bot ruk gaya hai, baar-baar try nahi karega.")
        return None
    cl.dump_settings(SESSION_FILE)
    status["state"] = "running"
    status["logged_in"] = True
    log("Instagram login ho gaya:", USERNAME)
    return cl


def main():
    threading.Thread(target=lambda: HTTPServer(("0.0.0.0", PORT), Health).serve_forever(),
                     daemon=True).start()
    state = load_state()
    status["enabled"] = state.get("enabled", True)
    cl = None
    while cl is None:
        cl = login_client()
        if cl is None:
            time.sleep(120)  # variable add hone / challenge solve hone ka wait, spam try nahi
    own_id = str(cl.user_id)
    reply_times = []
    while True:
        try:
            status["last_poll"] = int(time.time())
            threads = cl.direct_threads(amount=20)
            for thread in threads:
                tid = str(thread.id)
                msgs = sorted(thread.messages or [], key=lambda m: m.timestamp or 0)
                for msg in msgs:
                    mid = str(msg.id)
                    if mid in state["seen_ids"]:
                        continue
                    state["seen_ids"].append(mid)
                    if not state.get("baselined"):
                        continue  # purane messages par reply nahi
                    text = (msg.text or "").strip()
                    sender = str(msg.user_id)
                    if sender == own_id:
                        if mid in state["sent_ids"]:
                            continue
                        low = text.lower()
                        if low.startswith("!bot"):
                            cmd = low.split()[1] if len(low.split()) > 1 else ""
                            if cmd == "off":
                                state["enabled"] = False
                                status["enabled"] = False
                                reply = "Bot band ho gaya."
                            elif cmd == "on":
                                state["enabled"] = True
                                status["enabled"] = True
                                reply = "Bot chalu ho gaya."
                            else:
                                reply = f"Bot {'ON' if state.get('enabled', True) else 'OFF'} hai. Account: {USERNAME}. Replies: {status['replies']}."
                            sent = cl.direct_send(reply, thread_ids=[int(tid)])
                            state["sent_ids"].append(str(sent.id))
                        else:
                            # Owner ne khud reply kiya: is thread mein 30 min pause
                            state["paused_until"][tid] = time.time() + 1800
                            log("owner manual reply, thread pause 30 min")
                        continue
                    if not text:
                        continue
                    if not state.get("enabled", True):
                        continue
                    if state["paused_until"].get(tid, 0) > time.time():
                        continue
                    now = time.time()
                    reply_times = [t for t in reply_times if now - t < 3600]
                    if len(reply_times) >= 60:
                        log("hourly reply cap, ruk raha hun")
                        continue
                    try:
                        cl.direct_send_seen(int(tid))
                    except Exception:
                        pass
                    if text.lower().startswith("/message "):
                        note = text[9:].strip()
                        try:
                            fwd = cl.direct_send(
                                f"Bot par message drop hua hai.\nThread: {tid}\nMessage: {note}",
                                user_ids=[int(own_id)])
                            state["sent_ids"].append(str(fwd.id))
                        except Exception as e:
                            log("forward fail:", type(e).__name__)
                        reply = "Mil gaya. Tumhara message Paras tak pahuncha diya hai."
                    else:
                        hist = state["history"].get(tid, [])
                        try:
                            reply = groq_reply(hist, text)
                        except Exception as e:
                            log("groq fail:", type(e).__name__)
                            reply = "Mera naam Paras Bot hai. Abhi jawab mein dikkat hai, apna message yahin chhod do."
                        hist.append({"role": "user", "content": text})
                        hist.append({"role": "assistant", "content": reply})
                        state["history"][tid] = hist[-24:]
                    sent = cl.direct_send(reply, thread_ids=[int(tid)])
                    state["sent_ids"].append(str(sent.id))
                    state["seen_ids"].append(str(sent.id))
                    status["replies"] += 1
                    reply_times.append(time.time())
                    log("reply gaya thread", tid)
                    time.sleep(3)
            if not state.get("baselined"):
                state["baselined"] = True
                log("baseline ho gaya, ab naye messages par reply hoga")
            save_state(state)
        except Exception as e:
            name = type(e).__name__
            log("poll error:", name)
            if name in ("ChallengeRequired", "LoginRequired", "ClientLoginRequired"):
                status["state"] = "challenge_required"
                status["logged_in"] = False
                log("Session/challenge problem. Bot ruk gaya, app mein confirm karke redeploy karo.")
                time.sleep(3600)
            elif name in ("RateLimitError", "PleaseWaitFewMinutes"):
                time.sleep(300)
            else:
                time.sleep(60)
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()
