# MohandesYarAI

دستیار هوشمند مهندسان ساختمان در تلگرام، با نسخه Cloudflare Workers.

## فایل‌ها
- `cloudflare-worker.js`: وب‌هوک تلگرام، پاسخ‌گویی با Workers AI و انتشار خبر.
- `wrangler.toml`: تنظیمات Worker، اتصال AI و KV و زمان‌بندی خبرها.
- `server.js`: نسخه قدیمی Node.js؛ برای استقرار Cloudflare از آن استفاده نمی‌شود.

## تنظیمات لازم در Cloudflare
1. Worker با نام `mohandesyar` را به فایل `cloudflare-worker.js` متصل/به‌روزرسانی کنید.
2. در Settings → Variables and Secrets این موارد را تنظیم کنید:
   - Secret: `TELEGRAM_BOT_TOKEN` (توکن را فقط در Cloudflare وارد کنید).
   - Secret: `SETUP_SECRET` (یک رمز تصادفی مستقل؛ با توکن تلگرام یکی نباشد).
3. در Bindings:
   - Workers AI binding با نام `AI`.
   - KV namespace binding با نام `NEWS_KV` و namespace موجود `MOHANDESYAR_NEWS`.
4. Cron Triggers را روی UTC تنظیم کنید: `30 5 * * *`, `30 10 * * *`, `30 15 * * *` (معادل ۹، ۱۴ و ۱۹ تهران در زمان استاندارد).
5. پس از Deploy، یک بار آدرس `https://<worker-domain>/setup?key=<SETUP_SECRET>` را باز کنید تا وب‌هوک تلگرام ثبت شود. این نشانی را عمومی نکنید.

## نکته مهم درباره KV
برای استقرار با Wrangler، مقدار `id` در `wrangler.toml` باید با شناسه واقعی namespace جایگزین شود. اگر از داشبورد Cloudflare استفاده می‌کنید، Binding را در داشبورد بسازید و شناسه placeholder فایل را نادیده بگیرید.

## ملاحظات
- زمان‌بندی خبرها بر اساس UTC است.
- خبرها از RSS جست‌وجوی Google News گردآوری می‌شوند؛ در صورت نبود خبر تازه و قابل استفاده، آن نوبت پستی منتشر نمی‌کند.
- انتشار خبر وابسته به دسترسی Worker به RSS، سهمیه Workers AI و مجوز ربات برای ارسال پیام در کانال است.
- خروجی هوش مصنوعی باید برای تصمیم‌های اجرایی و ایمنی توسط مهندس واجد صلاحیت بررسی شود.
