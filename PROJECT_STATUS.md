# Estado maestro del proyecto — AR Inversiones PWA

Última actualización documental: 2026-11-21.

Este archivo es la referencia de continuidad del proyecto. Debe actualizarse cuando se agreguen funciones, se cambie arquitectura, se modifique producción o aparezcan nuevos pendientes.

## 1. Resumen ejecutivo

AR Inversiones es una PWA administrativa con backend Node/Express y PostgreSQL. El sistema cubre inventario, compras, ventas, clientes, préstamos, custodias, finanzas, auditoría y administración. El mismo backend también sirve datos comerciales a AR Accesorios mediante rutas públicas controladas.

Estado general:

- Aplicación administrativa funcional y estable.
- API y base de datos de producción migradas al VPS en noviembre de 2026.
- PWA mantenida en React/Vite con soporte offline mediante IndexedDB.
- Esquema PostgreSQL versionado por migraciones 001–016.
- Integración de AR Accesorios incorporada en el backend.
- Pedidos web modelados sin reservar ni descontar inventario.
- Panel autenticado para administrar pedidos web.
- Comprobantes de pago privados implementados con controles de acceso.
- Git en `main`, limpio y sincronizado al momento de esta revisión documental.
- No se realizaron commit, push, merge ni despliegue durante esta actualización.

## 2. Arquitectura actual

### Frontend administrativo

Ruta: `apps/web`

Tecnologías:

- React 19.
- TypeScript.
- Vite 6.
- React Router.
- IndexedDB mediante `idb`.
- PWA mediante `vite-plugin-pwa`.
- Vitest para pruebas.

Rutas principales:

- `/` — dashboard.
- `/productos`.
- `/compras`.
- `/ventas`.
- `/pedidos-web`.
- `/clientes`.
- `/prestamos`.
- `/custodias`.
- `/finanzas`.
- `/auditoria`.
- `/configuracion`.
- `/configuracion/usuarios`.
- `/configuracion/socios`.
- `/configuracion/categorias`.
- `/configuracion/proveedores`.

### Backend

Ruta: `apps/api`

Tecnologías principales:

- Node.js.
- Express 5.
- TypeScript.
- PostgreSQL mediante `pg`.
- Zod.
- JWT.
- bcrypt.
- Pino HTTP.
- Supertest y `node:test`.

Estructura funcional:

- `auth`: autenticación.
- `catalog`: productos, clientes, categorías, proveedores, usuarios y socios.
- `operations`: inventario, compras, ventas, préstamos, custodias, finanzas y auditoría.
- `presence`: presencia temporal de usuarios.
- `store-orders`: catálogo público, checkout, pedidos, pagos y comprobantes de AR Accesorios.

### Base de datos

Ruta: `database`

Migraciones:

1. `001_initial_schema.sql`
2. `002_seed_socios_y_custodias.sql`
3. `003_legacy_migration_support.sql`
4. `004_inventario_general_del_negocio.sql`
5. `005_complete_loan_management.sql`
6. `006_soft_delete_legacy_loans.sql`
7. `007_flexible_loan_adjustments.sql`
8. `008_cross_partner_transfers_and_fund_adjustments.sql`
9. `009_product_images.sql`
10. `010_user_presence.sql`
11. `011_financial_categories_and_negative_funds.sql`
12. `012_allow_negative_fund_adjustments.sql`
13. `013_historical_inventory_valuations.sql`
14. `014_storefront_product_fields.sql`
15. `015_storefront_orders.sql`
16. `016_storefront_payment_proofs.sql`

## 3. Funciones implementadas

### Autenticación y usuarios

- Bootstrap inicial de cuenta.
- Inicio de sesión con JWT.
- Consulta del usuario autenticado.
- Administración de usuarios.
- Contraseñas con hash bcrypt.
- Validación de cuenta activa en funciones administrativas críticas.
- Presencia de usuarios mediante heartbeat.

### Productos e inventario

- Catálogo de productos.
- Categorías.
- Proveedores.
- Código, descripción, marca, modelo y datos comerciales.
- Inventario general.
- Costo promedio.
- Imagen opcional por producto en PostgreSQL.
- JPEG/WebP controlado por tamaño.
- Auditoría física de inventario.
- Aprobación de auditorías.
- Valorización histórica del inventario.
- Campos comerciales de tienda: slug, precio normal, oferta, destacado y descripción pública.

### Compras y ventas

- Registro transaccional de compras.
- Registro transaccional de ventas.
- Actualización de inventario.
- Historial de ventas.
- Relación con custodias de socios.
- Integración con sincronización offline.
- Las ventas se mantienen independientes de los pedidos de la tienda.

### Clientes

- Crear y editar clientes.
- Consulta y búsqueda.
- Relación con préstamos.
- Resumen de préstamos por cliente.

### Préstamos

