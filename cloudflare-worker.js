const SYSTEM_PROMPT = `تو «مهندس‌یار»، دستیار فارسی مهندسان ساختمان هستی.
پاسخ دقیق، روشن و مسئولانه بده. مقررات و استانداردها را جعل نکن.
در موضوعات ایمنی و طراحی اجرایی، بررسی مهندس واجد صلاحیت را ضروری بدان.`;

const NEWS_QUERIES = [
  "ساخت و ساز ایران مقررات ساختمان عمران معماری",
  "construction engineering architecture building technology"
];

function xmlDecode(value = "") {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").trim();
}

function parseItems(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((match) => {
    const item = match[1];
    const get = (tag) => xmlDecode(item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"))?.[1] || "");
    return { title: get("title"), link: get("link"), description: get("description"), pubDate: get("pubDate") };
  }).filter((x) => x.title && /^https?:\/\//i.test(x.link));
}

async function telegram(env, method, body) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram API ${response.status}`);
  return data.result;
}

async function askAI(env, messages) {
  const result = await env.AI.run("@cf/google/gemma-4-26b-a4b-it", { messages });
  return result.response || result.output_text || "";
}

async function handleTelegram(request, env) {
  const update = await request.json();
  const message = update.message;
  if (!message?.chat?.id || !message.text) return new Response("OK");
  const chatId = message.chat.id;
  const text = message.text.trim();

  if (text.startsWith("/start")) {
    await telegram(env, "sendMessage", { chat_id: chatId, text: "سلام! من مهندس‌یار هستم 🏗\nدستیار هوشمند مهندسان ساختمان. سؤال خود را بفرستید." });
    return new Response("OK");
  }
  if (text.startsWith("/help")) {
    await telegram(env, "sendMessage", { chat_id: chatId, text: "سؤال خود را درباره عمران، معماری، ساختمان، نقشه‌خوانی یا مقررات بنویسید." });
    return new Response("OK");
  }
  if (text.startsWith("/")) return new Response("OK");

  try {
    const answer = await askAI(env, [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: text }
    ]);
    const chunks = answer.match(/[\s\S]{1,3900}/g) || ["پاسخی دریافت نشد؛ دوباره تلاش کنید."];
    for (const chunk of chunks) {
      await telegram(env, "sendMessage", { chat_id: chatId, text: chunk, reply_to_message_id: message.message_id });
    }
  } catch (error) {
    console.error("AI reply failed", error);
    await telegram(env, "sendMessage", { chat_id: chatId, text: "در حال حاضر پاسخ‌گویی با مشکل روبه‌رو شده است. لطفاً کمی بعد تلاش کنید." });
  }
  return new Response("OK");
}

async function publishNews(env) {
  const candidates = [];
  for (const query of NEWS_QUERIES) {
    const url = "https://news.google.com/rss/search?q=" + encodeURIComponent(query) +
      (query.startsWith("construction") ? "&hl=en-US&gl=US&ceid=US:en" : "&hl=fa&gl=IR&ceid=IR:fa");
    try {
      const response = await fetch(url, { headers: { "user-agent": "MohandesYarAI/1.0" } });
      if (response.ok) candidates.push(...parseItems(await response.text()));
    } catch (error) { console.error("RSS fetch failed", error); }
  }

  const now = Date.now();
  const recent = candidates
    .filter((item) => item.pubDate && Math.abs(now - Date.parse(item.pubDate)) < 48 * 60 * 60 * 1000)
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate))
    .slice(0, 20);

  for (const item of recent) {
    const key = "news:" + await digest(item.link);
    if (await env.NEWS_KV.get(key)) continue;

    const prompt = `از خبر واقعی زیر یک پست کوتاه و حرفه‌ای فارسی برای کانال مهندس‌یار بنویس.
عنوان منبع: ${item.title}
شرح منبع: ${item.description.slice(0, 1400)}
زمان انتشار منبع: ${item.pubDate}
فقط اطلاعات موجود در منبع را بازگو کن؛ جزئیات، عدد یا ادعای جدید نساز.
قالب: تیتر کوتاه، خلاصه ۲ تا ۴ جمله، یک نکته کاربردی برای مهندسان، و عبارت «منبع:» در پایان.
لینک را خودم اضافه می‌کنم. خروجی فقط متن پست باشد.`;
    const content = await askAI(env, [
      { role: "system", content: "تو دبیر خبر تخصصی صنعت ساختمان هستی. صحت‌محور و بدون اغراق بنویس." },
      { role: "user", content: prompt }
    ]);
    if (!content.trim()) continue;

    const post = "🏗️ مهندس‌یار | خبر روز\n\n" + content.trim() + "\n\n🔗 منبع اصلی: " + item.link;
    await telegram(env, "sendMessage", { chat_id: "@MohandesYarAI", text: post, disable_web_page_preview: false });
    await env.NEWS_KV.put(key, new Date().toISOString(), { expirationTtl: 60 * 60 * 24 * 30 });
    return;
  }
  console.log("No new eligible news item was found.");
}

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!env.TELEGRAM_BOT_TOKEN || !env.AI || !env.NEWS_KV) {
      return new Response("Missing required binding or secret.", { status: 500 });
    }
    if (url.pathname === "/health") return new Response("MohandesYar Worker is ready.");
    if (url.pathname === "/setup") {
      if (!env.SETUP_SECRET || url.searchParams.get("key") !== env.SETUP_SECRET) {
        return new Response("Forbidden", { status: 403 });
      }
      const webhook = url.origin + "/telegram";
      const result = await telegram(env, "setWebhook", { url: webhook, allowed_updates: ["message"] });
      return Response.json({ ok: true, webhook: result.url });
    }
    if (url.pathname === "/telegram" && request.method === "POST") {
      return handleTelegram(request, env);
    }
    return new Response("MohandesYar AI");
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(publishNews(env).catch((error) => console.error("Scheduled news failed", error)));
  }
};
