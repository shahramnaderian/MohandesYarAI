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
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((match) => {
    const item = match[1];
    const get = (tag) => {
      const lower = item.toLowerCase();
      const openStart = lower.indexOf('<' + tag.toLowerCase());
      if (openStart < 0) return '';
      const openEnd = item.indexOf('>', openStart);
      if (openEnd < 0) return '';
      const rest = item.slice(openEnd + 1);
      const closeAt = rest.toLowerCase().indexOf('</' + tag.toLowerCase() + '>');
      return closeAt < 0 ? '' : xmlDecode(rest.slice(0, closeAt));
    };
    return { title: get('title'), link: get('link'), description: get('description'), pubDate: get('pubDate') };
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
  const answer = result?.response || result?.output_text || result?.choices?.[0]?.message?.content || result?.result?.response || result?.result?.choices?.[0]?.message?.content || "";
  return typeof answer === "string" ? answer.trim() : "";
}


function calculateVolume(text) {
  const digits = text.replace(/[٫٬]/g, '.').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/,/g, '.');
  const nums = [...digits.matchAll(/\d+(?:\.\d+)?/g)].map(m => Number(m[0]));
  const lower = digits.toLowerCase();
  const cm = /سانتی\s*متر|\bcm\b/.test(lower);
  const factor = cm ? 0.01 : 1;
  const type = /رافت|گسترده/.test(lower) ? 'raft' : /نواری|نواری|strip/.test(lower) ? 'strip' : /منفرد|isolated/.test(lower) ? 'isolated' : null;
  if (!type) return null;
  const needed = type === 'raft' ? 2 : 3;
  if (nums.length < needed) return 'برای محاسبه، ابعاد را به متر وارد کنید: ' + (type === 'raft' ? 'پی گسترده: مساحت (مترمربع) و ضخامت (متر)، مثال: رافت ۱۲۰ ۰.۶' : 'پی منفرد/نواری: طول، عرض و ضخامت (متر)، مثال: پی منفرد ۲ ۲ ۰٫۵');
  const a = nums.slice(-needed).map(n => n * factor);
  let volume, formula, label;
  if (type === 'raft') { volume = a[0] * a[1]; formula = a[0] + ' × ' + a[1]; label = 'پی گسترده'; }
  else { volume = a[0] * a[1] * a[2]; formula = a.join(' × '); label = type === 'strip' ? 'پی نواری' : 'پی منفرد'; }
  return '🧮 محاسبه حجم بتن ' + label + '\nابعاد واردشده: ' + a.map(n => n.toLocaleString('fa-IR') + ' متر').join('، ') + '\nفرمول: ' + formula + '\nحجم خالص بتن: ' + volume.toFixed(3) + ' مترمکعب' + '\nبا ۵٪ پرتِ فرضی: ' + (volume * 1.05).toFixed(3) + ' مترمکعب' + '\n\nتوجه: برای پی منفرد، این محاسبه فقط حجم منشور مستطیلی شالوده است؛ پدستال، پخ‌ها و بخش‌های شیبدار جداگانه محاسبه شوند. درصد پرت را با شرایط کارگاه تنظیم کنید. همه ابعاد را به متر وارد کنید؛ در صورت استفاده از سانتی‌متر، همه اعداد را با واحد سانتی‌متر بنویسید.';
}


