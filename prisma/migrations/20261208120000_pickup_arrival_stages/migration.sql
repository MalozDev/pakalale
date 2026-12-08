-- Pickup orders now track the customer's side of the trip: once the shop
-- confirms stock, the customer can start off and then arrive at the shop.
ALTER TYPE "order_status" ADD VALUE IF NOT EXISTS 'en_route' BEFORE 'agent_assigned';
ALTER TYPE "order_status" ADD VALUE IF NOT EXISTS 'arrived' BEFORE 'agent_assigned';
