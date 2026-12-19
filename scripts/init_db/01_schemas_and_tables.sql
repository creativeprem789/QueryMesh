CREATE SCHEMA IF NOT EXISTS ecommerce;
CREATE SCHEMA IF NOT EXISTS app_meta;

CREATE TABLE ecommerce.customers(
    customer_id SERIAL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    city VARCHAR(80) NOT NULL,
    country VARCHAR(80) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE ecommerce.products (
    product_id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    category VARCHAR(80) NOT NULL,
    unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
    stock_qty INT NOT NULL CHECK (stock_qty >= 0),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE ecommerce.orders (
    order_id SERIAL PRIMARY KEY,
    customer_id INT NOT NULL REFERENCES ecommerce.customers(customer_id),
    status VARCHAR(30) NOT NULL CHECK (status IN ('completed', 'pending', 'cancelled', 'refunded')),
    total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
    order_date TIMESTAMP NOT NULL
);
CREATE TABLE ecommerce.order_items (
    order_item_id SERIAL PRIMARY KEY,
    order_id INT NOT NULL REFERENCES ecommerce.orders(order_id),
    product_id INT NOT NULL REFERENCES ecommerce.products(product_id),
    quantity INT NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0)
);
CREATE TABLE ecommerce.payments(
    payment_id SERIAL PRIMARY KEY,
    order_id INT NOT NULL REFERENCES ecommerce.orders(order_id),
    payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('card','upi','bank_transfer','wallet')),
    amount NUMERIC(10,2) NOT NULL CHECK(amount >=0),
    status VARCHAR(30) NOT NULL CHECK (status IN ('paid','failed','refunded')),
    paid_at TIMESTAMP NOT NULL
);


CREATE TABLE app_meta.conversations(
    conversation_id TEXT PRIMARY KEY,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE app_meta.audit_events(
    event_id SERIAL PRIMARY KEY,
    request_id TEXT NOT NULL,
    conversation_id TEXT REFERENCES app_meta.conversations(conversation_id),
    user_question TEXT NOT NULL,
    selected_tables TEXT[],
    normalized_sql TEXT,
    policy_decision VARCHAR(20) NOT NULL CHECK (policy_decision IN ('allowed','rejected')),
    rejection_reason TEXT,
    execution_status VARCHAR(30) NOT NULL,
    latency_ms INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