- Creación.
- Edición controlada.
- Pagos.
- Vista previa de liquidación.
- Reprogramación de próximo pago.
- Detección/actualización de vencidos.
- Eliminación lógica.
- Anulación.
- Declaración de incobrable.
- Recuperación de deuda incobrable.
- Reversión de pagos.
- Reversión de recuperaciones.
- Historial de pagos de intereses heredados.
- Auditoría de cambios y movimientos asociados.

### Custodias y finanzas

- Custodias por socio y actividad.
- Transferencias entre custodias, incluso entre socios.
- Ajustes manuales justificados.
- Gastos.
- Distribución de utilidades.
- Resumen financiero.
- Movimientos financieros.
- Dashboard por período.
- Ajustes de fondo separados de ingresos/gastos para no alterar KPIs de forma incorrecta.

### Offline y sincronización

- Copia local en IndexedDB.
- Lectura desde cache local cuando la API no está disponible.
- Cola de mutaciones.
- UUID por operación.
- Idempotency key.
- Sincronización por lotes de hasta 50 operaciones.
- Protección contra duplicados.
- Aplicación server-side de compras, ventas, préstamos, pagos, transferencias, gastos, distribuciones y auditorías cuando corresponda.

### AR Accesorios / tienda pública

Catálogo público:

- Categorías públicas.
- Listado de productos con búsqueda, categoría, orden y destacados.
- Detalle por slug.
- Precio normal y precio de oferta vigente.
- Disponibilidad basada en existencia y precio.
- Imágenes públicas con ETag y cache controlado.

Checkout/pedidos:

- Configuración pública de checkout.
- Retiro y envío controlados por configuración.
- Tarifa de envío configurable.
- Cobertura y tiempo estimado configurables.
- Métodos de pago habilitables individualmente.
- Confirmación manual.
- Rate limiting para creación de pedidos.
- Honeypot contra bots.
- Idempotencia para evitar pedidos duplicados concurrentes.
- El pedido no descuenta inventario ni crea venta.
- Instrucciones bancarias condicionadas a configuración autorizada.
- Token efímero para carga de comprobante.
- Comprobantes JPG/PNG privados y limitados por tamaño.
- Un comprobante por pedido; reemplazo no público.

Administración de pedidos:

- Listado paginado.
- Filtro por estado.
- Detalle con productos y eventos.
- Estados: `PENDIENTE`, `CONFIRMADO`, `COMPLETADO`, `CANCELADO`.
- Control de concurrencia por versión.
- Cambio de estado con motivo.
- Notas internas.
- Auditoría.
- Descarga privada de comprobante.
- Allowlist opcional/obligatoria de operadores mediante `STORE_ORDER_ADMIN_USERS` cuando el checkout o comprobantes están activos.

## 4. Reglas de negocio que no deben romperse

1. Un pedido de AR Accesorios no equivale a una venta de AR Inversiones.
2. Crear o confirmar un pedido no debe descontar inventario automáticamente.
3. El inventario se descuenta cuando se registra la venta real por el flujo administrativo correspondiente.
4. No reservar inventario por pedido salvo que una futura decisión de negocio lo cambie explícitamente.
5. Las correcciones de fondos no deben contaminar ingresos, gastos ni utilidad.
6. Las operaciones financieras deben conservar trazabilidad y ejecutarse transaccionalmente.
7. La sincronización debe seguir siendo idempotente.
8. No exponer blobs privados, comprobantes, credenciales ni información bancaria interna mediante rutas públicas.
9. No activar checkout, métodos de pago o carga de comprobantes sin revisar la configuración del entorno objetivo.
10. Producción no debe modificarse para probar una función nueva; usar entorno de pruebas cuando la mejora lo requiera.

## 5. Configuración relevante

Variables base de API:

- `DATABASE_URL`.
- `JWT_SECRET`.
- `JWT_EXPIRES_IN`.
- `BCRYPT_ROUNDS`.
- `CORS_ORIGIN`.
- `HOST`.
- `PORT`.
- `TRUST_PROXY`.
- `DATABASE_SSL`.
- límites de body y rate limiting.

Variables de tienda:

- `STORE_CHECKOUT_ENABLED`.
- `STORE_SHIPPING_PAYMENT_ENABLED`.
- `STORE_TRANSFER_ENABLED`.
- `STORE_DEPOSIT_ENABLED`.
- `STORE_COD_ENABLED`.
- `STORE_PAYMENT_LINK_ENABLED`.
- `STORE_PICKUP_ENABLED`.
- `STORE_SHIPPING_ENABLED`.
- `STORE_SHIPPING_FEE_HNL`.
- `STORE_PICKUP_LOCATION`.
- `STORE_SHIPPING_COVERAGE`.
- `STORE_DELIVERY_ESTIMATE`.
- `STORE_ORDER_ADMIN_USERS`.
- configuración de publicación bancaria y archivo de cuentas.
- configuración de carga de comprobantes.

