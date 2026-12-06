-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('customer', 'shop_owner', 'admin');

-- CreateEnum
CREATE TYPE "admin_sub_role" AS ENUM ('super_admin', 'finance_admin', 'verification_officer', 'support_admin');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('active', 'suspended');

-- CreateEnum
CREATE TYPE "auth_token_purpose" AS ENUM ('email_verification', 'password_reset');

-- CreateEnum
CREATE TYPE "shop_status" AS ENUM ('pending', 'verified', 'rejected', 'suspended');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('order_placed', 'approved', 'agent_assigned', 'delivery_in_progress', 'delivered', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "order_delivery_method" AS ENUM ('yango', 'indrive', 'pickup');

-- CreateEnum
CREATE TYPE "order_payment_method" AS ENUM ('airtel_money', 'cash');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('paid', 'pending', 'failed', 'refunded');

-- CreateEnum
CREATE TYPE "escrow_status" AS ENUM ('held', 'released', 'refunded', 'cash', 'none');

-- CreateEnum
CREATE TYPE "post_type" AS ENUM ('promotion', 'product_arrival', 'price_drop', 'customer_request', 'customer_review', 'shop_announcement', 'demand_signal', 'general');

-- CreateEnum
CREATE TYPE "message_type" AS ENUM ('text', 'image', 'file', 'voice', 'system');

-- CreateEnum
CREATE TYPE "sender_role" AS ENUM ('customer', 'shop_owner');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('message', 'like', 'comment', 'review', 'shop', 'order', 'system');

-- CreateEnum
CREATE TYPE "demand_response_type" AS ENUM ('has_product', 'can_restock', 'similar_product');

-- CreateEnum
CREATE TYPE "product_view_source" AS ENUM ('search', 'feed', 'shop_page', 'direct', 'recommendation');

-- CreateEnum
CREATE TYPE "feed_event_type" AS ENUM ('view', 'click', 'like', 'comment', 'share');

-- CreateEnum
CREATE TYPE "admin_log_target_type" AS ENUM ('shop', 'user', 'location', 'order', 'settings', 'system');

-- CreateEnum
CREATE TYPE "location_presence_type" AS ENUM ('physical_permitted', 'selected_marketplace', 'browsing_context');

-- CreateEnum
CREATE TYPE "location_activity_type" AS ENUM ('location_visit', 'product_view', 'shop_view', 'search', 'favorite_add', 'cart_add', 'checkout_start', 'order_completed');

-- CreateEnum
CREATE TYPE "shop_verification_action" AS ENUM ('submitted', 'verified', 'rejected', 'info_requested', 'suspended', 'reinstated');

-- CreateEnum
CREATE TYPE "location_category" AS ENUM ('University', 'Campus', 'Town', 'Shopping Area', 'Market', 'District', 'Province', 'Country', 'Area');

-- CreateEnum
CREATE TYPE "location_type" AS ENUM ('Country', 'Province', 'District', 'Town', 'Area', 'Campus');

-- CreateEnum
CREATE TYPE "location_status" AS ENUM ('Active', 'coming_soon', 'Inactive');

-- CreateEnum
CREATE TYPE "outbox_status" AS ENUM ('Pending', 'Processing', 'Completed', 'Failed');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT,
    "google_id" TEXT,
    "auth_provider" TEXT NOT NULL DEFAULT 'email',
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL DEFAULT '',
    "avatar_url" TEXT,
    "role" "user_role" NOT NULL DEFAULT 'customer',
    "admin_role" "admin_sub_role",
    "status" "user_status" NOT NULL DEFAULT 'active',
    "suspended_at" TIMESTAMP(3),
    "suspended_reason" TEXT,
    "email_verified_at" TIMESTAMP(3),
    "email_verification_sent_at" TIMESTAMP(3),
    "password_changed_at" TIMESTAMP(3),
    "location" TEXT,
    "phone" TEXT,
    "default_address" VARCHAR(500),
    "bio" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "interested_categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "last_active_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shops" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "location_id" UUID,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "shop_status" NOT NULL DEFAULT 'pending',
    "physical_address" TEXT,
    "business_registration_number" TEXT,
    "contact_phone" TEXT NOT NULL DEFAULT '',
    "contact_email" TEXT NOT NULL DEFAULT '',
    "contact_whatsapp" TEXT,
    "hours" JSONB NOT NULL DEFAULT '{}',
    "cover_image_url" TEXT,
    "profile_image_url" TEXT,
    "images_url" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rating" DECIMAL(3,2),
    "total_reviews" INTEGER NOT NULL DEFAULT 0,
    "total_views" INTEGER NOT NULL DEFAULT 0,
    "total_sales" INTEGER NOT NULL DEFAULT 0,
    "total_revenue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "searchable_categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "response_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "avg_response_time" INTEGER NOT NULL DEFAULT 0,
    "demand_score" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "verification_documents" JSONB NOT NULL DEFAULT '{}',
    "verification_notes" TEXT,
    "info_request_message" TEXT,
    "info_requested_at" TIMESTAMP(3),
    "verified_at" TIMESTAMP(3),
    "rejected_reason" TEXT,
    "suspended_at" TIMESTAMP(3),
    "suspended_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "original_price" DECIMAL(12,2),
    "discount" DECIMAL(5,2),
    "images_url" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "category" TEXT NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "views" INTEGER NOT NULL DEFAULT 0,
    "rating" DECIMAL(3,2),
    "reviews" INTEGER NOT NULL DEFAULT 0,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "brand" TEXT,
    "color" TEXT,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "demand_score" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "sold_count" INTEGER NOT NULL DEFAULT 0,
    "last_sold_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'order_placed',
    "delivery_method" "order_delivery_method" NOT NULL DEFAULT 'pickup',
    "subtotal" DECIMAL(12,2) NOT NULL,
    "delivery_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL,
    "payment_method" "order_payment_method" NOT NULL DEFAULT 'cash',
    "payment_status" "payment_status",
    "commission_amount" DECIMAL(12,2),
    "commission_rate" DECIMAL(5,4),
    "location_id" UUID,
    "location_slug" TEXT,
    "admin_notes" TEXT,
    "customer_phone" VARCHAR(40),
    "delivery_address" VARCHAR(500),
    "notes" VARCHAR(1000),
    "sale_recorded_at" TIMESTAMP(3),
    "reservation_expires_at" TIMESTAMP(3),
    "inventory_restocked_at" TIMESTAMP(3),
    "delivery_agent_name" TEXT,
    "delivery_agent_phone" TEXT,
    "delivery_agent_vehicle" TEXT,
    "delivery_agent_plate" TEXT,
    "delivery_agent_lat" DOUBLE PRECISION,
    "delivery_agent_lng" DOUBLE PRECISION,
    "delivery_agent_location_updated_at" TIMESTAMP(3),
    "delivery_agent_tracking_token" TEXT,
    "customer_location_lat" DOUBLE PRECISION,
    "customer_location_lng" DOUBLE PRECISION,
    "customer_location_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "product_name" TEXT NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_delivery" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "provider" "order_delivery_method" NOT NULL,
    "external_id" TEXT,
    "quote_id" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'quoted',
    "fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "distance_km" DECIMAL(8,2),
    "eta_minutes" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'ZMW',
    "tracking_url" TEXT,
    "pickup_lat" DECIMAL(9,6),
    "pickup_lng" DECIMAL(9,6),
    "dropoff_lat" DECIMAL(9,6),
    "dropoff_lng" DECIMAL(9,6),
    "booked_at" TIMESTAMP(3),
    "dispatched_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "last_synced_at" TIMESTAMP(3),
    "is_mock" BOOLEAN NOT NULL DEFAULT false,
    "error_message" VARCHAR(300),

    CONSTRAINT "order_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_escrow" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "status" "escrow_status" NOT NULL DEFAULT 'none',
    "amount" DECIMAL(12,2) NOT NULL,
    "goods_amount" DECIMAL(12,2) NOT NULL,
    "delivery_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "shop_payout" DECIMAL(12,2),
    "courier_payout" DECIMAL(12,2),
    "reference" TEXT,
    "held_at" TIMESTAMP(3),
    "released_at" TIMESTAMP(3),
    "refunded_at" TIMESTAMP(3),

    CONSTRAINT "order_escrow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "product_id" UUID,
    "order_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_posts" (
    "id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "related_shop_id" UUID,
    "related_product_id" UUID,
    "content" TEXT NOT NULL,
    "images_url" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "likes_count" INTEGER NOT NULL DEFAULT 0,
    "dislikes_count" INTEGER NOT NULL DEFAULT 0,
    "comments_count" INTEGER NOT NULL DEFAULT 0,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "product_snapshot" JSONB,
    "is_promotion" BOOLEAN NOT NULL DEFAULT false,
    "post_type" "post_type" NOT NULL DEFAULT 'general',
    "auto_generated" BOOLEAN NOT NULL DEFAULT false,
    "rank_score" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "location_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feed_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_comments" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "parent_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_likes" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_likes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_dislikes" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_dislikes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_post_shares" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_post_shares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_comment_likes" (
    "id" UUID NOT NULL,
    "comment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comment_likes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_comment_dislikes" (
    "id" UUID NOT NULL,
    "comment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comment_dislikes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chats" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'general',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_message_id" UUID,
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_participants" (
    "id" UUID NOT NULL,
    "chat_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_archives" (
    "id" UUID NOT NULL,
    "chat_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "archived_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_archives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "chat_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "sender_role" "sender_role" NOT NULL,
    "sender_name" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "type" "message_type" NOT NULL DEFAULT 'text',
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "reply_to_message_id" UUID,
    "reply_content" TEXT,
    "reply_sender_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_reads" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_reads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demand_records" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "query" TEXT NOT NULL,
    "parsed_intent" JSONB NOT NULL DEFAULT '{}',
    "location_id" UUID,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'active',
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL DEFAULT now() + interval '30 days',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "demand_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demand_responses" (
    "id" UUID NOT NULL,
    "demand_record_id" UUID NOT NULL,
    "shop_id" UUID,
    "response_type" "demand_response_type" NOT NULL,
    "message" TEXT,
    "product_id" UUID,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "demand_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_history" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "query" TEXT NOT NULL,
    "parsed_intent" JSONB,
    "result_count" INTEGER NOT NULL DEFAULT 0,
    "clicked_products" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "clicked_shops" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "location_id" UUID,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_views" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "user_id" UUID,
    "source" "product_view_source" NOT NULL DEFAULT 'direct',
    "viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_views" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "visitor_id" UUID NOT NULL,
    "last_viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newsletter_subscribers" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "subscribed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "newsletter_subscribers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_events" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "post_id" UUID,
    "event_type" "feed_event_type" NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "location_category" NOT NULL DEFAULT 'Market',
    "location_type" "location_type" NOT NULL DEFAULT 'Area',
    "parent_location_id" UUID,
    "hierarchy" JSONB NOT NULL DEFAULT '{}',
    "status" "location_status" NOT NULL DEFAULT 'Active',
    "launched_at" TIMESTAMP(3),
    "boundaries" JSONB NOT NULL DEFAULT '{}',
    "image" TEXT NOT NULL DEFAULT '',
    "shop_count" INTEGER NOT NULL DEFAULT 0,
    "user_count" INTEGER NOT NULL DEFAULT 0,
    "rating" DECIMAL(3,2) NOT NULL DEFAULT 0,
    "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hours" TEXT NOT NULL DEFAULT '',
    "contact" TEXT NOT NULL DEFAULT '',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "notification_type" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "action_url" TEXT,
    "related_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "auth_token_purpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "aggregate_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "outbox_status" NOT NULL DEFAULT 'Pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "available_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMP(3),
    "processed_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_logs" (
    "id" UUID NOT NULL,
    "admin_id" UUID NOT NULL,
    "admin_name" TEXT NOT NULL,
    "admin_email" TEXT NOT NULL,
    "admin_role" TEXT NOT NULL DEFAULT 'super_admin',
    "action" TEXT NOT NULL,
    "target_type" "admin_log_target_type" NOT NULL,
    "target_id" TEXT,
    "target_label" TEXT,
    "details" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_config" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL DEFAULT 'default',
    "commission_rate" DECIMAL(5,4) NOT NULL DEFAULT 0.05,
    "service_fee_flat" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "default_launch_location_slug" TEXT NOT NULL DEFAULT 'cbu',
    "updated_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_verification_history" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "action" "shop_verification_action" NOT NULL,
    "note" TEXT,
    "admin_id" UUID,
    "admin_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_verification_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location_activities" (
    "id" UUID NOT NULL,
    "location_slug" TEXT NOT NULL,
    "location_id" UUID,
    "user_id" UUID,
    "visitor_key" TEXT NOT NULL,
    "presence_type" "location_presence_type" NOT NULL DEFAULT 'browsing_context',
    "activity_type" "location_activity_type" NOT NULL,
    "target_id" TEXT,
    "category" TEXT,
    "search_query" TEXT,
    "amount" DECIMAL(12,2),
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "location_activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_google_id_key" ON "users"("google_id");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_last_active_at_idx" ON "users"("last_active_at" DESC);

-- CreateIndex
CREATE INDEX "shops_owner_id_idx" ON "shops"("owner_id");

-- CreateIndex
CREATE INDEX "shops_status_idx" ON "shops"("status");

-- CreateIndex
CREATE INDEX "shops_demand_score_idx" ON "shops"("demand_score" DESC);

-- CreateIndex
CREATE INDEX "products_shop_id_idx" ON "products"("shop_id");

-- CreateIndex
CREATE INDEX "products_category_idx" ON "products"("category");

-- CreateIndex
CREATE INDEX "products_is_available_shop_id_idx" ON "products"("is_available", "shop_id");

-- CreateIndex
CREATE INDEX "products_sold_count_idx" ON "products"("sold_count" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "orders_delivery_agent_tracking_token_key" ON "orders"("delivery_agent_tracking_token");

-- CreateIndex
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");

-- CreateIndex
CREATE INDEX "orders_shop_id_idx" ON "orders"("shop_id");

-- CreateIndex
CREATE INDEX "orders_status_idx" ON "orders"("status");

-- CreateIndex
CREATE INDEX "orders_created_at_idx" ON "orders"("created_at" DESC);

-- CreateIndex
CREATE INDEX "orders_sale_recorded_at_idx" ON "orders"("sale_recorded_at" DESC);

-- CreateIndex
CREATE INDEX "orders_location_slug_created_at_idx" ON "orders"("location_slug", "created_at" DESC);

-- CreateIndex
CREATE INDEX "orders_status_reservation_expires_at_idx" ON "orders"("status", "reservation_expires_at");

-- CreateIndex
CREATE INDEX "order_items_product_id_idx" ON "order_items"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_items_order_id_product_id_key" ON "order_items"("order_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_delivery_order_id_key" ON "order_delivery"("order_id");

-- CreateIndex
CREATE INDEX "order_delivery_provider_idx" ON "order_delivery"("provider");

-- CreateIndex
CREATE INDEX "order_delivery_stage_idx" ON "order_delivery"("stage");

-- CreateIndex
CREATE UNIQUE INDEX "order_escrow_order_id_key" ON "order_escrow"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_escrow_reference_key" ON "order_escrow"("reference");

-- CreateIndex
CREATE INDEX "order_escrow_status_idx" ON "order_escrow"("status");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_order_id_key" ON "reviews"("order_id");

-- CreateIndex
CREATE INDEX "reviews_shop_id_created_at_idx" ON "reviews"("shop_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "reviews_customer_id_created_at_idx" ON "reviews"("customer_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "feed_posts_author_id_created_at_idx" ON "feed_posts"("author_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "feed_posts_post_type_created_at_idx" ON "feed_posts"("post_type", "created_at" DESC);

-- CreateIndex
CREATE INDEX "feed_posts_is_promotion_created_at_idx" ON "feed_posts"("is_promotion", "created_at" DESC);

-- CreateIndex
CREATE INDEX "feed_posts_location_id_created_at_idx" ON "feed_posts"("location_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "feed_comments_post_id_created_at_idx" ON "feed_comments"("post_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "feed_likes_post_id_user_id_key" ON "feed_likes"("post_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_dislikes_post_id_user_id_key" ON "feed_dislikes"("post_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_post_shares_post_id_user_id_key" ON "feed_post_shares"("post_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_comment_likes_comment_id_user_id_key" ON "feed_comment_likes"("comment_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_comment_dislikes_comment_id_user_id_key" ON "feed_comment_dislikes"("comment_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "chats_last_message_id_key" ON "chats"("last_message_id");

-- CreateIndex
CREATE INDEX "chats_is_active_idx" ON "chats"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "chat_participants_chat_id_user_id_key" ON "chat_participants"("chat_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "chat_archives_chat_id_user_id_key" ON "chat_archives"("chat_id", "user_id");

-- CreateIndex
CREATE INDEX "messages_chat_id_created_at_idx" ON "messages"("chat_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "message_reads_message_id_user_id_key" ON "message_reads"("message_id", "user_id");

-- CreateIndex
CREATE INDEX "demand_records_customer_id_status_created_at_idx" ON "demand_records"("customer_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "demand_records_status_created_at_idx" ON "demand_records"("status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "demand_responses_demand_record_id_shop_id_key" ON "demand_responses"("demand_record_id", "shop_id");

-- CreateIndex
CREATE INDEX "search_history_user_id_timestamp_idx" ON "search_history"("user_id", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "product_views_product_id_viewed_at_idx" ON "product_views"("product_id", "viewed_at" DESC);

-- CreateIndex
CREATE INDEX "product_views_user_id_viewed_at_idx" ON "product_views"("user_id", "viewed_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "shop_views_shop_id_visitor_id_key" ON "shop_views"("shop_id", "visitor_id");

-- CreateIndex
CREATE UNIQUE INDEX "newsletter_subscribers_email_key" ON "newsletter_subscribers"("email");

-- CreateIndex
CREATE INDEX "feed_events_post_id_event_type_idx" ON "feed_events"("post_id", "event_type");

-- CreateIndex
CREATE INDEX "feed_events_user_id_occurred_at_idx" ON "feed_events"("user_id", "occurred_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "locations_slug_key" ON "locations"("slug");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_user_id_is_read_idx" ON "notifications"("user_id", "is_read");

-- CreateIndex
CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "auth_tokens_user_id_purpose_expires_at_idx" ON "auth_tokens"("user_id", "purpose", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_events_idempotency_key_key" ON "outbox_events"("idempotency_key");

-- CreateIndex
CREATE INDEX "outbox_events_status_available_at_idx" ON "outbox_events"("status", "available_at");

-- CreateIndex
CREATE INDEX "outbox_events_aggregate_id_created_at_idx" ON "outbox_events"("aggregate_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_logs_created_at_idx" ON "admin_logs"("created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_logs_target_type_created_at_idx" ON "admin_logs"("target_type", "created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_logs_admin_id_created_at_idx" ON "admin_logs"("admin_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "platform_config_key_key" ON "platform_config"("key");

-- CreateIndex
CREATE INDEX "shop_verification_history_shop_id_created_at_idx" ON "shop_verification_history"("shop_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "shop_verification_history_admin_id_created_at_idx" ON "shop_verification_history"("admin_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "location_activities_location_slug_timestamp_idx" ON "location_activities"("location_slug", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "location_activities_location_slug_presence_type_timestamp_idx" ON "location_activities"("location_slug", "presence_type", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "location_activities_location_slug_activity_type_timestamp_idx" ON "location_activities"("location_slug", "activity_type", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "location_activities_location_slug_visitor_key_idx" ON "location_activities"("location_slug", "visitor_key");

-- AddForeignKey
ALTER TABLE "shops" ADD CONSTRAINT "shops_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shops" ADD CONSTRAINT "shops_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_delivery" ADD CONSTRAINT "order_delivery_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_escrow" ADD CONSTRAINT "order_escrow_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_related_shop_id_fkey" FOREIGN KEY ("related_shop_id") REFERENCES "shops"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_related_product_id_fkey" FOREIGN KEY ("related_product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "feed_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_likes" ADD CONSTRAINT "feed_likes_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_likes" ADD CONSTRAINT "feed_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_dislikes" ADD CONSTRAINT "feed_dislikes_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_dislikes" ADD CONSTRAINT "feed_dislikes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_post_shares" ADD CONSTRAINT "feed_post_shares_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_post_shares" ADD CONSTRAINT "feed_post_shares_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comment_likes" ADD CONSTRAINT "feed_comment_likes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "feed_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comment_likes" ADD CONSTRAINT "feed_comment_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comment_dislikes" ADD CONSTRAINT "feed_comment_dislikes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "feed_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comment_dislikes" ADD CONSTRAINT "feed_comment_dislikes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_last_message_id_fkey" FOREIGN KEY ("last_message_id") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_participants" ADD CONSTRAINT "chat_participants_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_participants" ADD CONSTRAINT "chat_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_archives" ADD CONSTRAINT "chat_archives_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_archives" ADD CONSTRAINT "chat_archives_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_message_id_fkey" FOREIGN KEY ("reply_to_message_id") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reads" ADD CONSTRAINT "message_reads_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reads" ADD CONSTRAINT "message_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demand_records" ADD CONSTRAINT "demand_records_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demand_records" ADD CONSTRAINT "demand_records_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demand_responses" ADD CONSTRAINT "demand_responses_demand_record_id_fkey" FOREIGN KEY ("demand_record_id") REFERENCES "demand_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demand_responses" ADD CONSTRAINT "demand_responses_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demand_responses" ADD CONSTRAINT "demand_responses_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_history" ADD CONSTRAINT "search_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_history" ADD CONSTRAINT "search_history_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_views" ADD CONSTRAINT "product_views_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_views" ADD CONSTRAINT "product_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_views" ADD CONSTRAINT "shop_views_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_views" ADD CONSTRAINT "shop_views_visitor_id_fkey" FOREIGN KEY ("visitor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_events" ADD CONSTRAINT "feed_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_events" ADD CONSTRAINT "feed_events_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_parent_location_id_fkey" FOREIGN KEY ("parent_location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_logs" ADD CONSTRAINT "admin_logs_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_config" ADD CONSTRAINT "platform_config_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_verification_history" ADD CONSTRAINT "shop_verification_history_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_verification_history" ADD CONSTRAINT "shop_verification_history_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_activities" ADD CONSTRAINT "location_activities_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_activities" ADD CONSTRAINT "location_activities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