function calculateRebar(text) {
  const normalized = text.split('').filter(ch => ![8204,8205,8206,8207].includes(ch.charCodeAt(0))).join('');
  const token = s => { const m=s.match(/^[0-9]+(?:[.][0-9]+)?/); return m ? Number(m[0]) : null; };
  const nums=[...normalized.matchAll(/[0-9]+(?:[.][0-9]+)?/g)].map(m=>Number(m[0]));
  const field = label => { const i=normalized.indexOf(label); return i<0 ? null : token(normalized.slice(i+label.length).trim().replace(/^[:=]/,'' ).trim()); };
  const length=nums[0], width=nums[1], cover=field('کاور') ?? field('پوشش'), spacing=field('فاصله') ?? field('گام'), diameter=field('قطر') ?? field('سایز');
  if(length==null||width==null||cover==null||spacing==null||diameter==null||length<=0||width<=0||cover<0||spacing<=0||diameter<=0) return 'برای محاسبه شبکه میلگرد کف پی مستطیلی، این قالب را بفرستید:\nآرماتور پی ۲ ۲ کاور ۰٫۰۷ فاصله ۰٫۱۵ قطر ۱۲\nطول، عرض و کاور بر حسب متر؛ فاصله بر حسب متر؛ قطر بر حسب میلی‌متر.';
  const clearL=length-2*cover, clearW=width-2*cover;
  if(clearL<=0||clearW<=0) return 'کاور انتخاب‌شده برای این ابعاد بیش از حد است؛ ابعاد و کاور را بررسی کنید.';
  const countAlongL=Math.ceil(clearW/spacing)+1, countAlongW=Math.ceil(clearL/spacing)+1;
  const totalLength=countAlongL*clearL+countAlongW*clearW, kgPerM=diameter*diameter/162, weight=totalLength*kgPerM;
  const fmt=n=>n.toLocaleString('fa-IR',{maximumFractionDigits:2});
  return '🧮 برآورد میلگرد شبکه کف پی مستطیلی\nابعاد پی: '+fmt(length)+' × '+fmt(width)+' متر\nکاور: '+fmt(cover)+' متر | فاصله حداکثر: '+fmt(spacing)+' متر | قطر: '+fmt(diameter)+' میلی‌متر\n\nمیلگردهای موازی طول: '+countAlongL+' عدد × '+fmt(clearL)+' متر\nمیلگردهای موازی عرض: '+countAlongW+' عدد × '+fmt(clearW)+' متر\nتعداد کل: '+(countAlongL+countAlongW)+' شاخه برش‌خورده\nطول کل میلگرد: '+fmt(totalLength)+' متر\nوزن تقریبی: '+fmt(weight)+' کیلوگرم\nبا ۵٪ پرت فرضی: '+fmt(weight*1.05)+' کیلوگرم\n\nفرمول وزن واحد طول: قطر² ÷ ۱۶۲ (کیلوگرم بر متر). این برآورد فقط برای یک شبکه ساده کف پی و بدون خم، قلاب، وصله، خرک، آرماتور تقویتی یا شبکه بالا است. تعداد و آرایش نهایی باید مطابق نقشه سازه و طول مهاری/وصله توسط مهندس محاسب کنترل شود.';
}

