# قرارداد نسخه دوم

برای وب، درخواست هم‌مبدأ با نشست کارکنان یا در مسیر `/api/v2?member=1` با نشست مشتری لازم است. اپ از هدر `Authorization: Bearer <token>` صادرشده در ورود موبایل استفاده می‌کند. کنترل نقش در سرور است. شناسه ارسالی کاربر جای هویت نشست را نمی‌گیرد. پاسخ‌ها خصوصی‌اند و در حافظه نهان ذخیره نمی‌شوند. مسیرهای قبلی موبایل همچنان جدا هستند.

| نقش | خواندن با GET | عملیات مجاز با POST |
|---|---|---|
| مشتری | `?member=1` مانده، سهم خریدهای خود، سکه، امتیاز، دعوت‌ها، پیام و تیم‌های عضو | عضویت، رضایت، کد، درخواست دستگاه، نظر، دعوت، عضویت تیم، هدف کاپیتان، صف انتظار، خرید، رزرو جایزه و لغو سفارش خود |
| کارمند | `?section=pay` فیش خود، گردش و درخواست‌ها، رزروها و سفارش‌های باز | خرید، مجوز خرید، اصلاح، برداشت، مساعده، شارژ، لغو معلق خود، تحویل شیفت، استعلام، تسویه و تحویل سفارش |
| اپراتور | اطلاعات عملیاتی سالن و `?section=checkout` | استعلام، تسویه و بستن خدمت |
| مدیر | `?section=pay&owner=ID&date=1404-01-15`، `?section=finance&period=month`، `?section=growth&period=week`، نمای پیش‌فرض مدیریت | قرارداد، شیفت، حقوق، تصمیم، پرداخت دستی، سیاست، برگشت، ثبت مالی، ورود فایل، عملیات، پردازش صف و گزارش |
| مدیر یا صاحب رسید کارمند | `?receipt=ID` تصویر خصوصی JPEG | دسترسی مستقیم به فایل عمومی وجود ندارد |

درخواست JSON حداکثر سه مگابایت است. برای هر عملیات تازه کلید تصادفی مستقل مانند UUID بسازید. پس از قطع اتصال همان کلید و همان بدنه را تکرار کنید. نام و ترتیب فیلدهای عددی و نوع داده را ثابت نگه دارید. کلید با ورودی متفاوت تعارض می‌دهد. نتیجه اولیه در `value` و شناسه پیگیری در `reference` است. برای مانده جاری دوباره GET بزنید. خطاها شامل `error` و `fields` هستند که می‌تواند خطای کلی `form` باشد. پاسخ ۴۰۱ نیازمند ورود، ۴۰۳ محدودیت نقش، ۴۰۹ نیازمند بازخوانی نسخه یا استعلام و ۴۲۲ نیازمند تصحیح است. ۴۰۴ می‌تواند ناشی از خاموش بودن نسخه دوم باشد.

نمونه‌ها ساختگی‌اند و مقادیر داخل نشانه‌های زاویه‌دار باید از پاسخ همان پایگاه جایگزین شوند. هر خط یک درخواست مستقل است. مبالغ تومان صحیح‌اند. زمان ثبت سند به وقت تهران خوانده می‌شود و شناسه‌های نسخه از ردیف جاری می‌آیند.

## عضویت و فروش

دو سطر اول توسط مشتری، دو سطر بعدی در سطح کارکنان و برگشت توسط مدیر اجرا می‌شوند. در استعلام، حد اعتبار مجاز و مبلغ قابل پرداخت پس از مزیت بازمی‌گردد. وجه نقد، اعتبار و سکه باید دقیقاً با آن برابر باشند. نمونه برای فاکتور ششصد هزار تومانی با چهار بازیکن و بدون برداشت است.

```jsonl
{"action":"join","key":"demo-join-01","alias":"بازیکن","marketing":false,"public":false}
{"action":"qr","key":"demo-code-01","paid":0,"promo":0}
{"action":"quote","key":"demo-quote-01","invoiceId":"<invoice>","token":"<token>"}
{"action":"settle","key":"demo-settle-01","invoiceId":"<invoice>","token":"<token>","hash":"<quote.hash>","cash":600000,"paid":0,"promo":0,"mode":"equal","parts":[{"token":"<token>"},{"token":"<b>"},{"token":"<c>"},{"token":"<d>"}]}
{"action":"refund","key":"demo-refund-01","invoiceId":"<invoice>","amount":100000,"reason":"اصلاح زمان بازی","source":"cash","version":1}
```

برای حالت `percentage` وزن هر بازیکن در `weight` و مجموع ۱۰۰ است. در حالت `manual` مجموع وزن‌ها به تومان برابر خالص واجد شرایط بازی است. شناسه مزیت زمانی یا تخفیف را در `benefit` در هر دو درخواست بفرستید. در خرید جایزه و تحویل از شناسه و نسخه همان کالا یا سفارش استفاده کنید.