La lista exacta vigente debe comprobarse en `apps/api/src/config/env.ts` y `.env.example` antes de cambiar producción.

## 6. Entornos y operación

### Producción

- API históricamente en puerto 3002.
- API y PostgreSQL fueron migrados al VPS en noviembre de 2026.
- El Dell dejó de ser el host de producción de AR Inversiones.
- Cambios de producción requieren autorización explícita y verificación previa del host.

### Pruebas

- API de pruebas históricamente en puerto 3004.
- Debe mantenerse separada de producción.
- Para PostgreSQL, usar el rol correcto mediante `DATABASE_URL` o tareas administrativas con el rol correspondiente.
- No ejecutar comandos de base asumiendo que el usuario Linux `rony` existe como rol PostgreSQL.

### Frontend

- Despliegue automatizado mediante `.github/workflows/deploy-pages.yml`.
- No hacer push ni activar despliegues sin autorización.

## 7. Pruebas disponibles

Backend:

- autenticación y seguridad;
- clientes;
- productos e imágenes;
- inventario;
- compras y ventas;
- préstamos;
- pagos y reversiones;
- custodias;
- fondos;
- dashboard;
- auditoría;
- presencia;
- migraciones;
- catálogo público;
- checkout;
- pedidos;
- métodos de pago;
- instrucciones bancarias;
- comprobantes;
- integraciones PostgreSQL.

Frontend:

- navegación y shell;
- login;
- dashboard;
- productos;
- clientes;
- préstamos;
- custodias;
- finanzas;
- configuración;
- pedidos web;
- responsive;
- IndexedDB;
- sincronización;
- utilidades de formularios y catálogos.

Criterio de cierre para una mejora:

1. pruebas relacionadas pasan;
2. `npm run build` pasa en el componente afectado;
3. se verifica el flujo real cuando sea posible;
4. `git diff` contiene únicamente cambios esperados;
5. no se hace commit/push/deploy sin autorización.

## 8. Historial relevante

### 2026-09

- Migración desde versión heredada hacia arquitectura PWA + API + PostgreSQL.
- Implementación de módulos administrativos principales.
- API de producción en 3002 y pruebas en 3004.
- AR Inversiones entra en fase de mantenimiento estable.

### 2026-11 — valorización histórica

- Se agregó migración 013.
- Se agregó servicio y UI de valorización histórica de inventario.
- Se añadieron pruebas unitarias y PostgreSQL.

### 2026-11 — AR Accesorios

- Migración 014: campos comerciales de storefront.
- Catálogo público y campos de precio/oferta.
- Migración 015: pedidos de tienda.
- Checkout público preparado con activación segura.
- Configuración comercial de entrega.
- Métodos de pago controlados por flags.
- Panel autenticado de pedidos.
- Protección contra pedidos duplicados concurrentes.
- Migración 016: comprobantes de pago.
- Comprobantes privados, instrucciones bancarias y controles administrativos.
- Configuración de pago contra entrega y bancos incorporada.

### 2026-11-21 — documentación

- Se creó `README.md` en la raíz.
- Se creó este documento maestro `PROJECT_STATUS.md`.
- Se consolidaron arquitectura, funciones, reglas de negocio, operación, pruebas, historial y pendientes.
- Se detectó documentación secundaria desactualizada que debe mantenerse alineada con este documento.

## 9. Pendientes conocidos

### Documentación

- Mantener `database/README.md` alineado con las migraciones 011–016.
- Revisar `apps/api/README.md`, porque parte de su texto histórico todavía describe escrituras como no implementadas aunque varios flujos ya existen.
- Mantener `CHECKOUT_README.md` sincronizado con la configuración vigente de `.env.example`.

### Seguridad y permisos

- Confirmar periódicamente que `STORE_ORDER_ADMIN_USERS` contenga solo operadores autorizados.
- Evaluar RBAC general si se necesitan permisos diferenciados en otros módulos administrativos.
- Mantener los comprobantes accesibles únicamente por rutas autenticadas.
- Revisar límites y políticas antes de activar nuevas modalidades de pago.

### Tienda / integración

- Conservar la separación entre pedido y venta.
- Validar cualquier futura automatización de inventario contra las reglas actuales antes de implementarla.
- Mantener sincronizados los campos públicos de producto con las necesidades de AR Accesorios.
- Verificar en cada cambio que checkout deshabilitado continúe fallando de forma segura.

### Operación

- Verificar el entorno objetivo antes de aplicar migraciones.
- Respaldar la base antes de cambios de esquema.
- Mantener producción del VPS independiente de pruebas locales.
- Documentar aquí cualquier cambio de puertos, dominios, procesos o estrategia de despliegue.

## 10. Registro de cambios futuros

Agregar cada mejora terminada siguiendo este formato:

