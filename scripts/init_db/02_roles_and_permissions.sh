#!/bin/bash
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    CREATE ROLE ${READONLY_DB_USER} WITH LOGIN PASSWORD '${READONLY_DB_PASSWORD}';

    -- Lock down default and metadata access
    REVOKE ALL ON SCHEMA public FROM ${READONLY_DB_USER};
    REVOKE ALL ON SCHEMA app_meta FROM ${READONLY_DB_USER};
    REVOKE ALL ON ALL TABLES IN SCHEMA app_meta FROM ${READONLY_DB_USER};

    -- Grant strictly SELECT-only access on ecommerce
    GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO ${READONLY_DB_USER};
    GRANT USAGE ON SCHEMA ecommerce TO ${READONLY_DB_USER};
    GRANT SELECT ON ALL TABLES IN SCHEMA ecommerce TO ${READONLY_DB_USER};

    ALTER DEFAULT PRIVILEGES IN SCHEMA ecommerce
        GRANT SELECT ON TABLES TO ${READONLY_DB_USER};

    -- Enforce search_path and execution timeout at the DB role level
    ALTER ROLE ${READONLY_DB_USER} SET search_path = ecommerce;
    ALTER ROLE ${READONLY_DB_USER} SET statement_timeout = '5s';
EOSQL