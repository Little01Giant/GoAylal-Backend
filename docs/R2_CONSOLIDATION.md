# R2 нэгтгэл: нэг Cloudflare account, хоёр bucket

Зорилго: temuul.mn-ийн `temuul` bucket-ийг goaylal.mn-ийн Cloudflare account руу зөөнө. Хоёр сайт хоёр тусдаа bucket-тэй, нэг account дээр байна.

**Фаз 1 (одоо):** public URL-ээ `pub-….r2.dev`-ээр үргэлжлүүлнэ. Custom domain БАЙХГҮЙ, учир нь `goaylal.mn`, `temuul.mn` хоёрын DNS нь `ns1-4.dns.mn` дээр байгаа бөгөөд Cloudflare zone биш.
**Фаз 2 (дараа нь):** DNS-ээ Cloudflare руу шилжүүлж `cdn.*` custom domain холбоно (доорх "Фаз 2").

| Сайт | Bucket | Public URL (Фаз 1) | Key prefix |
|---|---|---|---|
| goaylal.mn | `goaylal` (байгаа, өөрчлөлтгүй) | `https://pub-83fca96d5b9048f795fabbfcdabba275.r2.dev` | `attractions/…` |
| temuul.mn (D:\Togsogch) | `temuul` (goaylal account дээр шинээр) | шинэ `pub-….r2.dev` (bucket үүсгэсний дараа гарна) | `universities/…` |

Хуучин temuul public URL: `https://pub-e1b470937b734fdba27a830596c56a7d.r2.dev`

Goaylal талд **код, DB-д юу ч өөрчлөхгүй**.

## Фаз 1

### 1. Cloudflare dashboard (гараар)
1. goaylal account → R2 → **Create bucket** `temuul`.
2. `temuul` bucket → **Settings → Public Development URL → Enable**. Гарсан `https://pub-….r2.dev` хаягийг тэмдэглэнэ.
3. **Manage R2 API Tokens** → `temuul` bucket-д л хязгаарласан, Object Read & Write эрхтэй token (`temuul-rw`) үүсгэнэ.
4. Хуучин account-ын `temuul` bucket-д Read-only token (`temuul-old-read`) үүсгэнэ (хуулалтад).
5. Хоёр bucket-ийн (`goaylal`, `temuul`) нийт хэмжээ, объектын тоог тэмдэглэнэ.

### 2. Файл хуулах (rclone)
`rclone config`-д хоёр remote: `old` (хуучин temuul account), `new` (goaylal account). Хоёулаа type `s3`, provider `Cloudflare`, endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. `new` remote-д `temuul-rw` token-ийг ашиглана.

```powershell
rclone lsf old:temuul --recursive | Measure-Object -Line
rclone copy old:temuul new:temuul --progress --transfers 16 --checksum
rclone check old:temuul new:temuul --one-way
```

`rclone check` алдаагүй дуусах ёстой. Хуучин bucket-ийг ЭНД УСТГАХГҮЙ.

### 3. Temuul (D:\Togsogch\backend) тохиргоо
`.env` ба `.env.production.local` доторх `R2_*`-ийг солино:

```
R2_ACCOUNT_ID=<goaylal account id>
R2_ACCESS_KEY_ID=<temuul-rw>
R2_SECRET_ACCESS_KEY=<temuul-rw>
R2_BUCKET=temuul
R2_PUBLIC_URL=<temuul bucket-ийн шинэ pub-….r2.dev>
```

DB-ийн URL-уудыг шинэчилнэ (эхлээд DB backup, дараа нь dry-run):

```powershell
cd D:\Togsogch\backend
node scripts/rewrite-media-urls.mjs --from https://pub-e1b470937b734fdba27a830596c56a7d.r2.dev --to <шинэ temuul pub-….r2.dev>
node scripts/rewrite-media-urls.mjs --from https://pub-e1b470937b734fdba27a830596c56a7d.r2.dev --to <шинэ temuul pub-….r2.dev> --apply --yes-remote
```

`--yes-remote` нь зөвхөн `MONGODB_URI` нь `mongodb+srv://` үед хэрэгтэй.

### 4. Шалгах
- Temuul сайтын сургуулийн лого, зураг ачаалагдаж байгаа эсэх; console-д 404 байхгүй.
- Frontend `next.config.mjs`-д зургийн hostname хязгаарлалт байхгүй (`remotePatterns` байхгүй) тул нэмж засах зүйлгүй.
- Хэд хоногийн дараа хуучин `temuul` bucket, түүний token-уудыг устгана. Эхлээд бүх зүйл ажиллаж байгааг баталгаажуулна.

## Фаз 2: custom domain (дараа нь, DNS шилжүүлэх үед)
1. DNS бичлэгийн нөөц: `dns.mn` дээрх БҮХ бичлэг (A, AAAA, CNAME, MX, TXT, SRV гэх мэт)-ийг хуулж аваад хадгална. Имэйл (MX, SPF, DKIM) алдагдвал имэйл унана.
2. Cloudflare-д `goaylal.mn`, `temuul.mn` zone-ыг нэмж (Free plan), бичлэгүүдийг дүйцүүлж оруулна. Cloudflare-ийн автоматаар хайсан бичлэгийг гараар тулгана.
3. Datacom (registrar) дээрээс nameserver-ийг Cloudflare-ийнх болгож солино. Хоёр domain-ыг нэг дор бус, нэгийг нь эхэлж хийж шалгана. Эхлээд хамгийн бага ачаалалтай нь.
4. Zone Active болсны дараа bucket бүрийн **Settings → Custom Domains**: `goaylal` → `cdn.goaylal.mn`, `temuul` → `cdn.temuul.mn`. Minimum TLS **1.2**.
5. `scripts/rewrite-media-urls.mjs`-ээр DB-ийн URL-уудыг (`pub-….r2.dev` → `cdn.*`) дахин dry-run, дараа нь `--apply` хийнэ. Env-ийн public URL-уудыг ч шинэчилнэ.
6. Goaylal-ийн `Travel project/next.config.ts`-д `cdn.goaylal.mn` hostname нэмнэ. Дараа нь `r2.dev` public access-ийг унтрааж, `**.r2.dev`-ийг хасна.
7. Нэг зүйл анхаарна: Монголын `.mn` domain-ийн nameserver-ийг солих журам registrar-аас хамаарна. Datacom-тай урьдчилан лавлаарай.
