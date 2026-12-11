# gooma

Claude agentlari ishlaydigan virtual ofis — Linux va Windows uchun desktop dastur.
Siz oddiy so‘z bilan yozasiz → PM kuchli promptlarga aylantiradi → agentlar (dasturchi, tester, xavfsizlik, server, kotiba, tejamkor) ishlaydi → siz hammasini o‘yindagidek ofisda ko‘rasiz.

Dizayn: https://claude.ai/artifact/CQdgMWPYYNZmdjC3VkXKVb

## Modullar

| Modul | Papka | Vazifasi | Texnologiya |
|---|---|---|---|
| `@gooma/shared` | `packages/shared` | Umumiy shartnoma: rollar, vazifalar, hodisalar, buyruqlar | TypeScript |
| `@gooma/office` | `packages/office` | O‘yin ofisi: xonalar, robotlar, yo‘l topish (A*), pufakchalar | PixiJS 8 |
| `@gooma/db` | `packages/db` | Loyihalar, agentlar, sessiyalar, vazifalar, hisobotlar | PostgreSQL (`pg`) |
| `@gooma/engine` | `packages/engine` | PM rejalashtirish, navbat, claude CLI ishga tushirish, worktree, LOYIHA.md, Tejamkor, hisobotlar, kirish | Node.js |
| `@gooma/desktop` | `apps/desktop` | Electron oynasi: Kirish, Jamoa, Loyihalar, Ofis ekranlari | Electron + React + Vite |

## Ishga tushirish

```bash
pnpm install
cp .env.example .env          # lokal PostgreSQL manzili
pnpm --filter @gooma/db migrate
pnpm dev                      # GOOMA_DRY_RUN=1 — limit sarflamaydigan sinov rejimi
```

Hammasi lokalda ishlaydi: server sotib olish shart emas. Agentlar o‘rnatilgan `claude` CLI orqali sizning akkauntingizdan foydalanadi.

## Paketlash

```bash
pnpm --filter @gooma/desktop dist:linux   # apps/desktop/release/ ichiga AppImage + .deb
pnpm --filter @gooma/desktop dist:win     # NSIS o‘rnatuvchi (.exe), x64
```

Sozlama: `apps/desktop/electron-builder.yml`, ikonkalar: `apps/desktop/build/`. Faqat `node-pty` paketga `node_modules` sifatida kiradi (qolgani esbuild/vite bilan bundle qilinadi).
- `.deb` uchun `fpm` kerak: Fedora’da `sudo dnf install libxcrypt-compat`.
- Windows `.exe` ni Linux’da yig‘ish uchun `wine` kerak (`sudo dnf install wine`); aks holda Windows mashinada `pnpm --filter @gooma/desktop dist:win` ishga tushiring.
