-- Deterministic seed: realistic variation, 100% reproducible across rebuilds
SELECT setseed(0.42);

-- 1. Seed 50 Customers (skewed toward major metro hubs)
INSERT INTO ecommerce.customers (full_name, email, city, country, created_at)
SELECT
    'Customer ' || i,
    'customer' || i || '@example.com',
    CASE
        WHEN r < 0.28 THEN 'Bengaluru'
        WHEN r < 0.50 THEN 'Mumbai'
        WHEN r < 0.68 THEN 'Delhi'
        WHEN r < 0.80 THEN 'Hyderabad'
        WHEN r < 0.90 THEN 'Pune'
        ELSE 'Chennai'
    END,
    'India',
    CURRENT_TIMESTAMP - ((180 + floor(random() * 180)::int) || ' days')::INTERVAL
FROM (
    SELECT i, random() AS r
    FROM generate_series(1, 50) AS i
) t;

-- 2. Seed 30 Products (category-realistic pricing)
INSERT INTO ecommerce.products (name, category, unit_price, stock_qty, created_at)
SELECT
    cat || ' Item ' || i,
    cat,
    CASE cat
        WHEN 'Electronics' THEN ROUND((60  + random() * 240)::NUMERIC, 2)
        WHEN 'Furniture'   THEN ROUND((120 + random() * 300)::NUMERIC, 2)
        WHEN 'Audio'       THEN ROUND((40  + random() * 180)::NUMERIC, 2)
        WHEN 'Wearables'   THEN ROUND((50  + random() * 150)::NUMERIC, 2)
        ELSE                    ROUND((10  + random() * 45)::NUMERIC, 2)
    END,
    10 + floor(random() * 140)::int,
    CURRENT_TIMESTAMP - ((200 + floor(random() * 100)::int) || ' days')::INTERVAL
FROM (
    SELECT
        i,
        CASE
            WHEN r < 0.30 THEN 'Electronics'
            WHEN r < 0.50 THEN 'Audio'
            WHEN r < 0.70 THEN 'Accessories'
            WHEN r < 0.85 THEN 'Wearables'
            ELSE 'Furniture'
        END AS cat
    FROM (SELECT i, random() AS r FROM generate_series(1, 30) AS i) s
) t;

-- 3. Seed 200 Orders (power-user skew via power(random(), 1.6), realistic statuses)
INSERT INTO ecommerce.orders (customer_id, status, total_amount, order_date)
SELECT
    1 + floor(power(random(), 1.6) * 50)::int,
    CASE
        WHEN r < 0.75 THEN 'completed'
        WHEN r < 0.85 THEN 'pending'
        WHEN r < 0.94 THEN 'cancelled'
        ELSE 'refunded'
    END,
    0.00,
    CURRENT_TIMESTAMP - (floor(random() * 180)::int || ' days')::INTERVAL
FROM (
    SELECT i, random() AS r
    FROM generate_series(1, 200) AS i
) t;

-- 4. Seed ~400 Order Items (1–3 items per order, skewed toward popular products)
WITH raw_items AS (
    SELECT
        o.order_id,
        1 + floor(power(random(), 1.4) * 30)::int AS product_id,
        1 + floor(random() * 4)::int AS quantity
    FROM ecommerce.orders o
    CROSS JOIN LATERAL generate_series(1, 1 + floor(random() * 3)::int) AS item_num
)
INSERT INTO ecommerce.order_items (order_id, product_id, quantity, unit_price)
SELECT
    ri.order_id,
    ri.product_id,
    ri.quantity,
    p.unit_price
FROM raw_items ri
JOIN ecommerce.products p ON p.product_id = ri.product_id;

-- 5. Sync orders.total_amount with exact sum of order_items
UPDATE ecommerce.orders o
SET total_amount = sub.order_total
FROM (
    SELECT order_id, SUM(quantity * unit_price) AS order_total
    FROM ecommerce.order_items
    GROUP BY order_id
) sub
WHERE o.order_id = sub.order_id;

-- 6. Seed 200 Payments (realistic UPI/Card dominance)
INSERT INTO ecommerce.payments (order_id, payment_method, amount, status, paid_at)
SELECT
    o.order_id,
    CASE
        WHEN r < 0.45 THEN 'upi'
        WHEN r < 0.80 THEN 'card'
        WHEN r < 0.92 THEN 'wallet'
        ELSE 'bank_transfer'
    END,
    o.total_amount,
    CASE
        WHEN o.status = 'cancelled' THEN 'failed'
        WHEN o.status = 'refunded'  THEN 'refunded'
        ELSE 'paid'
    END,
    o.order_date + INTERVAL '5 minutes'
FROM (
    SELECT o.*, random() AS r
    FROM ecommerce.orders o
) o;