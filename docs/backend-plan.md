# Pakalale Marketplace — Backend Redesign Plan

**Goal:** a reliable, ACID-safe backend for the MVP: PostgreSQL via Prisma, Cloudinary for media, Socket.IO for realtime, Next.js 16 App Router.

## 1. Architecture

- **Runtime:** Next.js 16 App Router (Route Handlers) on Node, custom `server.ts` hosts Socket.IO on the same port.
- **Database:** PostgreSQL with stable Prisma 7, `@prisma/adapter-pg`, and `pg`. Prisma gives typed queries, migrations, and interactive transactions.
- **Media:** Cloudinary (unchanged). Upload route returns `{ url, publicId }`; DB stores URLs only.
- **Realtime:** Socket.IO rooms (`user:<id>`, chat rooms) for messages, typing, presence, notification badges.
- **Auth:** JWT in httpOnly cookie (`pakalale-session`), role loaded from DB on every request (so role changes take effect immediately). Google OAuth + email/password with hashed verification tokens.
- **Administration:** sub-roles and permission checks, auditable admin actions, platform commission settings, shop verification history, and location launch/activity reporting.
- **Validation:** Zod on every route handler input. Never trust client prices/stock.
- **External side effects:** transactional outbox for courier/payment requests and retries; never rely on an in-memory callback after commit.
- **Caching:** in-memory LRU for hot reads (shops/products); invalidate on writes. Optional Redis later.
- **Search:** PostgreSQL full-text (`tsvector` + GIN) for products/shops; optional Meilisearch/Typesense for typo tolerance.
- **Observability:** structured logging, request IDs, error tracking (Sentry) recommended.

## 2. Database (Prisma / PostgreSQL)

Schema lives in `prisma/schema.prisma` (35 models, 25 enums). Key design choices:

| Concern | Approach |
|---|---|
| IDs | UUID (`gen_random_uuid()`) — no ObjectId leakage, safe for public URLs |
| Money | `Decimal` (NUMERIC 12,2) — exact arithmetic, no float drift |
| Statuses | Native Postgres enums prevent status-value drift |
| Relationships | Foreign keys with explicit `onDelete` (Cascade/Restrict/SetNull) |
| Many-to-many | Explicit join tables (post/comment reactions, post shares, chat participants/archives, message reads) |
| Flexible fields | `Json` (shop hours, product attributes, parsed intent, metadata) |
| Auth tokens | Hashed, single-use email-verification and password-reset tokens with expiry |
| External work | Durable outbox events with idempotency keys, retry state, and backoff timestamps |
| Coordinates | `Float` lat/lng (PostGIS upgrade path documented) |
| Concurrency | Conditional updates + unique guards instead of read-modify-write |

### Core relationships

```
User 1─* Shop (owner)
Shop 1─* Product
User 1─* Order (customer)
Shop 1─* Order
Order 1─* OrderItem *─1 Product (Restrict delete)
Order 1─1 OrderDelivery
Order 1─1 OrderEscrow
Order 1─* Review (unique per order)
User 1─* Review
Product 1─* Review (optional)
FeedPost *─1 User (author), *─1 Shop, *─1 Product
FeedComment self-ref (parent) + *─1 FeedPost, *─1 User
FeedLike/FeedDislike/FeedPostShare: unique(post,user)
FeedCommentLike/FeedCommentDislike: unique(comment,user)
Chat *─* User (via ChatParticipant/ChatArchive), 1─* Message
Message 1─* MessageRead
DemandRecord *─1 User, 1─* DemandResponse *─1 Shop/Product
SearchHistory *─1 User
ProductView *─1 Product, *─1 User(optional)
ShopView *─1 Shop, *─1 User (unique per visitor)
Notification *─1 User
FeedEvent *─1 User(optional), *─1 FeedPost(optional)
Location 1─* shops/posts/demand/search/activity; parent-child hierarchy
AdminLog *─1 User; PlatformConfig optionally *─1 User (updatedBy)
ShopVerificationHistory *─1 Shop, optionally *─1 User (admin)
AuthToken *─1 User (email verification/password reset)
```

## 3. Transactional guarantees (ACID)

All money/inventory writes run inside `prisma.$transaction(async (tx) => { ... })` with the following rules:

1. **Checkout (`POST /api/orders`)** — single interactive transaction:
   - Load shop + products inside tx (consistent snapshot).
   - Recompute prices server-side; reject on mismatch.
   - Atomically reserve inventory by conditionally decrementing stock; fail if any item lacks stock.
   - Insert `Order` + `OrderItem[]` + `OrderDelivery` (if delivery) + `OrderEscrow`.
   - Record the reservation and its approval deadline on the order; retries must be idempotent.
   - Commit, then fire notifications (best-effort, outside tx).

