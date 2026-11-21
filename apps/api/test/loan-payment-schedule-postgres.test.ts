import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import { getDashboard } from '../src/modules/operations/dashboard-service.js';
import { previewLoanPayment, registerLoanPayment, reverseLoanPayment } from '../src/modules/operations/loan-service.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('MEJ-001/004/005: PostgreSQL de pruebas conserva vencimiento, muestra cliente y revierte con rollback', { skip: !databaseUrl }, async () => {
  const parsed = new URL(databaseUrl!);
  assert.equal(parsed.pathname, '/ar_inversiones_pruebas', 'Nunca ejecutar integración sobre una base distinta de pruebas');
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const fund = (await client.query<{ socio_id: string; custodia_id: string }>(
      "SELECT c.socio_id,c.id AS custodia_id FROM custodias c JOIN socios s ON s.id=c.socio_id WHERE c.actividad='PRESTAMOS' AND s.activo=true LIMIT 1"
    )).rows[0];
    assert.ok(fund, 'Se requiere un fondo PRESTAMOS en la base de pruebas');
    const customer = (await client.query<{ id: string }>(
      "INSERT INTO clientes(nombre) VALUES ('Prueba MEJ-004 calendario de intereses') RETURNING id"
    )).rows[0];
    const loan = (await client.query<{ id: string }>(
      `INSERT INTO prestamos
       (cliente_id,socio_id,custodia_id,fecha_desembolso,fecha_proximo_pago,tasa_mensual,capital_original,capital_pendiente,estado,calcular_interes_desde)
       VALUES ($1,$2,$3,'2026-10-20','2026-12-20',15,2000,2000,'VENCIDO','2026-10-20') RETURNING id`,
      [customer.id, fund.socio_id, fund.custodia_id]
    )).rows[0];
    await client.query(
      "INSERT INTO intereses_prestamo(prestamo_id,fecha_vencimiento,capital_base,tasa_mensual,monto_interes,saldo_pendiente) VALUES ($1,'2026-11-20',2000,15,300,300)",
      [loan.id]
    );

    const before = (await client.query<{ saldo_actual: string }>(
      'SELECT saldo_actual FROM custodias WHERE id=$1', [fund.custodia_id]
    )).rows[0];
    const preview = await previewLoanPayment(client, loan.id, '2026-11-21', 300);
    assert.equal(preview.proximaFecha, '2026-12-20');
    const payment = await registerLoanPayment(client, loan.id, { fechaPago: '2026-11-21', monto: 300, montoExtra: 0 });
    assert.equal(payment.fechaProximoPago, '2026-12-20');
    assert.equal(payment.capitalRestante, '2000.00');
    const after = (await client.query<{ fecha_proximo_pago: string; capital_pendiente: string }>(
      'SELECT fecha_proximo_pago,capital_pendiente FROM prestamos WHERE id=$1', [loan.id]
    )).rows[0];
    assert.equal(after.fecha_proximo_pago instanceof Date ? after.fecha_proximo_pago.toISOString().slice(0,10) : after.fecha_proximo_pago, '2026-12-20');
    assert.equal(after.capital_pendiente, '2000.00');
    const dashboard = await getDashboard(client, '2026-11-21', '2026-11-21');
    const activity = dashboard.actividad.find((item: { id: string }) => item.id === payment.id);
    assert.ok(activity, 'Pago reciente no aparece en el Dashboard');
    assert.equal(activity.prestamo_id, loan.id);
    assert.match(activity.descripcion, /Cliente: Prueba MEJ-004 calendario de intereses/);

    await reverseLoanPayment(client, loan.id, payment.id, { motivo: 'Reversión de prueba integrada' });
    const restored = (await client.query<{ fecha_proximo_pago: string; capital_pendiente: string; estado: string }>(
      'SELECT fecha_proximo_pago,capital_pendiente,estado FROM prestamos WHERE id=$1', [loan.id]
    )).rows[0];
    assert.deepEqual({ ...restored, fecha_proximo_pago: restored.fecha_proximo_pago instanceof Date ? restored.fecha_proximo_pago.toISOString().slice(0,10) : restored.fecha_proximo_pago }, { fecha_proximo_pago: '2026-12-20', capital_pendiente: '2000.00', estado: 'VENCIDO' });
    const finalFund = (await client.query<{ saldo_actual: string }>(
      'SELECT saldo_actual FROM custodias WHERE id=$1', [fund.custodia_id]
    )).rows[0];
    assert.equal(finalFund.saldo_actual, before.saldo_actual);
    const reversedActivity = await getDashboard(client, '2026-11-21', '2026-11-21');
    assert.equal(reversedActivity.actividad.some((item: { id: string }) => item.id === payment.id), false);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
    await pool.end();
  }
});