```text
### AAAA-MM-DD — Nombre del cambio
- Objetivo:
- Archivos/módulos afectados:
- Cambios aplicados:
- Pruebas ejecutadas:
- Resultado:
- Migración/configuración requerida:
- Pendientes derivados:
```

No registrar una función como terminada si solo se preparó código o configuración sin validación suficiente.

## 11. Última verificación técnica

Fecha: 2026-11-21.

Resultado:

- Backend `npm run build`: correcto.
- Backend tests con entorno de prueba aislado: 169 tests detectados, 159 aprobados, 0 fallos, 10 omitidos por requerir integración PostgreSQL opcional.
- Frontend `npm run build`: correcto.
- Frontend tests: 25 archivos, 106 pruebas aprobadas, 0 fallos.
- `git diff --check`: correcto.

Nota de operación: ejecutar `npm test` del backend heredando el `.env` local puede producir falsos fallos porque el repositorio local puede contener `NODE_ENV=production`, un JWT distinto, CORS de producción y métodos de pago habilitados. Para la suite unitaria se debe usar un entorno de test explícito y seguro, sin modificar el `.env` operativo.

### 2026-11-21 — Clonación de producción a pruebas en Dell

- Objetivo: ensayar mejoras utilizando un snapshot de los datos reales, sin modificar la producción del VPS.
- Origen: PostgreSQL 18 en VPS, base `ar_inversiones`.
- Destino: PostgreSQL del Dell, base `ar_inversiones_pruebas`.
- Respaldo anterior de pruebas: `ar_inversiones_pruebas_pre_20261121`.
- Dump VPS: `~/backups/ar-inversiones/ar_inversiones_vps_20261121.dump`, SHA-256 validado.
- Respaldo código Dell: `~/backups/ar-inversiones/AR_Inversiones-20261121-prepruebas.tar.gz`.
- Respaldo código desplegado VPS: `/home/rony/ar-inversiones-backup-20261121-prepruebas/AR_Inversiones_VPS_deployed_20261121.tar.gz`.
- Archivo de detalles: `~/backups/ar-inversiones/RESPALDO_PREPRUEBAS_2026-11-21.md`.
- Estado de la clonación: COMPLETADA y verificada (50 tablas; 45 productos; 44 inventario; 8 compras; 18 ventas; 122 clientes; 21 préstamos).
- API de pruebas en Dell: PM2 `ar-inversiones-api-pruebas`, puerto `3004`.
- Variables independientes en `/home/rony/.config/ar-inversiones-pruebas/api.env` (permisos `0600`), incluyendo JWT propio y `DATABASE_URL` hacia la base de pruebas.
- Endpoint de pruebas: `https://api-pruebas-ar-inversiones.rtdev.uk/api/v1`.
- Verificaciones: API local y pública `GET /health` HTTP 200, catálogo público con 42 productos publicables, lectura autenticada de 21 préstamos HTTP 200, acceso sin token HTTP 401, CORS permitido desde `https://rony728.github.io` y origen ajeno rechazado HTTP 403.
- Checkout de pruebas deshabilitado; PM2 de pruebas `online`, registrado mediante `pm2 save`.
- Producción: no modificada. PM2 de producción anterior en Dell continúa detenido.
- Para ensayos: abrir la PWA, ir a Configuración, seleccionar `PRUEBAS`, introducir el endpoint indicado, probar conexión y guardar. El cambio de API limpia datos offline y sesión local, y se impide si hay operaciones sin sincronizar.
- Pendientes: pruebas funcionales manuales del usuario y mejoras que se definan posteriormente.

## 12. Registro de mejoras MEJ-001 a MEJ-005


### MEJ-001 — Mostrar cliente en pagos de préstamo del Dashboard

- **Estado:** IMPLEMENTADA y validada en el Dell el 2026-11-21. Backend actualizado en el VPS; frontend mediante GitHub Pages tras la publicación autorizada.
- **Módulo:** Dashboard → Actividad reciente → movimientos `PAGO_PRESTAMO`.
- **Comportamiento actual:** la fila presenta «Pago de préstamo · interés L 300.00 · capital L 0.00 · extra L 0.00 · Socio: Brian», fecha e importe, pero no identifica al cliente que realizó el pago.
- **Comportamiento solicitado:** incluir el **nombre del cliente vinculado al préstamo pagado**, manteniendo el detalle de intereses, capital, extra, socio, fecha y monto.
- **Formato propuesto:** «Pago de préstamo · Cliente: [nombre del cliente] · interés L 300.00 · capital L 0.00 · extra L 0.00 · Socio: Brian» (ubicación exacta a ajustar al diseño existente al implementar).
- **Diagnóstico de lectura:** `apps/api/src/modules/operations/dashboard-service.ts` construye la descripción de `PAGO_PRESTAMO` sin añadir el cliente; `apps/web/src/pages/Dashboard.tsx` representa `item.descripcion` y el socio. Por tanto, la solución debe priorizar la consulta del dashboard y aprovechar la relación del préstamo con clientes; comprobar también los tipos de respuesta y las pruebas existentes.
- **Criterios de aceptación:** cada movimiento de pago de préstamo muestra el cliente correcto; no se altera el importe ni los desgloses; el socio continúa mostrándose; funcionan pagos múltiples del mismo día y distintos clientes; los demás tipos de actividad no cambian; se comprueba mediante pruebas de API/frontend y navegación en el entorno Dell.
- **Implementación:** autorizada el 2026-11-21 y comprobada en la API de pruebas del Dell, sin alterar producción.

