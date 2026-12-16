// Only static offline copy. Never cache authenticated HTML, codes or receipts.
self.addEventListener("fetch",e=>{
 if(e.request.mode==="navigate"&&new URL(e.request.url).pathname.startsWith("/account/"))
 e.respondWith(fetch(e.request).catch(()=>new Response('<html lang="fa" dir="rtl"><meta charset="utf-8"><h1>ارتباط قطع است</h1><a href="">تلاش دوباره</a></html>',{headers:{"Content-Type":"text/html; charset=utf-8"}})))
})
