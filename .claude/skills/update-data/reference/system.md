# Системд унших, бичих

Бүх командыг `D:\Projects\GoAylal\travel-backend`-ээс ажиллуулна.

## Унших

- Нийтийн мэдээлэл (нууцгүй): `https://api.goaylal.mn/api/v1/destinations`, `/destinations/<key>`, `/destinations/suggested-trips`. `sourceUrl` эндээс харагдахгүй.
- Эх сурвалжтай нь (Atlas, **хэрэглэгчээс зөвшөөрөл авна**):

```powershell
node .claude/skills/update-data/scripts/catalog-db.mjs export ..\_backup_prices_<огноо>
```

Энэ нь нөөц болохын зэрэгцээ шалгах жагсаалт болно.

## Өөрчлөлтийн файл

```json
[
  { "collection": "hotels", "match": { "destinationKey": "seoul", "seedId": "hotel-sl-level-1" },
    "set": { "pricePerNight": 120000, "priceCheckedAt": "2027-01-15" } }
]
```

Тааруулах түлхүүр: `attractions`/`hotels`/`transports` = `destinationKey`+`seedId`; `suggested_trips` = `slug`; `city_links` = `from`+`to`+`mode`; `destinations` = `key`. Файлыг уншсан үнээсээ скриптээр үүсгэ, гараар бүү хуул.

## Бичих

```powershell
node .claude/skills/update-data/scripts/catalog-db.mjs apply <changes.json>
```

Энэ нь туршилт (юу өөрчлөгдөхийг харуулна, бичихгүй). Хэрэглэгч "тийм" гэсний дараа `--write` нэмнэ. Хуучин утгыг `<changes.json>.undo.json`-д хадгалдаг, буцаах бол тэр файлыг `apply --write` хийнэ. Шинэ мөр үүсгэхгүй, устгахгүй.

Сайт 1–60 минутын кэштэй тул шинэ үнэ тэр дороо харагдахгүй байж болно.

## Локал demo (бодит санд хүрэхгүй)

- Серверийн скрипт: `D:\Projects\GoAylal\multi-city\demo\demo-backend.mjs` (`cities.json`, `suggested-trips.json`, `data\network.json`-ыг уншина). Өгөгдөл солиход дахин асаана.
- Олон хотын шинэ үнийг оруулах (нөөц өөрөө авна):

```powershell
node .claude/skills/update-data/scripts/apply-network.mjs <price-check.json> --write
```

- Маршрутын бодит үнийг хуучин ба шинэ өгөгдлөөр тулгах:

```powershell
node .claude/skills/update-data/scripts/compare-routes.mjs <хуучин network.json> <шинэ network.json>
```

**Замын үнийг гараар нэмж бүү тооц:** сервер хотын дарааллыг сольж, хоёр талын тийзний үнэ хэрэглэдэг тул зөрнө.

`<price-check.json>` хэлбэр: `{"checkedOn":"YYYY-MM-DD","legs":[{"from":"beijing","to":"seoul","new":422800}]}`.

## Анхаар

- `feat/multi-city` кодыг `.env`-тэй нь локалд бүү асаа: Atlas-д collection үүсгэнэ.
- Олон хотын өгөгдлийг (`city_links`, `city_routes`) 2026-12-28 хүртэл энэ ажлаар бодит санд импортлоогүй. Санд байхгүй бол D алхмыг зөвхөн локал файлд хийнэ; эхний импорт тусдаа зөвшөөрөлтэй.