```jsonl
{"action":"redeem","key":"demo-shop-01","id":"<item>","version":1}
{"action":"order","key":"demo-order-01","id":"<order>","version":1,"cancel":true}
{"action":"station","key":"demo-help-01","device":"<device>","request":"کمک"}
```

## خرید، برداشت و تأیید

```jsonl
{"action":"permission","key":"demo-permit-01","category":"repairs","amount":800000,"note":"تعمیر دسته"}
{"action":"approve","key":"demo-permit-02","id":"<permit>","version":1,"reason":"بررسی قیمت"}
{"action":"expense","key":"demo-cost-01","category":"repairs","source":"mixed","amount":800000,"petty":500000,"permission":"<permit>","image":"data:image/jpeg;base64,<receipt>"}
{"action":"approve","key":"demo-cost-02","id":"<expense>","version":1,"reason":"تطبیق رسید"}
{"action":"withdraw","key":"demo-draw-01","amount":5000000,"note":"درخواست پرداخت"}
{"action":"approve","key":"demo-draw-02","id":"<withdrawal>","version":1,"reason":"تطبیق مقصد"}
{"action":"proof","key":"demo-proof-01","id":"<withdrawal>","version":2,"amount":5000000,"success":true,"at":"<YYYY/MM/DD HH:mm>","reference":"<reference>","bank":"<bank>","image":"data:image/png;base64,<proof>"}
{"action":"cancel","key":"demo-stop-01","id":"<another-pending-request>","version":1,"reason":"انصراف"}
```

مساعده با `advance` و شرح بازیافت در `recovery` ثبت می‌شود. `fund` کسری تنخواه را با لحاظ مبالغ در بررسی محاسبه می‌کند. `return` خرید را برای اصلاح می‌فرستد و `resubmit` نسخه جدید رسید و شرح را می‌گیرد. `reject` و لغو درخواست تأییدشده توسط مدیر دلیل می‌خواهند. تأیید مجوز خرید قابل پرداخت نیست. هیچ فرمانی انتقال بانکی انجام نمی‌دهد.

## ورود و گزارش

```jsonl
{"action":"preview","key":"demo-preview-01","file":"<base64>","unit":"تومان","sign":"مثبت","map":"مبلغ=بها"}
{"action":"commit","key":"demo-import-01","file":"<base64>","unit":"تومان","sign":"مثبت","map":"مبلغ=بها","id":"<preview.id>","hash":"<preview.hash>","skip":"۳","accept":"۵","confirm":true,"reason":"سطر سوم اشتباه و پنجم خرید مستقل است"}
{"action":"undo","key":"demo-undo-01","id":"<batch>","version":1,"reason":"اصلاح دسته"}
{"action":"ask","key":"demo-daily-01","question":"جمع‌بندی","period":"day"}
```

نسخه پیشنهادی سیاست، قانون و پیام را ابتدا بدون `hash` و سپس همان داده را با کلید جدید و هش پیش‌نمایش بفرستید. برای مرور کامل فرمان‌ها به [مسیریاب](../../src/lib/v2/service.ts)، [اعتبارسنجی](../../src/lib/v2/core.ts) و [آزمون اجرایی](../../scripts/acceptance.ts) مراجعه کنید.

## تکمیل گردش گروه، سالن و تنخواه

کاپیتان با `shareBooking` فهرست را می‌سازد. هر عضو با نسخه جاری رضایت یا انصراف را ثبت می‌کند. در تسویه گروهی، `team=true` و حالت مساوی را همراه کد پرداخت‌کننده و هش آخرین استعلام بفرستید. موافقت با تقسیم بازی مجوز خرج کیف دیگری ایجاد نمی‌کند.

```jsonl
{"action":"shareBooking","key":"demo-share-01","reservation":"<reservation>","team":"<team>"}
{"action":"joinBooking","key":"demo-join-01","reservation":"<reservation>","accept":true,"version":1}
{"action":"perk","key":"demo-guest-01","type":"guests","note":"مهمان"}
{"action":"combo","key":"demo-combo-01","title":"میان‌وعده","first":"<item1>","second":"<item2>","price":25000}
{"action":"requestCombo","key":"demo-order-02","id":"<combo>","version":1,"price":25000,"session":"<session>"}
{"action":"station","key":"demo-extend-01","device":"<device>","extend":"<extension.hash>","nonce":"<uuid>"}
{"action":"finish","key":"demo-finish-01","id":"<service>","version":1}
{"action":"pettyCount","key":"demo-count-01","actual":410000,"note":"علت اختلاف"}
{"action":"correctBonus","key":"demo-bonus-01","id":"<commission>","version":2,"total":150000,"reason":"مرجع اصلاح مبلغ دوره"}
{"action":"scheduleService","key":"demo-due-01","id":"<asset>","date":"<date>","reason":"بازبینی دوره‌ای"}
{"action":"completeService","key":"demo-done-01","id":"<asset>","date":"<date>","service":"<reminder>","version":1,"reason":"شرح سرویس"}
```