### MEJ-002 — Orden fijo de fondos por socio

- **Estado:** IMPLEMENTADA y validada en el Dell el 2026-11-21. Backend actualizado en el VPS; frontend mediante GitHub Pages tras la publicación autorizada.
- **Módulo:** Fondos (`apps/web/src/pages/Custodias.tsx`) → tarjetas de cada socio.
- **Problema observado:** el orden de los conceptos cambia entre socios: en Alex y Brian aparece Préstamos antes de Productos, pero en Rony aparece Productos antes de Préstamos. La captura muestra diferentes importes; la causa exacta del orden no está confirmada.
- **Comportamiento solicitado:** en **todas** las tarjetas de socios, mostrar siempre **1. Préstamos; 2. Productos**, sin depender del saldo de cada fondo ni del orden de respuesta del backend.
- **Diagnóstico de lectura:** la página actualmente renderiza directamente `partner.custodias.map(...)` sin aplicar un orden explícito. Por tanto, basta con imponer una presentación ordenada por `actividad` en el frontend, sin modificar importes ni persistencia.
- **Criterios de aceptación:** orden Préstamos → Productos para cada socio independientemente de saldo positivo, negativo, cero o posición en los datos recibidos; nombres, importes y botones «Ajustar saldo» deben seguir vinculados al fondo correcto; no alterar transferencias, ajustes ni resultados del backend; agregar o ajustar prueba de interfaz para respuestas desordenadas.
- **Implementación:** autorizada el 2026-11-21; orden aplicado y verificado por pruebas del frontend.

### MEJ-003 — Resumen informativo de fondos por socio en Finanzas

- **Estado:** IMPLEMENTADA y validada en el Dell el 2026-11-21. Backend actualizado en el VPS; frontend mediante GitHub Pages tras la publicación autorizada.
- **Módulo:** Finanzas (`apps/web/src/pages/Finanzas.tsx`), debajo de las tarjetas **Productos** y **Préstamos** que muestran «Disponible para distribuir» y antes de los formularios «Registrar gasto» y «Distribuir utilidad».
- **Comportamiento actual:** el resumen superior muestra ingresos, gastos, ganancia, distribución y disponible por rubro, pero no ofrece una vista directa de cuánto dinero tiene cada socio en sus fondos. Es necesario visitar el apartado Fondos para consultarlos.
- **Comportamiento solicitado:** incorporar **solo a modo informativo**, justo debajo del resumen de disponibles para distribuir, las tarjetas o un bloque compacto con los saldos de cada socio para sus dos fondos, **Préstamos primero y Productos después**, consistentemente con MEJ-002. Mostrar nombres de los socios, rubros e importes monetarios actuales, respetando el diseño responsive existente.
- **Alcance funcional:** visualización exclusivamente de lectura; **sin botones «Ajustar saldo», «Transferir» ni nuevas operaciones** en Finanzas. No reemplaza el apartado Fondos y no debe confundirse el saldo de custodia de cada socio con la ganancia o la utilidad «Disponible para distribuir».
- **Diagnóstico de lectura:** `Finanzas.tsx` ya consulta `/catalogo/socios` mediante `load()` y dispone de `partners` con `custodias` y `saldo_actual`, por lo que previsiblemente puede reutilizar esos datos sin añadir rutas de backend o consultas redundantes. Se deberá verificar actualización tras operaciones y estados de carga o error al implementar.
- **Criterios de aceptación:** todos los socios aparecen con sus saldos correctos, siempre en orden Préstamos → Productos; datos de solo lectura; se muestran importes cero y negativos correctamente; tarjetas adaptables a móvil y escritorio; no altera cálculos financieros, formularios existentes ni base de datos; pruebas de renderizado con fondos desordenados y actualización de datos.
- **Implementación:** autorizada el 2026-11-21; tarjetas informativas y responsivas aplicadas en el frontend del Dell.

### MEJ-004 — Mantener el día de vencimiento al registrar intereses fuera de fecha