function calculateColumnRebar(input) {
  const s = input.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫٬]/g, '.').replace(/,/g, '.').replace(/[\u200c\u200d\u200e\u200f]/g, '');
  const read = key => { const i=s.indexOf(key); if(i<0) return null; const m=s.slice(i+key.length).match(/^\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/); return m ? Number(m[1]) : null; };
  const b=read('عرض'), h=read('عمق'), height=read('ارتفاع'), cover=read('کاور');
  const bars=read('تعدادطولی') ?? read('تعدادمیلگردطولی');
  const longDia=read('قطرطولی'), tieDia=read('قطرخاموت');
  const spacing=read('فاصلهخاموت') ?? read('گامخاموت');
  const steelRate=read('قیمت میلگرد');
  const currencyMatch=s.match(/واحد(?: پول)?\s*[:=]?\s*([آ-یA-Za-z]+)/);
  const currency=currencyMatch ? currencyMatch[1] : 'واحد پول واردشده';
  if ([b,h,height,cover,bars,longDia,tieDia,spacing].some(v=>v===null) || [b,h,height,bars,longDia,tieDia,spacing].some(v=>v<=0) || cover<0 || !Number.isInteger(bars)) {
    return 'برای برآورد آرماتور ستون مستطیلی، اطلاعات را با این قالب بفرستید:\nستون عرض ۰٫۴ عمق ۰٫۴ ارتفاع ۳ کاور ۰٫۰۴ تعدادطولی ۸ قطرطولی ۱۶ قطرخاموت ۸ فاصله‌خاموت ۰٫۱۵\n\nابعاد، ارتفاع، کاور و فاصله خاموت بر حسب متر؛ قطرها بر حسب میلی‌متر و تعداد میلگرد طولی به‌صورت عدد صحیح.';
  }
  const tieM=tieDia/1000, longM=longDia/1000;
  const innerB=b-2*cover-tieM, innerH=h-2*cover-tieM;
  const longCut=height-2*cover;
  if (innerB<=0 || innerH<=0 || longCut<=0) return 'ابعاد مقطع یا کاور/قطر انتخابی نامعتبر است؛ ورودی‌ها را بررسی کنید.';
  const tieCount=Math.ceil((height-2*cover)/spacing)+1;
  const tieCut=2*(innerB+innerH);
  const longTotal=bars*longCut, tieTotal=tieCount*tieCut;
  const longUnit=longDia*longDia/162, tieUnit=tieDia*tieDia/162;
  const longWeight=longTotal*longUnit, tieWeight=tieTotal*tieUnit;
  const total=longWeight+tieWeight;
  const f=n=>n.toLocaleString('fa-IR',{maximumFractionDigits:2});
  const costSection = steelRate!==null && steelRate>0 ? '\n\n💰 برآورد هزینه میلگرد با نرخ واردشده\nنرخ میلگرد: '+f(steelRate)+' '+currency+' به‌ازای هر کیلوگرم\nوزن با ۵٪ پرت: '+f(total*1.05)+' کیلوگرم\nهزینه تقریبی میلگرد: '+f(total*1.05*steelRate)+' '+currency : '\n\n💰 برای محاسبه هزینه، همین پیام را با «قیمت میلگرد» به‌ازای هر کیلوگرم و «واحد تومان/ریال/…» دوباره بفرستید. نمونه: قیمت میلگرد ۳۰۰۰۰۰ واحد تومان.';
  return '🧮 برآورد آرماتور ستون مستطیلی\nمقطع: '+f(b)+' × '+f(h)+' متر | ارتفاع: '+f(height)+' متر\nکاور: '+f(cover)+' متر\n\nمیلگردهای طولی\nتعداد: '+bars+' عدد با قطر '+f(longDia)+' میلی‌متر\nطول تقریبی هر شاخه در ستون: '+f(longCut)+' متر (بدون مهاری و وصله)\nطول کل: '+f(longTotal)+' متر | وزن: '+f(longWeight)+' کیلوگرم\n\nخاموت‌ها\nقطر: '+f(tieDia)+' میلی‌متر | فاصله: '+f(spacing)+' متر\nتعداد تقریبی: '+tieCount+' عدد\nطول تقریبی هر خاموت: '+f(tieCut)+' متر (بدون قلاب)\nطول کل: '+f(tieTotal)+' متر | وزن: '+f(tieWeight)+' کیلوگرم\n\nجمع برآورد\nطول کل: '+f(longTotal+tieTotal)+' متر\nوزن خالص: '+f(total)+' کیلوگرم\nبا ۵٪ پرت فرضی: '+f(total*1.05)+' کیلوگرم'+costSection+'\n\nفرمول وزن واحد طول: قطر² ÷ ۱۶۲. این برآورد اولیه فقط برای ستون مستطیلی با میلگردهای طولی مستقیم و خاموت مستطیلی ساده است؛ قلاب، خم، وصله، طول مهاری، سنجاقی، لرزه‌گیر/خاموت ویژه، ناحیه بحرانی و تغییر فاصله خاموت‌ها لحاظ نشده‌اند. برای متره نهایی، جزئیات نقشه و ضوابط لرزه‌ای باید کنترل شود.';
}


