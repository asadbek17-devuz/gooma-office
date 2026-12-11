# gooma — joriy holat va qo'llanma

_Yangilangan: 2026-12-11_

## Tayyor

| Qism | Holat |
|---|---|
| Kompyuter dasturi (Linux, Windows) | Saytda: https://asadbek17-devuz.github.io/gooma-release/ |
| Telefon ilovasi (iPhone, https) | https://asadbek17-devuz.github.io/gooma-release/app/ → Bosh ekranga qo'shish |
| Android | Saytdan APK |
| Telefonni juftlash | QR bir marta skanerlanadi (iPhone: "QR ni rasmga olish") |
| Internet orqali ulanish | Kompyuterda "Internet orqali ulanish" (Cloudflare tunnel, bepul) |
| Uxlab qolmasin | gooma ochiq turganda laptop uxlamaydi |
| Bulut (kompyuter o'chiq bo'lsa ham) | GitHub Actions orqali; `gooma-sinov` da sinaldi — ishlaydi |
| Telefondan yangi loyiha | Ha (papkani kompyuter o'zi tanlaydi) |
| Papka o'chirilsa | Loyiha to'xtaydi, papka qayta yaratilmaydi; "Loyihani o'chirish" |
| Kim nima qilyapti | Tushunarli nomlar (Tester-1, Frontend-1) va panel |
| Limit | Claude'dagidek "… % ishlatildi" |
| Loyihalar ekrani | Yangi, toza dizayn |

## Bulutni sozlash (bir loyiha uchun)

1. Loyiha GitHub'da **yopiq repo** bo'lsin.
2. Kompyuterda gooma → loyiha → **Bulut**: workflow fayli qo'shiladi.
3. **Claude kaliti:** terminalda `claude setup-token` → sariq kalitni nusxalash →
   `github.com/<egasi>/<repo>/settings/secrets/actions` → `CLAUDE_CODE_OAUTH_TOKEN` → Update.
4. `Settings → Actions → Workflow permissions`: **Read and write** + **Allow GitHub Actions to create and approve pull requests** → Save.
5. **Telefon uchun GitHub token:** `github.com/settings/personal-access-tokens/new` →
   repo tanlash; Issues, Pull requests, Contents: Read and write; Actions: Read-only.
6. Telefonda (https ilova) **Bulut → Sozlamalar**: repo, token, PIN → Saqlash.
7. **+** → vazifa yozing → natija PR bo'lib keladi → GitHub'da **Merge**.

Kalitlarni chatga, skrinshotga yoki kodga qo'ymang.

## Ishlanmoqda

- Bulut endi bir martalik: kompyuterda "Claude kalitini saqlash (bir marta)" + "Bulutni yoqish"; telefonda bitta token, repolar ro'yxatdan tanlanadi (haqiqiy qurilmada sinalmagan).
- Telefonda vazifa holati tuzatildi (PR tayyor, Bajarildi, Xato).
- gooma'dagi "Claude kalitini bir bosishda ulash" tugmasi haqiqiy sharoitda qotib qoldi — tuzatiladi.

## Haqiqiy qurilmada hali sinalmagan

- Internet orqali ulanish (mobil internetda ofisni ko'rish).
- Bir telefonda ikki kompyuter.
- Telefondan yangi loyiha ochish.
