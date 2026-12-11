# gooma — yuklab olish sahifasi

Statik sahifa: `index.html`, `styles.css`, `main.js`. Freymvork yo‘q, CDN yo‘q, to‘liq oflayn.

## Yuklamalarni ulash

Ikki yo‘l:

1. Build fayllarini `downloads/` papkasiga qo‘ying (nomlari `main.js` boshidagi `DOWNLOADS` obyektiga mos bo‘lsin).
2. Yoki `DOWNLOADS` ichidagi URL'larni GitHub Releases manziliga almashtiring, masalan
   `https://github.com/<user>/<repo>/releases/download/v0.1.0/gooma-0.1.0-x86_64.AppImage`.

`DOWNLOADS.available` ichida fayl tayyor bo‘lsa `true` qiling — "Tez orada" belgisi yo‘qoladi va tugma ishlaydi.
Versiya (`version`) sahifadagi barcha joylarda avtomatik yangilanadi (fayl nomlari tekst sifatida qo‘lda yoziladi).

## Joylashtirish (bepul)

- **GitHub Pages**: `apps/landing` mazmunini alohida repo yoki `gh-pages` tarmog‘iga qo‘ying, Settings > Pages bo‘limida yoqing.
- **Cloudflare Pages**: repo'ni ulang, build buyrug‘i bo‘sh, output papka `apps/landing`.

Katta fayllarni (`.AppImage`, `.exe`) Pages'ga emas, GitHub Releases'ga joylash tavsiya etiladi (Pages'da fayl hajmi cheklangan).
