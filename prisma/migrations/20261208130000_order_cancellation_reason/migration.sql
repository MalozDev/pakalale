-- Keep the reason entered when an order is cancelled with the order itself,
-- so both the shop and the customer can still read it after the notification.
ALTER TABLE "orders" ADD COLUMN "cancellation_reason" VARCHAR(500);