- **Estado:** IMPLEMENTADA y validada en el Dell el 2026-11-21. Backend actualizado en el VPS; frontend mediante GitHub Pages tras la publicación autorizada.
- **Módulo:** Préstamos → registro de pagos de intereses → cálculo de `fecha_proximo_pago` y vista previa del próximo vencimiento.
- **Problema actual:** si un préstamo tiene vencimiento el **20/11/2026**, se registra el **21/11/2026** un pago correspondiente únicamente a intereses y el préstamo permanece activo, el siguiente vencimiento se calcula como **21/12/2026**, desplazando al día 21 un calendario que originalmente vencía cada día 20. Las capturas del usuario muestran el cambio de **20/11/2026** a **21/12/2026** tras el pago.
- **Comportamiento solicitado:** el pago puede registrarse con su **fecha real** (21/11/2026), pero el **próximo vencimiento** debe preservar el día de pago establecido por el préstamo: **20/12/2026**, no 21/12/2026. No modificar retroactivamente la fecha efectiva del pago, ni importes de intereses o capital.
- **Diagnóstico de lectura:** `apps/api/src/modules/operations/loan-service.ts` define `nextPaymentDateAfterPayment(paymentDate, remainingCapital)` devolviendo `addMonth(paymentDate)` si queda capital (aprox. líneas 681–685). Esa función se usa tanto en la vista previa de pagos (aprox. línea 712) como al guardar el pago (aprox. línea 791). Con ello el vencimiento futuro queda anclado a la fecha en que se pagó en lugar del calendario previamente pactado. `accrueLoanInterest` también avanza vencimientos por períodos, por lo que el ajuste debe conservar su lógica sin duplicar intereses ni saltar períodos.
- **Alcance funcional:** corregir el cálculo y la vista previa de **pagos exclusivamente de intereses que dejan capital pendiente**, preservando el calendario contractual. Al implementar, revisar explícitamente el tratamiento de pagos parciales de capital, adelantos, pagos muy tardíos, múltiples períodos vencidos y fines de mes para evitar regresiones; no asumir modificaciones a esas reglas sin validación.
- **Criterios de aceptación:** vencimiento 20/11/2026 + intereses pagados 21/11/2026 → próximo vencimiento 20/12/2026; pago puntual de intereses mantiene el día 20; un pago antes del vencimiento no genera un salto indebido de período; pagos con varios períodos vencidos se manejan sin duplicados; la previsualización y el guardado coinciden; el registro del pago conserva el día 21; no cambian capital, importes, estado ni saldos salvo lo correspondiente al pago. Añadir pruebas unitarias e integración del flujo y comprobar en la API de pruebas del Dell.
- **Implementación:** autorizada el 2026-11-21; pruebas unitarias y reales de PostgreSQL pasadas sin registrar pagos persistentes.

### MEJ-005 — Revertir pagos de préstamos desde la actividad reciente del Dashboard

- **Estado:** IMPLEMENTADA y validada en el Dell el 2026-11-21. No se revirtió el pago de prueba existente. Backend actualizado en el VPS; frontend mediante GitHub Pages tras la publicación autorizada.
- **Módulo:** Dashboard → Actividad reciente → entradas `PAGO_PRESTAMO`. Relación con MEJ-001 (mostrar cliente) y MEJ-004 (vencimiento desplazado por pago tardío de intereses).
- **Problema:** los pagos se muestran en la actividad reciente, pero no existe una acción directa para revertir allí un pago registrado por error o durante una prueba. El usuario requiere recuperar el estado del préstamo anterior al pago (incluida la fecha de próximo vencimiento), sin borrar la trazabilidad.
- **Comportamiento solicitado:** incorporar en cada entrada elegible `PAGO_PRESTAMO` una acción **Revertir pago**, con confirmación y **motivo obligatorio**, asociada al pago exacto y al préstamo correcto. Al completarse, actualizar actividad reciente, indicadores y datos del préstamo; no permitir doble reversión. Diferenciar claramente el movimiento que se reversa (cliente —MEJ-001—, fecha, socio, importes) para evitar errores.
- **Hallazgo importante:** la reversión **ya existe** en el backend y en la pantalla de detalle del préstamo. `apps/api/src/modules/operations/loan-service.ts` implementa `reverseLoanPayment(...)`; `apps/api/src/modules/operations/routes.ts` expone `POST /prestamos/:id/pagos/:paymentId/revertir` con un `motivo` validado; `apps/web/src/pages/LoansPage.tsx` ofrece **Revertir** en el historial «Pagos operativos». La mejora consiste fundamentalmente en habilitar un acceso seguro desde el Dashboard, reutilizando ese flujo; **no duplicar** la lógica financiera.
- **Consideraciones de API:** el Dashboard actualmente retorna `id` del pago, `tipo`, `fecha`, `monto`, `descripcion` y `socio`, pero no expone explícitamente `prestamo_id` para ese movimiento. Evaluar añadir ese identificador solo al tipo `PAGO_PRESTAMO` (y una indicación de reversibilidad si es necesario), manteniendo el contrato de los demás movimientos.
- **Reglas existentes a conservar:** solo el **último pago vigente del mismo préstamo** puede revertirse; no revertir pagos ya revertidos ni operaciones incompatibles con el estado del préstamo. La reversión existente restituye capital e intereses correspondientes, fecha anterior, estado anterior y fondo de custodia, registra movimientos compensatorios y auditoría. Verificar resultado real contra el caso MEJ-004 (pago tardío de solo intereses); **no garantizar restauración total del estado sin pruebas**, especialmente si existen otras operaciones posteriores.
- **Interfaz propuesta:** botón o acción secundaria por fila, visible únicamente para pagos de préstamo; confirmación explícita, motivo requerido, bloqueo durante procesamiento, mensajes claros si existe un pago posterior o estado incompatible. Idealmente, permitir abrir/ver el préstamo asociado y mantener accesibilidad en móvil.
- **Criterios de aceptación:** revertir el pago de prueba de L 300.00 desde el Dashboard devuelve el préstamo al estado previo registrado, incluido el vencimiento correcto y el saldo de fondo; el pago deja de contarse como ingreso vigente y desaparece de la actividad vigente o figura claramente marcado como revertido según la presentación acordada; los movimientos compensatorios y la auditoría permanecen; no admite reversión de otro pago por error, repetición ni pagos antiguos con uno más reciente vigente; el motivo se registra; los indicadores se actualizan sin recargar toda la aplicación; pruebas de API/frontend y verificación con datos de prueba del Dell.
- **Dependencias:** MEJ-001 para identificar al cliente en la actividad y MEJ-004 para verificar el calendario antes/después de la reversión. Las mejoras están implementadas en Dell. El pago real de prueba mencionado por el usuario NO fue revertido; producción permanece intacta.