function calculateFootingReport(input) {
  const s = input.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫٬]/g, '.').replace(/,/g, '.').replace(/[\u200c\u200d\u200e\u200f]/g, '');
  const read = key => { const re = new RegExp('(?:^|\\s)' + key + '\\s*[:=]?\\s*([0-9]+(?:\\.[0-9]+)?)'); const m=s.match(re); return m ? Number(m[1]) : null; };
  const length=read('طول'), width=read('عرض'), thickness=read('ضخامت'), cover=read('کاور'), spacing=read('فاصله'), dia=read('قطر');
  const concreteRate=read('قیمت بتن'), steelRate=read('قیمت میلگرد');
  const currencyMatch=s.match(/واحد(?: پول)?\s*[:=]?\s*([آ-یA-Za-z]+)/);
  const currency=currencyMatch ? currencyMatch[1] : 'واحد پول واردشده';
  if ([length,width,thickness,cover,spacing,dia].some(v=>v===null) || [length,width,thickness,spacing,dia].some(v=>v<=0) || cover<0) return 'برای گزارش متره و برآورد هزینه، این قالب را بفرستید:\nگزارش متره پی طول ۲ عرض ۲ ضخامت ۰٫۵ کاور ۰٫۰۷ فاصله ۰٫۱۵ قطر ۱۲ قیمت بتن ۳۵۰۰۰۰۰ قیمت میلگرد ۳۰۰۰۰۰ واحد تومان\n\nابعاد، کاور و فاصله بر حسب متر؛ قطر بر حسب میلی‌متر؛ قیمت بتن به‌ازای هر مترمکعب و قیمت میلگرد به‌ازای هر کیلوگرم. واحد پول را هم مشخص کنید.';
  const clearL=length-2*cover, clearW=width-2*cover;
  if (clearL<=0 || clearW<=0) return 'ابعاد پی و کاور با هم سازگار نیستند؛ ورودی‌ها را بررسی کنید.';
  const concrete=length*width*thickness;
  const barsAlongL=Math.ceil(clearW/spacing)+1, barsAlongW=Math.ceil(clearL/spacing)+1;
  const rebarLength=barsAlongL*clearL+barsAlongW*clearW;
  const steelKg=rebarLength*dia*dia/162;
  const f=n=>n.toLocaleString('fa-IR',{maximumFractionDigits:2});
  let cost='';
  if (concreteRate!==null && steelRate!==null && concreteRate>0 && steelRate>0) {
    const concreteCost=concrete*1.05*concreteRate, steelCost=steelKg*1.05*steelRate;
    cost='\n\n۵) برآورد هزینه بر اساس نرخ‌های واردشده\nنرخ بتن: '+f(concreteRate)+' '+currency+' به‌ازای هر مترمکعب\nهزینه بتن با ۵٪ پرت: '+f(concreteCost)+' '+currency+'\nنرخ میلگرد: '+f(steelRate)+' '+currency+' به‌ازای هر کیلوگرم\nهزینه میلگرد با ۵٪ پرت: '+f(steelCost)+' '+currency+'\nجمع هزینه دو قلم: '+f(concreteCost+steelCost)+' '+currency+'\n(حمل، پمپاژ، بتن مگر، قالب‌بندی، خاک‌برداری، دستمزد و سایر اقلام در این جمع نیست.)';
  } else {
    cost='\n\n۵) برآورد هزینه\nبرای محاسبه هزینه، همین گزارش را با دو نرخ اضافه دوباره بفرستید: «قیمت بتن» به‌ازای هر مترمکعب، «قیمت میلگرد» به‌ازای هر کیلوگرم و «واحد تومان/ریال/…». نمونه: قیمت بتن ۳۵۰۰۰۰۰ قیمت میلگرد ۳۰۰۰۰۰ واحد تومان.';
  }
  return '📋 گزارش متره اولیه پی مستطیلی | مهندس‌یار\n\n۱) مشخصات ورودی\nابعاد: '+f(length)+' × '+f(width)+' متر | ضخامت: '+f(thickness)+' متر\nکاور: '+f(cover)+' متر | فاصله شبکه: '+f(spacing)+' متر | قطر میلگرد: '+f(dia)+' میلی‌متر\n\n۲) برآورد بتن\nحجم خالص: '+f(concrete)+' مترمکعب\nبا ۵٪ پرت فرضی: '+f(concrete*1.05)+' مترمکعب\n\n۳) برآورد آرماتور کف\nمیلگرد موازی طول: '+barsAlongL+' عدد؛ موازی عرض: '+barsAlongW+' عدد\nتعداد کل: '+(barsAlongL+barsAlongW)+' شاخه برش‌خورده\nطول کل: '+f(rebarLength)+' متر\nوزن خالص تقریبی: '+f(steelKg)+' کیلوگرم\nبا ۵٪ پرت فرضی: '+f(steelKg*1.05)+' کیلوگرم\n\n۴) جمع‌بندی مقادیر قابل برآورد\nبتن سفارش با فرض ۵٪ پرت: '+f(concrete*1.05)+' مترمکعب\nمیلگرد با فرض ۵٪ پرت: '+f(steelKg*1.05)+' کیلوگرم'+cost+'\n\n⚠️ فقط یک پی منشوری مستطیلی و یک شبکه ساده کف محاسبه شده است. سایر اقلام سازه‌ای و اجرایی، خم، قلاب، وصله، مهاری، خرک و آرماتور تقویتی لحاظ نشده‌اند. قیمت‌ها صرفاً بر اساس نرخ‌هایی است که شما وارد می‌کنید و استعلام بازار نیست. متره نهایی باید با نقشه‌های مصوب و نظر مهندس مسئول کنترل شود.';
}

