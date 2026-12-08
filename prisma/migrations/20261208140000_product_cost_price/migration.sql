-- A product has two prices: what the customer pays (price) and what the shop
-- paid to stock it (cost_price). The gap between them is the shop's profit, so
-- it must never be treated as a discount.
ALTER TABLE "products" ADD COLUMN "cost_price" DECIMAL(12,2);

ALTER TABLE "products"
  ADD CONSTRAINT "products_cost_price_nonnegative" CHECK ("cost_price" IS NULL OR "cost_price" >= 0);
