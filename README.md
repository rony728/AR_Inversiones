# AR Inversiones PWA

Sistema de gestión para AR Inversiones, compuesto por una PWA React/Vite, una API Node.js/Express y PostgreSQL. El repositorio también contiene la integración de catálogo y pedidos de AR Accesorios.

## Estado actual

- Rama principal: `main`.
- Frontend: React 19 + Vite 6 + TypeScript + PWA.
- Backend: Node.js + Express 5 + TypeScript.
- Base de datos: PostgreSQL.
- Migraciones disponibles: `001` a `016`.
- API de producción: migrada al VPS en noviembre de 2026.
- Desarrollo/pruebas locales: se mantienen separados de producción.
- Inventario de AR Inversiones sigue siendo la fuente de productos para AR Accesorios.
- Crear un pedido web no descuenta inventario ni registra una venta automáticamente.

El documento operativo principal para continuidad, funciones, cambios y pendientes es [PROJECT_STATUS.md](./PROJECT_STATUS.md).

## Estructura

```text
apps/
  api/        API REST, reglas de negocio, seguridad y pruebas
  web/        PWA administrativa de AR Inversiones
database/
  migrations/ Migraciones PostgreSQL
  tests/      Pruebas SQL de integridad
  backups/    Respaldos locales históricos
deployment/
  termux/     Documentación heredada del despliegue anterior
```

## Módulos funcionales

La aplicación autenticada incluye:

- Dashboard.
- Productos, categorías y proveedores.
- Compras y ventas.
- Clientes.
- Préstamos, pagos, reversiones, incobrables y recuperaciones.
- Custodias y transferencias.
- Finanzas, gastos, distribuciones y ajustes.
- Auditoría de inventario.
- Valorización histórica de inventario.
- Usuarios y socios.
- Presencia de usuarios.
- Pedidos web de AR Accesorios.

La API también expone un catálogo público y un checkout de AR Accesorios controlado mediante variables de entorno.

## Seguridad y reglas importantes

- Las rutas administrativas requieren JWT.
- Los pedidos web administrativos requieren usuario activo y pueden limitarse mediante `STORE_ORDER_ADMIN_USERS`.
- El checkout público está gobernado por banderas de entorno y puede permanecer completamente deshabilitado.
- La carga de comprobantes usa token efímero, límites de tamaño y acceso administrativo autenticado.
- Los pedidos web son independientes del registro final de ventas.
- Las operaciones financieras críticas se ejecutan dentro de transacciones PostgreSQL.
- La sincronización offline utiliza UUID e idempotency keys para evitar duplicados.
- No se deben exponer `.env`, credenciales, tokens, claves privadas ni datos bancarios internos.

## Desarrollo local

### API

```bash
cd apps/api
npm ci
npm run build
npm test
```

Para desarrollo:

```bash
npm run dev
```

La configuración parte de `apps/api/.env.example`. No copiar valores de producción al repositorio.

### PWA

```bash
cd apps/web
npm ci
npm run build
npm test
```

Para desarrollo:

```bash
npm run dev
```

## Base de datos

Las migraciones están en `database/migrations/` y deben aplicarse en orden. Antes de cualquier cambio de esquema en un entorno con datos reales:

1. comprobar la base objetivo;
2. generar respaldo;
3. revisar la migración;
4. ejecutar con `ON_ERROR_STOP`;
5. verificar esquema y pruebas;
6. no aplicar cambios en producción sin autorización explícita.

En este proyecto se debe usar el rol PostgreSQL correcto mediante `DATABASE_URL` o un rol administrativo cuando corresponda; no asumir que el usuario Linux tiene un rol PostgreSQL equivalente.

## Despliegue

El frontend se publica mediante GitHub Pages usando `.github/workflows/deploy-pages.yml`.

La API y PostgreSQL de producción fueron trasladados al VPS. El Dell no debe considerarse servidor de producción para AR Inversiones.

Los puertos históricos de referencia son:

- API producción: 3002.
- API pruebas: 3004.

Antes de operar servicios, confirmar siempre el host y entorno objetivo.

## Documentación relacionada

- `PROJECT_STATUS.md`: estado maestro, arquitectura, funciones, historial y pendientes.
- `apps/api/README.md`: referencia de la API.
- `apps/web/OFFLINE.md`: comportamiento offline.
- `database/README.md`: esquema y orden de migraciones.
- `database/migration/README.md`: proceso de migración heredada.
- `database/operations/README.md`: operaciones de base de datos.
- `apps/api/src/modules/store-orders/ADMIN_README.md`: administración de pedidos.
- `apps/api/src/modules/store-orders/CHECKOUT_README.md`: checkout público.

## Regla de mantenimiento

AR Inversiones es un sistema estable en producción. Las mejoras deben ser puntuales, conservar la arquitectura actual y pasar pruebas y compilación antes de considerarse terminadas. No hacer commit, push, merge ni despliegue sin autorización explícita.


### Vista local de pruebas (noviembre de 2026)

Las mejoras MEJ-001 a MEJ-005 fueron verificadas en el Dell y autorizadas para su publicación en producción el 21 de noviembre de 2026. El Dell conserva una instancia independiente de pruebas. Abrir en el Dell: http://localhost:5173/AR_Inversiones/ . La API de pruebas es https://api-pruebas-ar-inversiones.rtdev.uk/api/v1, con base PostgreSQL ar_inversiones_pruebas y puerto 3004. Los servicios PM2 son ar-inversiones-web-pruebas y ar-inversiones-api-pruebas. Detalles en PROJECT_STATUS.md.