2. **Status transition (`PUT /api/orders`)** — transactional where side effects touch money:
   - `completed`: `settleOrderPayment` + `recordSale` in one tx. Both guarded by conditional updates (`escrow.status = held` and `saleRecordedAt IS NULL`), so a double confirm is a no-op.
   - `cancelled`: refund escrow (`status held → refunded`) + restore reserved stock once.
   - Expire unapproved orders at the reservation deadline and restore stock once.
   - Courier/payment work is enqueued in the outbox in the same transaction; workers retry with the event idempotency key.

3. **Sale recording guard** — `Order.saleRecordedAt` guard: update only where `saleRecordedAt IS NULL`; if 0 rows affected, sale already recorded. On first completion, update sold counts and shop revenue only; inventory was reserved at checkout. All in one tx.

4. **Review submission** — tx: verify order completed + ownership, insert review (unique on `orderId`), recompute shop/product rating aggregates.

5. **Stock safety** — `CHECK (stock >= 0)` plus conditional decrement at checkout prevents overselling. Cancellation before fulfillment restores reserved quantities exactly once; completion does not decrement again.

6. **Isolation** — use `Serializable` for checkout/completion; default `ReadCommitted` elsewhere. Prisma interactive transactions support `isolationLevel`.

## 4. API catalog (REST, JSON)

Base: `/api`. Auth via httpOnly cookie; role enforced server-side.

### Auth
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | public | Create user (customer/shop_owner), hash password, send verification email |
| POST | `/auth/login` | public | Verify credentials, set session cookie |
| POST | `/auth/logout` | any | Clear cookie |
| GET | `/auth/me` | any | Current user profile |
| POST | `/auth/forgot-password` | public | Issue a hashed, expiring password-reset token |
| POST | `/auth/reset-password` | public | Consume a reset token and change the password |
| GET | `/auth/verify-email` | public | Consume token, mark verified |
| POST | `/auth/resend-verification` | any | Resend verification email |
| GET/POST | `/auth/google` | public | OAuth redirect/callback |

### Users
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET/PUT | `/user/profile` | self/admin | Read/update profile |
| POST | `/user/heartbeat` | self | Update lastActiveAt |

### Shops
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/shops` | public | List/search shops (filter location, status, search) |
| GET | `/shops?id=` | public | Single shop (cached for anon) |
| POST | `/shops` | shop_owner | Create shop |
| PUT | `/shops` | owner/admin | Update shop, verification docs |
| POST | `/shops/views` | any | Record shop view (upsert per visitor) |

### Products
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/products` | public | List/search products (shop, category, price, text) |
| POST | `/products` | shop_owner | Create product |
| PUT/DELETE | `/products` | owner/admin | Update/delete product, stock |

### Orders (transactional core)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/orders` | customer/shop/admin | List/filter orders (access-scoped) |
| GET | `/orders?id=` | party/admin | Single order with populated relations |
| POST | `/orders` | customer | Checkout (ACID tx) |
| PUT | `/orders` | party/admin | Status transition / location / agent details |
| GET | `/orders/track` | token | Public tracking by tracking token |

### Reviews
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/reviews` | public | List by shop/product (paginated, avg rating) |
| POST | `/reviews` | customer | Submit review (order must be completed) |

### Feed
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET/POST | `/feed` | any/auth | List/create posts |
| GET/PUT/DELETE | `/feed/[postId]` | author/admin | Read/update/delete post |
| GET | `/feed/v2` | any | Ranked feed |

### Chat
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET/POST | `/chat` | auth | List chats / create chat |
| Socket | `send_message`, `typing` | auth | Realtime messaging |

### Demand
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET/POST | `/demand` | auth | List/create demand requests, shop responses |

### Search
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/search` | any | Unified search (products, shops, locations) |
| GET | `/search/v2` | any | Enhanced search |
| GET | `/search/trending` | any | Trending queries |
| GET/POST | `/search/history` | auth | User search history |

### Locations
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/locations` | public | List/search hierarchical locations by public slug |
| POST | `/locations/activity` | public/auth | Record consent-aware location activity |

### Analytics
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/analytics` | shop_owner/admin | Shop analytics (SQL aggregations) |
| POST | `/analytics/view` | any | Record product view |

### Notifications
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET/PUT | `/notifications` | auth | List/mark read |

### Delivery
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/delivery/quote` | customer | Get courier quote |
| POST | `/delivery/book` | shop_owner | Book courier on approval |
| GET | `/delivery/track` | party | Track delivery |

### Upload
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/upload` | auth | Upload to Cloudinary |

### Admin
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET/PUT | `/admin/users` | permission-scoped admin | Manage, suspend, and reactivate users; assign admin sub-roles |
| GET/PUT | `/admin/shops` | permission-scoped admin | Verify, request information, suspend, and reinstate shops |
| GET | `/admin/locations` | permission-scoped admin | Location performance and launch management |
| GET/PUT | `/admin/transactions` | finance admin | Review transactions; authorized refunds and escrow release |
| GET/PUT | `/admin/revenue` | finance admin | Revenue analytics and platform commission settings |
| GET | `/admin/logs` | permission-scoped admin | Audit log |
| GET | `/admin/stats` | permission-scoped admin | Platform stats |

