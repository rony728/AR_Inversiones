# API de AR Inversiones

API REST de AR Inversiones y servicios compartidos con AR Accesorios.

## Inicio local

1. Copiar `.env.example` como `.env`.
2. Definir credenciales locales seguras.
3. Aplicar las migraciones de `database/migrations`.
4. Instalar dependencias con `npm ci`.
5. Ejecutar `npm run dev`.

La primera cuenta puede crearse una sola vez mediante `POST /api/v1/auth/bootstrap`. El inicio de sesión usa `POST /api/v1/auth/login`.

## Rutas principales

Públicas:

- `GET /api/v1/health`
- autenticación inicial/login
- `GET /api/v1/tienda/categorias`
- `GET /api/v1/tienda/productos`
- `GET /api/v1/tienda/productos/:slug`
- `GET /api/v1/tienda/imagenes/:id`
- `GET /api/v1/tienda/checkout-config`
- `POST /api/v1/tienda/pedidos` cuando el checkout está habilitado
- `POST /api/v1/tienda/pedidos/:id/comprobante` cuando la carga está habilitada

Autenticadas:

- catálogo administrativo de clientes, categorías, proveedores, productos, usuarios y socios;
- imágenes de producto;
- compras y ventas;
- inventario;
- préstamos, pagos, reversiones, incobrables y recuperaciones;
- custodias, transferencias y ajustes;
- gastos y distribuciones;
- auditorías de inventario;
- valorización histórica;
- dashboard y resumen financiero;
- presencia;
- sincronización offline;
- administración de pedidos web y descarga privada de comprobantes.

## Sincronización offline

`POST /api/v1/sincronizacion` recibe lotes de hasta 50 operaciones con UUID de dispositivo e idempotency key. Compras, ventas, préstamos, pagos, transferencias, gastos, distribuciones y auditorías soportadas pueden aplicarse server-side dentro de transacciones.

Los reintentos con la misma clave de idempotencia no deben crear duplicados.

## AR Accesorios

La tienda pública comparte datos de productos con AR Inversiones, pero mantiene separación de negocio:

- crear un pedido no crea una venta;
- no reserva ni descuenta inventario;
- la confirmación es manual;
- los métodos de pago dependen de variables de entorno;
- comprobantes e instrucciones bancarias tienen controles específicos;
- el panel administrativo está protegido por JWT, cuenta activa y allowlist configurable.

Revisar `src/modules/store-orders/CHECKOUT_README.md`, `ADMIN_README.md` y el `PROJECT_STATUS.md` de la raíz.

## Verificación

```bash
npm run build
npm test
```

Las pruebas PostgreSQL de integración requieren una base de pruebas explícita. No apuntar pruebas a producción.

## Seguridad

No versionar `.env`, secretos JWT, credenciales, claves privadas ni archivos bancarios privados. Confirmar el entorno antes de ejecutar migraciones o pruebas con escritura.