async function handleTelegram(request, env) {
  const update = await request.json();
  const message = update.message;
  if (!message?.chat?.id || !message.text) return new Response("OK");
  const chatId = message.chat.id;
  const text = message.text.trim();

  if (/^\/testpublish(?:@\w+)?(?:\s|$)/i.test(text)) {
    if (String(message.from?.id || '') !== '821832143') {
      await telegram(env, 'sendMessage', { chat_id: chatId, text: '⛔️ این فرمان فقط برای مدیر ربات فعال است.' });
      return new Response('OK');
    }
    let published = 0;
    try {
      for (let i = 0; i < 3; i++) {
        if (await publishNews(env)) published++;
      }
      await telegram(env, 'sendMessage', { chat_id: chatId, text: '🧪 تست خبررسانی تمام شد. تعداد پست‌های منتشرشده: ' + published + ' از حداکثر ۳. فقط خبرهای تازه و منتشرنشده ارسال می‌شوند.' });
    } catch (error) {
      console.error('Manual news test failed', error);
      await telegram(env, 'sendMessage', { chat_id: chatId, text: '⚠️ اجرای تست با خطا روبه‌رو شد. گزارش خطا در لاگ Worker ثبت شد.' });
    }
    return new Response('OK');
  }

  if (text.startsWith("/start")) {
    await telegram(env, "sendMessage", { chat_id: chatId, text: "سلام! من مهندس‌یار هستم 🏗\nدستیار هوشمند مهندسان ساختمان. سؤال خود را بفرستید." });
    return new Response("OK");
  }
  if (text.startsWith("/help")) {
    await telegram(env, "sendMessage", { chat_id: chatId, text: "برای گزارش متره اولیه پی بنویسید: گزارش متره پی طول ۲ عرض ۲ ضخامت ۰٫۵ کاور ۰٫۰۷ فاصله ۰٫۱۵ قطر ۱۲. سؤال خود را درباره عمران، معماری، ساختمان، نقشه‌خوانی یا مقررات بنویسید.\nبرای برآورد ستون: ستون عرض ۰٫۴ عمق ۰٫۴ ارتفاع ۳ کاور ۰٫۰۴ تعدادطولی ۸ قطرطولی ۱۶ قطرخاموت ۸ فاصله‌خاموت ۰٫۱۵\nبرای محاسبه حجم بتن بنویسید: پی منفرد ۲ ۲ ۰٫۵ (طول، عرض، ضخامت بر حسب متر)؛ پی نواری ۲۰ ۰٫۸ ۰٫۵؛ یا رافت ۱۲۰ ۰.۶ (مساحت مترمربع، ضخامت متر)." });
    return new Response("OK");
  }
  if (/گزارش\s*متره|گزارش\s*پروژه|^\/report(?:@\w+)?(?:\s|$)/i.test(text)) {
    const report = calculateFootingReport(text);
    await telegram(env, "sendMessage", { chat_id: chatId, text: report, reply_to_message_id: message.message_id });
    return new Response("OK");
  }
  if (/ستون/.test(text) && /آرماتور|میلگرد|خاموت|قطرطولی|تعدادطولی/.test(text)) {
    const columnReply = calculateColumnRebar(text);
    await telegram(env, "sendMessage", { chat_id: chatId, text: columnReply, reply_to_message_id: message.message_id });
    return new Response("OK");
  }
  if (/آرماتور|میلگرد/.test(text)) {
    const rebarReply = calculateRebar(text);
    await telegram(env, "sendMessage", { chat_id: chatId, text: rebarReply, reply_to_message_id: message.message_id });
    return new Response("OK");
  }
  const volumeReply = calculateVolume(text);
  if (volumeReply) {
    await telegram(env, "sendMessage", { chat_id: chatId, text: volumeReply, reply_to_message_id: message.message_id });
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
    return true;
  }
  console.log("No new eligible news item was found.");
  return false;
}

