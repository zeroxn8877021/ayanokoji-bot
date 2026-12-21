# Paras Bot WhatsApp — setup
1. Ek alag number rakho jo normal WhatsApp par na ho (bot wala number).
2. Meta Developers > app Zex > WhatsApp > API Setup mein number add karo, verify karo.
3. Wahan se Phone Number ID aur token milega. Token chat mein mat bhejo, Railway Variables mein dalo: WA_TOKEN, WA_PHONE_ID, WA_VERIFY_TOKEN (koi bhi apna shabd), GROQ_API_KEY pehle se hai.
4. Webhook URL bot ke server par /whatsapp rakho, verify token wahi jo WA_VERIFY_TOKEN mein dala.
5. Webhook field "messages" subscribe karo.
Phir koi bhi us number par message karega, Paras Bot jawab dega.
