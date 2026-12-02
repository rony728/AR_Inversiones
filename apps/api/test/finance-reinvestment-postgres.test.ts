import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { registerProfitReinvestment, reinvestmentInput, registerProfitDistribution, distributionInput } from '../src/modules/operations/finance-service.js';
import { getProfitSummary } from '../src/modules/operations/profit-service.js';
import { getDashboard } from '../src/modules/operations/dashboard-service.js';

const connection = process.env.TEST_DATABASE_URL;
test('MEJ-008: reinversión en PostgreSQL real es atómica, idempotente y no altera custodias', { skip: !connection }, async () => {
  const u = new URL(connection!);
  assert.equal(u.pathname, '/ar_inversiones_pruebas');
  assert.ok(['127.0.0.1', 'localhost'].includes(u.hostname));
  const client = new pg.Client({ connectionString: connection });
  await client.connect();
  try {
    await client.query('BEGIN');
    const date = '2026-11-30';
    const before = (await getProfitSummary(client, date)).find((x) => x.rubro === 'PRODUCTOS')!;
    const available = Number(before.disponible);
    assert.ok(available > 0);
    const funds = (await client.query<{ id: string; saldo_actual: string }>(
      'SELECT id,saldo_actual FROM custodias ORDER BY id'
    )).rows;
    const beforeCounts = (await client.query<{ financial: string; audited: string }>(
      "SELECT (SELECT COUNT(*) FROM movimientos_financieros WHERE tipo='REINVERSION_UTILIDAD') AS financial, (SELECT COUNT(*) FROM auditoria_sistema WHERE entidad_tipo='reinversion_utilidad') AS audited"
    )).rows[0];
    const key = randomUUID();
    const input = reinvestmentInput.parse({
      claveIdempotencia: key, rubro: 'PRODUCTOS', fecha: date, monto: available,
      observaciones: 'Prueba de reinversión completa'
    });
    const inserted = await registerProfitReinvestment(client, input);
    assert.equal(inserted.monto, available.toFixed(2));
    assert.equal(inserted.utilidadRestante, '0.00');
    const after = (await getProfitSummary(client, date)).find((x) => x.rubro === 'PRODUCTOS')!;
    assert.equal(after.reinvertido, available.toFixed(2));
    assert.equal(after.disponible, '0.00');
    assert.equal(after.distribuido, before.distribuido);
    assert.equal(after.gastos, before.gastos);
    assert.equal(after.gananciaOperativa, before.gananciaOperativa);
    const same = await registerProfitReinvestment(client, input);
    assert.equal(same.id, inserted.id);
    assert.equal('repetida' in same, true);
    const counts = (await client.query<{ financial: string; audited: string; reinvestments: string }>(
      "SELECT (SELECT COUNT(*) FROM movimientos_financieros WHERE tipo='REINVERSION_UTILIDAD') AS financial, (SELECT COUNT(*) FROM auditoria_sistema WHERE entidad_tipo='reinversion_utilidad') AS audited,(SELECT COUNT(*) FROM reinversiones_utilidades) AS reinvestments"
    )).rows[0];
    assert.equal(Number(counts.financial), Number(beforeCounts.financial) + 1);
    assert.equal(Number(counts.audited), Number(beforeCounts.audited) + 1);
    assert.equal(Number(counts.reinvestments), 1);
    const fundAfter = (await client.query<{ id: string; saldo_actual: string }>(
      'SELECT id,saldo_actual FROM custodias ORDER BY id'
    )).rows;
    assert.deepEqual(fundAfter, funds);
    const dashboard = await getDashboard(client, date, date);
    assert.ok(dashboard.actividad.some((item: { id: string; tipo: string }) =>
      item.id === inserted.id && item.tipo === 'REINVERSION_UTILIDAD'));
    await assert.rejects(
      registerProfitReinvestment(client, reinvestmentInput.parse({
        ...input, claveIdempotencia: randomUUID(), monto: 0.01,
      })),
      (error: any) => error?.code === 'INSUFFICIENT_AVAILABLE_PROFIT'
    );
    await assert.rejects(
      registerProfitDistribution(client, distributionInput.parse({
        rubro: 'PRODUCTOS', fecha: date, utilidadTotal: 0.03, coberturas: [],
      })),
      (error: any) => error?.code === 'NO_AVAILABLE_PROFIT'
    );
    await assert.rejects(
      registerProfitReinvestment(client, reinvestmentInput.parse({ ...input, monto: 0.01 })),
      (error: any) => error?.code === 'IDEMPOTENCY_CONFLICT'
    );
    const loanBefore = (await getProfitSummary(client, '2026-12-02')).find((x) => x.rubro === 'PRESTAMOS')!;
    const loan = await registerProfitReinvestment(client, reinvestmentInput.parse({
      rubro: 'PRESTAMOS', fecha: '2026-12-02', monto: 1.01,
      claveIdempotencia: randomUUID(),
    }));
    assert.equal(loan.monto, '1.01');
    const loanAfter = (await getProfitSummary(client, '2026-12-02')).find((x) => x.rubro === 'PRESTAMOS')!;
    assert.equal(Number(loanAfter.disponible), Number(loanBefore.disponible) - 1.01);
    assert.deepEqual((await client.query('SELECT id,saldo_actual FROM custodias ORDER BY id')).rows, funds);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    await client.end();
  }
});

test('MEJ-008: validación monetaria no impone divisibilidad entre tres', () => {
  const key = randomUUID();
  for (const monto of [476.39, 200, 1.01, 0.01]) {
    assert.ok(reinvestmentInput.safeParse({
      rubro: 'PRODUCTOS', fecha: '2026-11-30', monto, claveIdempotencia: key
    }).success);
  }
  for (const monto of [0, -1, 1.001, 'abc']) {
    assert.equal(reinvestmentInput.safeParse({
      rubro: 'PRODUCTOS', fecha: '2026-11-30', monto, claveIdempotencia: key
    }).success, false);
  }
});