async function publishEducationalPosts(env, dateKey) {
  const topics = [
    'کنترل کیفیت بتن پیش از بتن‌ریزی', 'نکات اجرایی پوشش بتن روی میلگرد', 'بازرسی قالب‌بندی پیش از بتن‌ریزی',
    'نگهداری و عمل‌آوری بتن پس از بتن‌ریزی', 'انبارش صحیح میلگرد در کارگاه', 'کنترل بتن هنگام حمل و تخلیه',
    'نکات اجرایی دیوارچینی و شاقولی', 'کنترل عایق‌کاری رطوبتی بام و سرویس‌ها', 'اصول ایمنی کار در ارتفاع در کارگاه'
  ];
  const dayNumber = Number(dateKey.replace(/-/g, ''));
  const start = dayNumber % topics.length;
  for (let i = 0; i < 3; i++) {
    const postKey = 'edu-post:' + dateKey + ':' + i;
    if (await env.NEWS_KV.get(postKey)) continue;
    const topic = topics[(start + i) % topics.length];
    const prompt = 'برای کانال تخصصی مهندس‌یار یک پست آموزشی مستقل و کاربردی به زبان فارسی درباره موضوع زیر بنویس: ' + topic + '. تیتر جذاب، ۳ تا ۵ نکته اجرایی روشن و یک جمع‌بندی کوتاه داشته باشد. حداکثر ۱۲۰ کلمه. عدد، ضخامت، فاصله، الزام آیین‌نامه‌ای یا دستور طراحی اختراع نکن؛ اگر موضوع به نقشه، مشخصات فنی یا مقررات وابسته است، یادآوری کن که باید مدارک مصوب پروژه ملاک باشد. از تکرار متن پست‌های دیگر همین نوبت پرهیز کن. فقط متن نهایی را بده.';
    let content = '';
    try {
      content = (await askAI(env, [
        { role: 'system', content: 'تو ویراستار آموزشی دقیق برای مهندسان ساختمان هستی. ایمنی و صحت فنی را بر جذابیت مقدم بدان.' },
        { role: 'user', content: prompt }
      ])).trim();
    } catch (error) { console.error('Educational post generation failed', i, error); }
    if (!content) content = '📌 نکته اجرایی: پیش از اجرای این بخش، نقشه‌های مصوب و مشخصات فنی پروژه را بررسی کنید؛ مصالح و سطح کار را بازبینی کنید؛ موارد مغایر را پیش از پوشیده‌شدن کار ثبت و به مسئول فنی گزارش دهید. جزئیات اجرایی باید مطابق مدارک مصوب و نظر مهندس مسئول باشد.';
    const post = '📘 مهندس‌یار | آموزش روز\n\n' + content + '\n\n🔎 نکته‌های بیشتر مهندسی: @MohandesYar';
    await telegram(env, 'sendMessage', { chat_id: '@MohandesYarAI', text: post, disable_web_page_preview: true });
    await env.NEWS_KV.put(postKey, new Date().toISOString(), { expirationTtl: 60 * 60 * 24 * 45 });
  }
  await env.NEWS_KV.put('fallback-edu:' + dateKey, 'done', { expirationTtl: 60 * 60 * 24 * 7 });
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
    if (url.pathname === "/test-publish" && request.method === "POST") {
      const supplied = request.headers.get("x-setup-secret") || "";
      if (!env.SETUP_SECRET || supplied !== env.SETUP_SECRET) return new Response("Forbidden", { status: 403 });
      let published = 0;
      for (let i = 0; i < 3; i++) { if (await publishNews(env)) published++; }
      return Response.json({ ok: true, requested: 3, published, note: "Only fresh, not-yet-published news items are sent." });
    }
    if (url.pathname === "/telegram" && request.method === "POST") {
      return handleTelegram(request, env);
    }
    return new Response("MohandesYar AI");
  },

  async scheduled(event, env, ctx) {
    const cron = event.cron;
    const tehranDate = new Date(Date.now() + 210 * 60 * 1000).toISOString().slice(0, 10);
    if (cron === '0 18 * * *') {
      ctx.waitUntil((async () => {
        const found = await publishNews(env);
        if (!found) {
          await env.NEWS_KV.put('fallback-edu:' + tehranDate, 'pending', { expirationTtl: 10 * 60 });
          console.log('No fresh news at 21:30 Tehran time; educational fallback queued.');
        }
      })().catch((error) => console.error('21:30 news check failed', error)));
      return;
    }
    if (cron === '3 18 * * *') {
      ctx.waitUntil((async () => {
        const key = 'fallback-edu:' + tehranDate;
        if (await env.NEWS_KV.get(key) === 'pending') {
          await publishEducationalPosts(env, tehranDate);
          console.log('Three educational fallback posts processed for ' + tehranDate);
        }
      })().catch((error) => console.error('21:33 educational fallback failed', error)));
      return;
    }
    ctx.waitUntil(publishNews(env).catch((error) => console.error('Scheduled news failed', error)));
  }
};
