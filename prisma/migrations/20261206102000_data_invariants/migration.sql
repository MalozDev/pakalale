ALTER TABLE "products"
  ADD CONSTRAINT "products_price_nonnegative" CHECK ("price" >= 0),
  ADD CONSTRAINT "products_original_price_nonnegative" CHECK ("original_price" IS NULL OR "original_price" >= 0),
  ADD CONSTRAINT "products_stock_nonnegative" CHECK ("stock" >= 0),
  ADD CONSTRAINT "products_rating_range" CHECK ("rating" IS NULL OR "rating" BETWEEN 0 AND 5),
  ADD CONSTRAINT "products_reviews_nonnegative" CHECK ("reviews" >= 0),
  ADD CONSTRAINT "products_sold_count_nonnegative" CHECK ("sold_count" >= 0);

ALTER TABLE "shops"
  ADD CONSTRAINT "shops_rating_range" CHECK ("rating" IS NULL OR "rating" BETWEEN 0 AND 5),
  ADD CONSTRAINT "shops_reviews_nonnegative" CHECK ("total_reviews" >= 0),
  ADD CONSTRAINT "shops_views_nonnegative" CHECK ("total_views" >= 0),
  ADD CONSTRAINT "shops_sales_nonnegative" CHECK ("total_sales" >= 0),
  ADD CONSTRAINT "shops_revenue_nonnegative" CHECK ("total_revenue" >= 0),
  ADD CONSTRAINT "shops_response_rate_range" CHECK ("response_rate" BETWEEN 0 AND 100);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_subtotal_nonnegative" CHECK ("subtotal" >= 0),
  ADD CONSTRAINT "orders_delivery_fee_nonnegative" CHECK ("delivery_fee" >= 0),
  ADD CONSTRAINT "orders_total_nonnegative" CHECK ("total" >= 0),
  ADD CONSTRAINT "orders_commission_amount_nonnegative" CHECK ("commission_amount" IS NULL OR "commission_amount" >= 0),
  ADD CONSTRAINT "orders_commission_rate_range" CHECK ("commission_rate" IS NULL OR "commission_rate" BETWEEN 0 AND 0.5);

ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_quantity_positive" CHECK ("quantity" > 0),
  ADD CONSTRAINT "order_items_unit_price_nonnegative" CHECK ("unit_price" >= 0);

ALTER TABLE "order_delivery"
  ADD CONSTRAINT "order_delivery_fee_nonnegative" CHECK ("fee" >= 0),
  ADD CONSTRAINT "order_delivery_distance_nonnegative" CHECK ("distance_km" IS NULL OR "distance_km" >= 0),
  ADD CONSTRAINT "order_delivery_eta_nonnegative" CHECK ("eta_minutes" IS NULL OR "eta_minutes" >= 0);

ALTER TABLE "order_escrow"
  ADD CONSTRAINT "order_escrow_amount_nonnegative" CHECK ("amount" >= 0),
  ADD CONSTRAINT "order_escrow_goods_nonnegative" CHECK ("goods_amount" >= 0),
  ADD CONSTRAINT "order_escrow_delivery_fee_nonnegative" CHECK ("delivery_fee" >= 0),
  ADD CONSTRAINT "order_escrow_shop_payout_nonnegative" CHECK ("shop_payout" IS NULL OR "shop_payout" >= 0),
  ADD CONSTRAINT "order_escrow_courier_payout_nonnegative" CHECK ("courier_payout" IS NULL OR "courier_payout" >= 0);

ALTER TABLE "reviews"
  ADD CONSTRAINT "reviews_rating_range" CHECK ("rating" BETWEEN 1 AND 5);

ALTER TABLE "locations"
  ADD CONSTRAINT "locations_rating_range" CHECK ("rating" BETWEEN 0 AND 5),
  ADD CONSTRAINT "locations_counts_nonnegative" CHECK ("shop_count" >= 0 AND "user_count" >= 0);

ALTER TABLE "platform_config"
  ADD CONSTRAINT "platform_config_commission_rate_range" CHECK ("commission_rate" BETWEEN 0 AND 0.5),
  ADD CONSTRAINT "platform_config_service_fee_nonnegative" CHECK ("service_fee_flat" >= 0);