برای `combo` مدیر ابتدا پیش‌نمایش گرفته و سپس همان درخواست با هش و کلید تازه ثبت می‌شود. `station` بدون پارامتر تمدید ابتدا ظرفیت، بسته‌های فعال و در صورت امکان قیمت تمدید را می‌دهد. کارمند از `finish` با `reject=true` و `reason` برای رد درخواست استفاده می‌کند. در خرید دارایی، هنگام `approve` عنوان، عمر و ارزش اسقاط را در `title`، `life` و `residual` درج کنید.

در پیش‌نمایش قانون سکه‌ای، `guaranteed=true` به بودجه دقیقاً برابر تعداد ضرب در مبلغ و بازه‌ای محدود به ماه جاری نیاز دارد. ستون `simulation` سقف ظرفیت، تعداد قابل تأمین، ذخیره مورد نیاز و مانده را نشان می‌دهد. هنگام فعال‌سازی بودجه دوباره خوانده می‌شود. توقف، ذخیره مصرف‌نشده را آزاد می‌کند. فعال‌سازی مجدد به اعتبار زمانی و بودجه کافی وابسته است.

در گزارش `section=finance` پارامترهای `futureOwner` و `futureProject` رشته تاریخ و مبلغ با جداکننده `|` هستند. مقایسه قدیمی در `legacy` و نتیجه فرضی در `scenarios` جدا از عملکرد واقعی است. در `section=growth` دو فرض `incremental` و `overhead` برای برآورد بازده در `review` استفاده می‌شوند. مقادیر گزارش را با `URLSearchParams` رمزگذاری کنید و اطلاعات شخصی در پارامترهای گزارش ننویسید.

## بایگانی سوابق

فقط مدیر می‌تواند با `GET /api/v2?section=archive` فهرست نسخه‌ها و آخرین نسخه را دریافت کند. پارامتر `id` برای انتخاب نسخه است. پاسخ شامل خلاصه، ردیف‌های دارای شماره خط، مبالغ تومانی، ستون‌های منبع با پوشش شماره همراه و شناسه دانشجویی و دلایل بررسی است. ورود تنها با `CHECKPOINT_SANDBOX=1` و شناسه درخواست مستقل برای هر مرحله امکان دارد.

```jsonl
{"action":"previewArchive","key":"demo-archive-preview","file":"<xlsx-base64>"}
{"action":"stageArchive","key":"demo-archive-stage","file":"<xlsx-base64>","hash":"<preview.hash>"}
```

شناسه سند از محتوای استخراج‌شده ساخته می‌شود. نام فایل و اطلاعات جانبی خروجی اکسل روی تشخیص تکرار اثری ندارند. نسخه جدید جای قبلی را نمی‌گیرد و با آن جمع نمی‌شود. سند `legacyWorkbook` صرفاً در وضعیت `review` وارد جدول `Document` می‌شود.

برای بایگانی دفتر مالی از همان فرمان‌های `previewArchive` و `stageArchive` با فایل دارای برگه «قدیم» و برگه‌های ماهانه استفاده می‌شود. پاسخ پیش‌نمایش مالی دارای `summary.cashbook=true` است. فقط مدیر از `GET /api/v2?section=archive&book=cash` و در صورت نیاز `id` برای انتخاب نسخه استفاده می‌کند. نسخه‌ها با نوع `legacyCashbook` و وضعیت `review` در همان جدول `Document` ذخیره می‌شوند. مسیر بدون پارامتر `book` مخصوص سوابق بازی است.

مبالغ `opening`، `received`، `paid`، `closing`، `out`، `incoming` و `recorded` در پاسخ این بایگانی به ریال صحیح هستند. `sheets[].rows` فقط گردش‌های واقعی فایل، `controls` ردیف‌های انتقال و جمع و `issues` موارد نیازمند بررسی را نشان می‌دهد.

## تطبیق نرم‌افزار

فقط مدیر می‌تواند با `GET /api/v2?section=archive&book=database` خلاصه فاکتورهای قدیمی فاقد سند متناظر را ببیند. پاسخ شامل تعداد کل، تعداد و مبلغ تسویه‌شده (`verified` و `paid`)، فهرست باز و مانده (`unpaid` و `remaining`)، سایر موارد بررسی (`other`) و اختلاف تعداد حضور (`mismatched`) است. فهرست اختلاف می‌تواند با گروه‌های دیگر هم‌پوشانی داشته باشد. زمان‌های `start` و `end` اولین و آخرین شروع بازی را نشان می‌دهند. شماره‌های مشترک متمایز و تعداد ردیف‌های منطبق در خلاصهٔ برگه بازی‌ها با `matchedPhones` و `matchedRows` گزارش می‌شوند. تطبیق هیچ ثبت مالی، بدهی شخصی یا ادغام هویت انجام نمی‌دهد.
