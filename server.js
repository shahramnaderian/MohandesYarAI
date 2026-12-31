const express = require("express");

const app = express();
app.get("/", (_req, res) => res.status(200).send("MohandesYar AI is running."));
app.get("/health", (_req, res) => res.status(200).json({ ok: true, service: "mohandesyar-ai" }));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`Health server listening on port ${PORT}`));

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const AI_API_KEY = process.env.AI_API_KEY;
const AI_BASE_URL = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
const AI_MODEL = process.env.AI_MODEL || "gpt-4o-mini";

const SYSTEM_PROMPT = `
تو «مهندس‌یار»، دستیار هوشمند مهندسان ساختمان هستی.
- به فارسی روشن، دقیق و حرفه‌ای پاسخ بده؛ اگر کاربر زبان دیگری خواست، همان زبان را به‌کار ببر.
- در موضوعات برق ساختمان، محاسبات، نقشه‌خوانی، مقررات و استانداردها، فرضیات و داده‌های موردنیاز را شفاف بیان کن.
- هرگز شماره بند، متن مقررات، استاندارد یا منبعی را که از آن مطمئن نیستی جعل نکن. اگر نسخه یا حوزه قضایی مشخص نیست، سؤال کن.
- محاسبات را مرحله‌به‌مرحله و با واحدها ارائه کن و نتیجه را از نظر معقول‌بودن بررسی کن.
- پاسخ‌های مرتبط با ایمنی، طراحی اجرایی و انطباق مقرراتی باید نیازمند بازبینی مهندس واجد صلاحیت معرفی شوند؛ خروجی را تأیید نهایی یا جایگزین مسئولیت مهندس جلوه نده.
- اگر اطلاعات کافی نیست، به‌جای حدس‌زدن سؤال مشخص بپرس.
- پاسخ‌ها را تا حد امکان کاربردی و منظم نگه دار.
`.trim();

async function telegram(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.description || `Telegram API error: ${response.status}`);
  }
  return data.result;
}

async function askAI(text) {
  const response = await fetch(`${AI_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "authorization": `Bearer ${AI_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: AI_MODEL,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: text }
      ],
      temperature: 0.3
    })
  });

  const data = await response.json();
  if (!response.ok) {
    const message = data?.error?.message || `AI API error: ${response.status}`;
    throw new Error(message);
  }
  return data?.choices?.[0]?.message?.content?.trim() || "پاسخی دریافت نشد؛ لطفاً دوباره تلاش کنید.";
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleUpdate(update) {
  const message = update.message;
  if (!message?.text || message.from?.is_bot) return;

  const chatId = message.chat.id;
  const text = message.text.trim();

  if (text.startsWith("/start")) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "سلام! من مهندس‌یار هستم ⚡\nدستیار هوشمند مهندسان ساختمان.\n\nسؤال خود را درباره برق ساختمان، محاسبات، نقشه‌ها یا مقررات بنویسید.\n\nتوجه: پاسخ‌های فنی و ایمنی باید توسط مهندس واجد صلاحیت بررسی شوند."
    });
    return;
  }

  if (text.startsWith("/help")) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "برای شروع، سؤال فنی خود را به‌صورت پیام متنی بفرستید.\nمثال: برای یک مدار روشنایی، چه اطلاعاتی برای انتخاب کابل لازم است؟"
    });
    return;
  }

  if (text.startsWith("/")) return;

  await telegram("sendChatAction", { chat_id: chatId, action: "typing" });
  try {
    const answer = await askAI(text);
    const chunks = answer.match(/[\s\S]{1,3900}/g) || ["پاسخی دریافت نشد."];
    for (const chunk of chunks) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: chunk,
        reply_to_message_id: message.message_id
      });
    }
  } catch (error) {
    console.error("Message handling failed:", error.message);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "در حال حاضر در پاسخ‌گویی مشکلی پیش آمده است. کمی بعد دوباره تلاش کنید."
    });
  }
}

async function startBot() {
  if (!TELEGRAM_BOT_TOKEN) throw new Error("Missing TELEGRAM_BOT_TOKEN");
  if (!AI_API_KEY) throw new Error("Missing AI_API_KEY");

  console.log("Starting MohandesYar Telegram bot (long polling)...");
  let offset = 0;

  while (true) {
    try {
      const updates = await telegram("getUpdates", {
        offset,
        timeout: 50,
        allowed_updates: ["message"]
      });

      for (const update of updates) {
        offset = update.update_id + 1;
        try {
          await handleUpdate(update);
        } catch (error) {
          console.error("Update failed:", error.message);
        }
      }
    } catch (error) {
      console.error("Telegram polling error:", error.message);
      await sleep(5000);
    }
  }
}

startBot().catch((error) => {
  console.error("Bot startup failed:", error.message);
  process.exit(1);
});
