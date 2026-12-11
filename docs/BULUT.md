# Bulut vazifalari

Kompyuteringiz o‘chiq bo‘lsa ham, telefondan vazifa bering: Claude GitHub Actions’da (loyihangizning o‘z **yopiq** repo’sida) ishlaydi, natijani Pull Request qilib qaytaradi. Siz telefondan ko‘rib chiqib “Qabul qilish” bosasiz, kompyuter yoqilganda gooma kodni o‘zi tortib oladi.

## Narx va limitlar
- GitHub: yopiq repo’lar uchun bepul tarifda oyiga **2000 daqiqa** Actions vaqti bor (kerak bo‘lsa, oshgani pullik). Har bir vazifa bir necha daqiqa oladi; bitta ish eng ko‘pi bilan 120 daqiqa.
- Claude: ishlatiladigan limit **Claude obunangizdan** olinadi (kompyuterdagi bilan umumiy). Alohida to‘lov yo‘q.

## Sozlash (bir marta, kompyuterda)
Loyihani oching, tepadagi **Bulut** tugmasini bosing va 4 qadamni bajaring. Har qadam yonida holat belgisi chiqadi.

1. **GitHub repo.** “GitHub” tugmasidan repo’ni ulang yoki (gh CLI o‘rnatilgan va `gh auth login` qilingan bo‘lsa) “Yopiq repo yaratish” ni bosing. gh bo‘lmasa github.com/new orqali **Private** repo yarating.
2. **Workflow fayli.** “Workflow faylini qo‘shish” — `.github/workflows/gooma-cloud.yml` yoziladi, commit va push qilinadi. Fayl faqat **repo egasi** (issue’ga `gooma` yorlig‘i qo‘yganda yoki izohda `@claude` yozganda) ishga tushadi; begonalar uchun hech qachon. Model standart `claude-sonnet-5-5`, paneldan o‘zgartirish mumkin. Deploy/nashr buyruqlari taqiqlangan.
   - Agar PR ochilmasa: repo > Settings > Actions > General > **Allow GitHub Actions to create and approve pull requests** ni yoqing (gooma buni avtomatik yoqishga urinadi).
3. **Claude tokeni.** Terminalda `claude setup-token` ni bajaring, chiqqan tokenni panelga qo‘ying va “GitHub’ga yozish” ni bosing (`gh secret set CLAUDE_CODE_OAUTH_TOKEN`, token stdin orqali uzatiladi, saqlanmaydi). Qo‘lda: repo > Settings > Secrets and variables > Actions > New repository secret, nomi `CLAUDE_CODE_OAUTH_TOKEN`.
4. **Telefon uchun kalit.** GitHub > Settings > Developer settings > Fine-grained tokens > Generate:
   - Repository access: **Only select repositories** — faqat shu repo.
   - Permissions: Issues (Read and write), Pull requests (Read and write), Contents (Read and write), Metadata (Read-only), Actions (Read-only).
   
   Tokenni faqat telefonda o‘zingiz yozasiz; u gooma ulanishi orqali **yuborilmaydi**.

## Telefonda
1. Ilovada **Bulut** bo‘limini oching (kompyuterga ulanish shart emas).
2. Repo nomini (`egasi/nomi`; panel QR’ini skanerlash ham mumkin), tokenni va o‘zingiz o‘ylagan **PIN**ni kiriting. Token PIN bilan shifrlanib qurilmada saqlanadi; har ochilganda PIN so‘raladi.
3. **+** tugmasi: sarlavha va tavsif yozing — issue `gooma` yorlig‘i bilan yaratiladi va Claude ishga tushadi.
4. Ro‘yxat har 20 soniyada yangilanadi. Holatlar: *Navbatda*, *Ishlayapti*, *Tayyor*, *Xato*.
5. Vazifa ichida: Claude izohi, ish holati, o‘zgargan fayllar (+/-). Tugmalar: **Qabul qilish** (PR squash merge), **Tuzat** (`@claude …` izohi), **Bekor qilish** (issue yopiladi).

## Xavfsizlik
- Workflow faqat repo egasi uchun; repo yopiq bo‘lsin.
- Telefon tokeni bitta repo bilan cheklangan va muddatli qilib yarating. Telefon yo‘qolsa, GitHub’da tokenni o‘chiring (Revoke).
- Claude kodni PR sifatida beradi; Siz qabul qilmaguningizcha asosiy branch o‘zgarmaydi.

## Muammolar
| Belgi | Sabab |
|---|---|
| Vazifa “Navbatda”da qotib qoldi | Workflow push qilinmagan yoki Actions o‘chirilgan |
| “Xato” | Claude tokeni (secret) yo‘q/eskirgan yoki Actions daqiqalari tugagan: Actions bo‘limida logni ko‘ring |
| “Ruxsat yetarli emas” | Telefon tokeni ruxsatlari yetarli emas |
| PR yo‘q, faqat branch | “Allow GitHub Actions to create … pull requests” yoqilmagan |