## 13. Implementación y validación MEJ-001 a MEJ-005 (2026-11-21)

Entorno: Dell, rama main sin commit, push ni merge. PostgreSQL ar_inversiones_pruebas, API local. El VPS de producción no fue modificado.

Respaldo previo: /home/rony/backups/ar-inversiones/MEJ-001-005-20261121/pre-changes.tar.gz; suma SHA-256 en pre-changes.sha256. Se conservan los respaldos completos de código y bases de datos previos.

### Cambios aplicados

- MEJ-001: dashboard-service.ts añade el cliente del préstamo a la descripción de pagos; la consulta conserva importes y socio.
- MEJ-002: Custodias.tsx ordena siempre primero PRESTAMOS y después PRODUCTOS en cada tarjeta, sin modificar importes.
- MEJ-003: Finanzas.tsx reutiliza /catalogo/socios para mostrar saldos por socio y rubro entre el resumen y los formularios. Es de solo lectura, responsive; CSS localizado en styles.css.
- MEJ-004: loan-service.ts usa el vencimiento del último período de interés liquidado para el siguiente vencimiento de pagos solo de intereses; la fecha real del pago no altera el calendario. La vista previa y el guardado usan la misma regla. Convierte fechas tipo Date entregadas por PostgreSQL. Los pagos mixtos mantienen la regla previa.
- MEJ-005: dashboard-service.ts incluye prestamo_id en entradas de pagos; Dashboard.tsx incorpora botón Revertir pago, confirmación, motivo obligatorio y actualización del Dashboard. Reutiliza la ruta y las salvaguardas de reversión existentes del backend.

### Validación

- API: npm run build correcto. 173 pruebas aprobadas, 0 fallidas, 0 omitidas, con TEST_DATABASE_URL apuntando a ar_inversiones_pruebas.
- Frontend: npm run build correcto, 109 pruebas aprobadas (25 archivos).
- Prueba integrada real con PostgreSQL: pago de intereses tardío conserva el vencimiento 20/12; el Dashboard muestra cliente y prestamo_id; la reversión restituye los saldos y retira el pago vigente del Dashboard. La transacción completa terminó en ROLLBACK sin dejar movimientos.
- API HTTP 200 local y Cloudflare; Dashboard autenticado HTTP 200 en ambos, con 8 pagos recientes que incluyen cliente y prestamo_id. Base de pruebas sigue con 50 tablas, 122 clientes, 21 préstamos.
- Verificación del respaldo y git diff --check correcta.

### Acceso actualizado de pruebas

- Backend: PM2 ar-inversiones-api-pruebas, puerto 3004; URL https://api-pruebas-ar-inversiones.rtdev.uk/api/v1.
- Frontend local del código actualizado: PM2 ar-inversiones-web-pruebas, URL http://localhost:5173/AR_Inversiones/ desde el Dell.
- Este frontend utiliza VITE_API_URL de pruebas. PM2 guardado mediante pm2 save.
- Durante esta validación inicial, GitHub Pages aún no tenía las mejoras. Véase la publicación autorizada en la sección 14.
- El pago de prueba original de L 300 permanece registrado. Puede revertirse desde el Dashboard local una vez confirmado que es el último pago vigente del préstamo.

