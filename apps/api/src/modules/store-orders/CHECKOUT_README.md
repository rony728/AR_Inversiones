# Checkout AR Accesorios

El checkout público está implementado, pero su disponibilidad efectiva depende de la configuración del entorno. No asumir que está activo solo porque las rutas existen.

## Controles

Variables relevantes:

- `STORE_CHECKOUT_ENABLED`
- `STORE_PICKUP_ENABLED`
- `STORE_SHIPPING_ENABLED`
- `STORE_SHIPPING_FEE_HNL`
- `STORE_SHIPPING_PAYMENT_ENABLED`
- flags individuales de métodos de pago
- configuración de publicación bancaria
- configuración de carga de comprobantes

La referencia de valores y nombres vigentes está en `apps/api/.env.example` y `src/config/env.ts`.

## Reglas

- Un pedido no registra una venta.
- Un pedido no reserva ni descuenta inventario.
- La disponibilidad final se confirma manualmente.
- La creación usa rate limiting, honeypot e idempotencia.
- Las instrucciones bancarias solo se entregan bajo configuración autorizada.
- Los comprobantes usan token efímero y no son públicos.
- Cloudflare/frontend pueden requerir configuración independiente para exponer el flujo completo.

Antes de habilitar nuevas funciones del checkout en producción, ejecutar pruebas, revisar variables del entorno objetivo y comprobar que la administración de pedidos esté limitada a los operadores autorizados.
