# Base de datos de AR Inversiones

Las migraciones están diseñadas para PostgreSQL y deben ejecutarse en orden. La extensión `pgcrypto` proporciona UUID generados por el servidor; los UUID creados offline también pueden insertarse directamente.

## Orden de ejecución

```bash
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/001_initial_schema.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/002_seed_socios_y_custodias.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/003_legacy_migration_support.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/004_inventario_general_del_negocio.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/005_complete_loan_management.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/006_soft_delete_legacy_loans.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/007_flexible_loan_adjustments.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/008_cross_partner_transfers_and_fund_adjustments.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/009_product_images.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/010_user_presence.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/011_financial_categories_and_negative_funds.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/012_allow_negative_fund_adjustments.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/013_historical_inventory_valuations.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/014_storefront_product_fields.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/015_storefront_orders.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/migrations/016_storefront_payment_proofs.sql
psql -v ON_ERROR_STOP=1 -d ar_inversiones -f database/tests/001_integrity_smoke_test.sql
```

Antes de aplicar migraciones en un entorno con datos reales, confirmar la base objetivo y generar un respaldo verificable.

## Reglas estructurales importantes

- No hay tablas genéricas de aportes o retiros: las variaciones de custodia deben quedar asociadas a operaciones autorizadas.
- `inventario` representa el stock general del negocio y mantiene costo promedio por producto.
- Compras y ventas usan al socio para identificar la custodia PRODUCTOS que paga o recibe dinero.
- La eliminación lógica de préstamos parte de la migración 006.
- La migración 007 conserva trazabilidad al modificar capital, socio o retirar préstamos.
- La migración 008 agrega transferencias entre fondos y `ajustes_fondo`; estos ajustes no se contabilizan como ingresos, gastos, ventas ni distribuciones.
- La migración 009 agrega imágenes opcionales de producto.
- La migración 010 agrega presencia temporal de usuarios.
- Las migraciones 011 y 012 amplían categorías financieras y permiten los ajustes negativos definidos por las reglas de negocio.
- La migración 013 agrega valorizaciones históricas de inventario.
- La migración 014 agrega campos comerciales para AR Accesorios.
- La migración 015 agrega pedidos de tienda sin reservar ni descontar inventario.
- La migración 016 agrega comprobantes de pago privados asociados a pedidos.

## Documentación relacionada

- `migration/README.md`: migración inicial y reglas de importación.
- `operations/README.md`: operaciones y mantenimiento.
- `tests/`: comprobaciones SQL.
- `../PROJECT_STATUS.md`: estado maestro del proyecto.
