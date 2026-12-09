ALTER TABLE "locations"
  ADD COLUMN IF NOT EXISTS "province" TEXT,
  ADD COLUMN IF NOT EXISTS "cluster" TEXT;

UPDATE "locations"
SET
  "province" = "name",
  "cluster" = '',
  "hierarchy" = jsonb_build_object('country', 'Zambia', 'province', "name", 'cluster', '', 'location', '')
WHERE "location_type" = 'Province';

UPDATE "locations" AS cluster
SET
  "location_type" = 'Cluster',
  "parent_location_id" = province."id",
  "province" = province."name",
  "cluster" = cluster."name",
  "hierarchy" = jsonb_build_object('country', 'Zambia', 'province', province."name", 'cluster', cluster."name", 'location', '')
FROM "locations" AS province
WHERE cluster."location_type" IN ('District', 'Town')
  AND lower(cluster."name") = lower(cluster."cluster")
  AND lower(province."name") = lower(cluster."province")
  AND province."location_type" = 'Province';

UPDATE "locations" AS market
SET
  "parent_location_id" = cluster."id",
  "province" = province."name",
  "cluster" = cluster."name",
  "hierarchy" = jsonb_build_object('country', 'Zambia', 'province', province."name", 'cluster', cluster."name", 'location', market."name")
FROM "locations" AS cluster
JOIN "locations" AS province ON province."id" = cluster."parent_location_id"
WHERE market."location_type" = 'Area'
  AND cluster."location_type" = 'Cluster'
  AND lower(market."province") = lower(province."name")
  AND lower(market."cluster") = lower(cluster."name");

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "locations" AS node
    WHERE (node."location_type" = 'Province' AND node."parent_location_id" IS NOT NULL)
       OR (node."location_type" = 'Cluster' AND NOT EXISTS (
         SELECT 1 FROM "locations" AS parent
         WHERE parent."id" = node."parent_location_id" AND parent."location_type" = 'Province'
       ))
       OR (node."location_type" = 'Area' AND NOT EXISTS (
         SELECT 1 FROM "locations" AS parent
         WHERE parent."id" = node."parent_location_id" AND parent."location_type" = 'Cluster'
       ))
       OR node."location_type" NOT IN ('Province', 'Cluster', 'Area')
  ) THEN
    RAISE EXCEPTION 'Existing locations do not form a province -> cluster -> location tree';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "locations_parent_location_id_idx" ON "locations"("parent_location_id");

CREATE OR REPLACE FUNCTION enforce_location_tree() RETURNS trigger AS $$
DECLARE
  parent_type "location_type";
BEGIN
  IF NEW."location_type" = 'Province' THEN
    IF NEW."parent_location_id" IS NOT NULL THEN
      RAISE EXCEPTION 'A province cannot have a parent location';
    END IF;
  ELSIF NEW."location_type" = 'Cluster' THEN
    SELECT "location_type" INTO parent_type
    FROM "locations"
    WHERE "id" = NEW."parent_location_id";
    IF parent_type IS DISTINCT FROM 'Province'::"location_type" THEN
      RAISE EXCEPTION 'A cluster must belong to a province';
    END IF;
  ELSIF NEW."location_type" = 'Area' THEN
    SELECT "location_type" INTO parent_type
    FROM "locations"
    WHERE "id" = NEW."parent_location_id";
    IF parent_type IS DISTINCT FROM 'Cluster'::"location_type" THEN
      RAISE EXCEPTION 'A location must belong to a cluster';
    END IF;
  ELSE
    RAISE EXCEPTION 'Only province, cluster, and market location nodes are supported';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "locations_enforce_tree"
BEFORE INSERT OR UPDATE OF "location_type", "parent_location_id" ON "locations"
FOR EACH ROW EXECUTE FUNCTION enforce_location_tree();