### Newsletter
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/newsletter` | public | Subscribe |

## 5. Operation flows (how things are carried out)

### 5.1 Checkout
1. Client sends cart (productIds + quantities) + delivery method + quote id.
2. Server validates session (customer), Zod validates body.
3. Open `prisma.$transaction` (Serializable):
   - Resolve the location slug and find shop/products inside the transaction.
   - Recompute each line price (apply active promotion if cheaper).
   - Conditionally decrement each product's stock (`stock >= requested quantity`) and abort the whole transaction if any update affects zero rows.
   - Create `Order` + `OrderItem[]`.
   - If delivery: create `OrderDelivery` with quote fields.
   - Create `OrderEscrow`, persist the commission rate/amount snapshot, and set a short approval deadline (held for airtel_money, cash for pickup).
4. Commit.
5. Fire notifications to shop + customer (best-effort, outside tx).
6. Return order.

### 5.2 Order lifecycle
```
order_placed → approved → agent_assigned → delivery_in_progress → delivered → completed
                                                                  ↘ cancelled (any pre-delivery)
```
- `approved` (delivery): book Yango; on failure keep `approved` with `delivery.error`.
- `delivered` (pickup): shop marks handed over.
- `completed`: customer confirms → settle escrow + record sale (tx).
- `cancelled`: refund escrow (if held) + cancel courier booking.
- Cancellation or approval timeout restores reserved inventory once; external courier/payment calls use an outbox/retry strategy rather than running inside a database transaction.

### 5.3 Escrow settlement
- Held → Released: `goodsAmount → shop`, `deliveryFee → courier`. Guarded by `WHERE escrow.status = 'held'`.
- Cash pickup: mark `releasedAt` once. Guarded by `releasedAt IS NULL`.
- Refund: `held → refunded` on cancellation.

### 5.4 Sale recording (idempotent)
- `UPDATE orders SET sale_recorded_at = now() WHERE id = $1 AND sale_recorded_at IS NULL`.
- If 1 row: decrement product stock (clamped ≥0), bump `soldCount`, update shop `totalSales`/`totalRevenue`.
- If 0 rows: already recorded, skip.

### 5.5 Ratings
- On review insert (tx): recompute shop avg rating + totalReviews; if productId, recompute product rating + reviews count.

### 5.6 Analytics
- Analytics use SQL `JOIN … GROUP BY` over orders/items/products.
- Cache 60s per shop.

## 6. Security & reliability

- **Auth:** httpOnly, SameSite=Lax, Secure in prod; JWT signed HS256; role from DB.
- **Authorization:** every route checks ownership (customer owns order, shop owner owns shop) or admin.
- **RLS (optional):** enable Postgres RLS on `orders`, `products`, `shops` for defense-in-depth using `current_setting('app.user_id')`.
- **Validation:** Zod schemas for all inputs; reject unknown fields.
- **Rate limiting:** per-IP/per-user on auth, search, upload.
- **Idempotency:** conditional updates guard double-processing.
- **Constraints:** CHECK constraints on stock, prices, ratings, enums.
- **Backups:** managed Postgres (Prisma Postgres / Neon / Supabase) with PITR.
- **Migrations:** Prisma Migrate; never edit prod schema by hand.

## 7. Fresh PostgreSQL rollout

Start with the empty relational database and seed only baseline reference data. Do not copy the disposable legacy dataset or create a dual-write path.

1. Provision a dedicated PostgreSQL database and set `DATABASE_URL`.
2. Review and validate the Prisma schema, then create the initial migration against a disposable local/dev PostgreSQL database.
3. Add a deterministic development-only seed for locations, platform defaults, and test accounts. Keep production credentials and user data out of seed files.
4. Implement one vertical slice at a time (auth, catalog, checkout, admin) with its route authorization and API response shape.
5. Verify the empty-Postgres app end to end, including checkout races, cancellation inventory restoration, refunds, and audit records.
6. Deploy with backups and a rollback path before switching application traffic to the new backend.
7. Keep Cloudinary assets as-is where they are intentionally reused; otherwise use new test uploads.

## 8. Local setup

```bash
npm install
npm run db:validate
npm run db:generate
# Only after DATABASE_URL points to a disposable development database:
npm run db:migrate -- --name init
```

Set `DATABASE_URL` in `.env`. The Prisma 7 CLI reads it through `prisma.config.ts`; client generation and schema validation do not apply migrations.

## 9. What stays unchanged

- Cloudinary storage & upload route.
- Socket.IO server (`server.ts`) and realtime events.
- Next.js routing/UI.
- JWT session mechanism.
- Order status state machine (`src/lib/orderStatus.ts`).

## 10. Open decisions

- PostGIS vs lat/lng floats (recommend floats for Prisma ergonomics; add PostGIS via raw migration if geo queries needed).
- Search engine: Postgres FTS vs Meilisearch (start with FTS).
- Caching: in-memory vs Redis (start in-memory).
- RLS: enable after core flows work.