Validación visual del usuario completada y publicación en producción autorizada posteriormente el 2026-11-21. Véase la sección 14.


## 14. Publicación autorizada en producción — 2026-11-21

- **Autorización:** el usuario confirmó que revisó las cinco mejoras en el Dell y aprobó pasar a producción.
- **Backend VPS:** actualizados únicamente los módulos compilados `apps/api/dist/modules/operations/loan-service.js` y `dashboard-service.js`; PM2 `ar-inversiones-api` reiniciado sin alterar configuración de Node, otros módulos ni dependencias.
- **Respaldo previo del VPS:** `/home/rony/ar-inversiones-release-backup-20261121/` contiene volcado completo `ar_inversiones-prod-pre-deploy.dump` (formato PostgreSQL custom), ejecutables anteriores y `SHA256SUMS`; restauración reversible y validación de sumas completada.
- **Transferencia:** paquete mínimo de los módulos desde el Dell sobre la red Tailscale; hashes SHA-256 individuales verificados antes de instalar; el receptor temporal se ejecutó una sola vez.
- **Backend verificado:** PM2 `online`; `GET http://127.0.0.1:3002/api/v1/health` y `GET https://api-ar-inversiones.rtdev.uk/api/v1/health` respondieron HTTP 200.
- **Validación real de lectura:** `getDashboard` en transacción de solo lectura de PostgreSQL de producción devolvió 12 actividades recientes; 8 pagos mostraron el nombre de cliente y el `prestamo_id` válido. Se terminó la transacción con `ROLLBACK`, sin realizar movimientos comerciales.
- **Frontend:** publicación por `.github/workflows/deploy-pages.yml` al enviar la revisión autorizada a `main`. La acción compila con `VITE_API_URL=https://api-ar-inversiones.rtdev.uk/api/v1`. Verificar el resultado en GitHub Actions y en la PWA pública.
- **Fuentes:** repositorio GitHub es la fuente principal; en el VPS está el árbol de despliegue separado sin `.git`. Las futuras reconstrucciones en VPS deben partir de los archivos fuentes de la versión publicada, no de una copia vieja.
- **Migraciones SQL:** ninguna. **Datos:** sin cambios manuales ni reversión del pago de prueba del usuario.
- **Validación previa:** 173 pruebas de API, 109 pruebas de frontend y compilaciones correctas.

## 15. Corrección de caché de imágenes de productos — 2026-11-21

- **Objetivo:** evitar que AR Inversiones muestre fotografías antiguas después de reemplazar imágenes compartidas con AR Accesorios directamente en PostgreSQL.
- **Antecedente:** se exportaron 33 imágenes de `producto_imagenes`, se mejoraron externamente y se reemplazaron las 33 en producción con respaldo, transacción y 33 auditorías. Los 33 JPEG nuevos se verificaron por SHA-256 desde la ruta pública de AR Accesorios; los 12 productos sin imagen no se alteraron. Respaldo original: `/home/rony/exportaciones-ar/respaldo-pre-reimportacion-2026-11-21/` en el VPS.
- **Diagnóstico:** `GET /catalogo/productos/:id/imagen` permite caché privada durante 86400 segundos; el frontend también conserva URL `blob:` en memoria. Aunque el registro de imagen cambia `updated_at`, la solicitud anterior reutilizaba la respuesta HTTP almacenada. AR Accesorios consulta la misma tabla con su propia ruta y política de caché, de ahí la diferencia observada.
- **Archivos/módulos afectados:** `apps/web/src/lib/api.ts` y `apps/web/src/lib/api-runtime.test.ts`.
- **Cambio aplicado:** `apiBlob` emplea `fetch` con `cache: 'no-cache'`, que revalida la respuesta HTTP y permite reutilización segura mediante ETag cuando corresponde. No elimina datos offline, tokens, ni la memoria de productos, y no altera las solicitudes JSON. La versión de imagen del catálogo sigue asociada a `imagen_actualizada_at`.
- **Pruebas:** 8 pruebas específicas de API runtime, 109 pruebas del frontend y `npm run build` correctos.
- **Despliegue:** publicación del frontend por GitHub Pages al enviar `main` usando `.github/workflows/deploy-pages.yml`; requiere confirmar éxito de Actions y comprobación del sitio publicado.
- **Migraciones/configuración:** ninguna; no se reinicia ni se modifica la API, PostgreSQL o AR Accesorios.
- **Validación funcional:** comprobar que al recargar AR Inversiones se muestran las nuevas imágenes; una sesión ya abierta puede conservar temporalmente los `blob:` anteriores hasta recargar.
