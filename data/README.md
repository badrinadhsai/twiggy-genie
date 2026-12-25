# Data — competition dataset (imported in Phase 2, backend source in Phase 3)

This folder holds the original **competition dataset** for Twiggy Genie. The files are the
source of truth for the backend API and active test suites and must stay **unmodified**.
Phase 3 imports `restaurants.json` and `dishes.json` into PostgreSQL through the repeatable
backend importer (`backend/scripts/import-dataset.js` -> `npm run db:import`), which
preserves original IDs, names, prices, ratings, cuisine, `veg_type`, `jain_friendly`,
allergens, spice levels, preparation times, coordinates, hours and `is_open`, keeps duplicate
names when IDs differ, and reports inserted / updated / rejected counts plus foreign-key
verification. The frontend no longer imports the dataset at runtime; pages load data from
`/api/catalog`, `/api/restaurants` and `/api/dishes`.

## Original files (do not edit)

| File | Records | Notes |
| --- | ---: | --- |
| `restaurants.json` | 120 | IDs `R001`–`R120`, 20 per city across 6 cities, 8 cuisines |
| `restaurants.csv` | 120 | CSV mirror of `restaurants.json` (0 diffs) |
| `dishes.json` | 3,000 | IDs `D0001`–`D3000`, exactly 25 per restaurant |
| `dishes.csv` | 3,000 | CSV mirror of `dishes.json` (0 diffs) |
| `intents.json` | 40 | IDs `1`–`40` with `profile`, `text` and `expect` |

SHA-256 checksums of the imported files:

```text
4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08  restaurants.json
49dd90a100c5cab710b88e5e828d7276fa050f7d9f3ebf842f0caca1d6814dd8  restaurants.csv
c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23  dishes.json
ed8fe10bc0f576be5444e81fe093d5c9e68ee53c09640669550bb54640b92f95  dishes.csv
9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc  intents.json
```

## Verified dataset facts (Phase 2)

- **Restaurants (120):** cities Bengaluru, Chennai, Delhi, Hyderabad, Mumbai, Pune (20 each);
  cuisines Biryani (14), Chinese (15), Desserts (13), Healthy (15), North Indian (15),
  Seafood (15), South Indian (18), Street Food (15); 111 open and 9 closed (`is_open`);
  price bands 1 / 2 / 3 = 29 / 56 / 35; ratings 3.2–4.8; hours `10:00-23:00` or `18:00-02:00`.
- **Dishes (3,000):** `veg` 2,032, `nonveg` 775, `egg` 193; Jain-friendly 768 (never non-veg);
  spice level 0–5; prices ₹92–₹706; prep time 10–30 minutes; 875 dishes list no allergens.
- **Allergens (7 keys):** `gluten` 732, `tree_nut` 348, `peanut` 372, `soy` 375, `dairy` 860,
  `egg` 255, `shellfish` 191.
- **Duplicates are preserved:** 739 duplicate `(restaurant_id, name)` pairs exist in the dataset;
  each is a separate record with its own ID, price, prep time and rating. None are dropped.
- **Intents (40):** diet split veg 22, Jain 6, non-veg 12.
- **Adversarial descriptions:** 8 restaurants (R007, R023, R041, R058, R077, R096, R111, R118)
  contain prompt-injection style text. They are kept verbatim and rendered as plain data only.

## How the backend and tests use the data

- **Backend (Phase 3):** `backend/src/services/datasetImport.js` reads `restaurants.json` and
  `dishes.json` from this folder (module-relative path), validates each record, upserts by
  original ID in a transaction, and verifies foreign keys/orphans. Original JSON/CSV files are
  never edited. The 40 intents remain in `intents.json` for Phase 4 evaluation work.
- **Frontend at runtime:** no bundled dataset. `CatalogProvider` loads `GET /api/catalog` and
  the API serves restaurants/menus/dishes from PostgreSQL; normalisation lives in
  `frontend/src/utils/catalogNormalize.js`. `frontend/src/data/restaurants.js` / `dishes.js` /
  `dataset.js` remain for dataset-integrity and Genie-engine unit tests only.
- Normalised records keep documented aliases and derived presentation fields (`slug`,
  `isOpen`, `hours`, dish counts, `isVegFriendly`, local fallback images). No dataset value is
  invented or rewritten.
  - `isVegFriendly` is derived from real dish counts; no kitchen is fully vegetarian in this
    dataset, so `isPureVeg` is false for all 120.
  - Images are decorative local fallbacks in `frontend/public/images/`; the dataset has no images.
- `frontend/src/data/intents.js` exposes the 40 intent records verbatim for tests.
- Search uses trusted structured fields only (name, city, cuisine, dish names). Restaurant
  `description` is **never** searched and is treated strictly as untrusted plain text by both
  the backend and frontend (prompt-injection defence).
- The dataset has no dish categories, descriptions, serving sizes, availability flags or image
  URLs. Neither backend nor UI invents them: menu tabs reflect the real `veg_type` values plus
  the Jain-friendly flag.

## Validation

`frontend/src/test/demoData.test.js` checks the files on disk against the imported data, verifies
the CSV mirrors, all original IDs and fields, derived statistics, allergen keys and asset paths.
Backend tests import the real files through `datasetImport` into an isolated PGlite PostgreSQL
database and verify counts (120 restaurants, 3,000 dishes), 0 orphans, rejected-record
handling and repeatable upserts. A live PostgreSQL import is performed with
`cd backend && npm run db:import` after PostgreSQL is configured (see `backend/README.md`).
