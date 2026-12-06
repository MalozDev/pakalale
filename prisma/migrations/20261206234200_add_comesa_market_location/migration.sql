INSERT INTO "locations" (
  "id",
  "name",
  "slug",
  "description",
  "location_type",
  "parent_location_id",
  "province",
  "cluster",
  "hierarchy",
  "status",
  "launched_at",
  "boundaries",
  "image",
  "shop_count",
  "user_count",
  "rating",
  "specialties",
  "hours",
  "contact",
  "created_at",
  "updated_at"
)
SELECT
  gen_random_uuid(),
  'Comesa',
  'comesa',
  'Comesa market location in the CBD cluster',
  'Area',
  cluster."id",
  province."name",
  cluster."name",
  jsonb_build_object('country', 'Zambia', 'province', province."name", 'cluster', cluster."name", 'location', 'Comesa'),
  'Active',
  CURRENT_TIMESTAMP,
  jsonb_build_object('radiusKm', 1, 'boundsLabel', 'Comesa market location'),
  '',
  0,
  0,
  0,
  ARRAY[]::TEXT[],
  '',
  '',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "locations" AS cluster
JOIN "locations" AS province ON province."id" = cluster."parent_location_id"
WHERE cluster."slug" = 'cbd'
  AND cluster."location_type" = 'Cluster'
  AND province."slug" = 'lusaka'
  AND province."location_type" = 'Province'
  AND NOT EXISTS (SELECT 1 FROM "locations" WHERE "slug" = 'comesa')
ON CONFLICT ("slug") DO NOTHING;
