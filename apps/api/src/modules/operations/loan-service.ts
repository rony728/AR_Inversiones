import type { PoolClient } from "pg";
import { z } from "zod";
import { AppError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import { money, toCents } from "./inventory-service.js";
import { requireActiveClient } from "./client-guard.js";

const uuid = z.string().uuid();
const isoDate = z.string().date();
const reason = z.string().trim().min(3).max(2000);
export const loanInput = z
  .object({
    clienteId: uuid,
    socioId: uuid,
    custodiaId: uuid,
    capital: z.coerce.number().positive(),
    tasaMensual: z.coerce.number().min(0).max(100).default(15),
    fechaDesembolso: isoDate.default(() =>
      new Date().toISOString().slice(0, 10),
    ),
    fechaProximoPago: isoDate.optional(),
    observaciones: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine(
    (v) => !v.fechaProximoPago || v.fechaProximoPago >= v.fechaDesembolso,
    {
      message: "La próxima fecha no puede ser anterior al desembolso.",
      path: ["fechaProximoPago"],
    },
  );
export const paymentInput = z
  .object({
    fechaPago: isoDate.default(() => new Date().toISOString().slice(0, 10)),
    monto: z.coerce.number().positive(),
    montoExtra: z.coerce.number().min(0).default(0),
  })
  .strict();
export const rescheduleInput = z
  .object({ fechaProximoPago: isoDate, motivo: reason })
  .strict();
export const badDebtInput = z
  .object({ fecha: isoDate, motivo: reason })
  .strict();
export const recoveryInput = z
  .object({
    fecha: isoDate,
    monto: z.coerce.number().positive(),
    observaciones: z.string().trim().max(2000).optional(),
  })
  .strict();
export const reversalInput = z.object({ motivo: reason }).strict();
export const deleteLoanInput = z.object({ motivo: reason }).strict();
export const loanEditInput = z
  .object({
    clienteId: uuid,
    socioId: uuid,
    custodiaId: uuid,
    fechaDesembolso: isoDate.nullable(),
    fechaProximoPago: isoDate,
    tasaMensual: z.coerce.number().min(0).max(100),
    capitalOriginal: z.coerce.number().positive(),
    capitalPendiente: z.coerce.number().min(0),
    interesPendiente: z.coerce.number().min(0),
    observaciones: z.string().trim().max(2000).nullable().optional(),
    motivo: reason,
  })
  .strict()
  .refine((value) => value.capitalPendiente <= value.capitalOriginal, {
    message: "El capital pendiente no puede exceder el capital original.",
    path: ["capitalPendiente"],
  })
  .refine(
    (value) =>
      !value.fechaDesembolso || value.fechaProximoPago >= value.fechaDesembolso,
    {
      message: "La próxima fecha no puede ser anterior al desembolso.",
      path: ["fechaProximoPago"],
    },
  );
export type LoanInput = z.infer<typeof loanInput>;
export type LoanState =
  "ACTIVO" | "VENCIDO" | "PAGADO" | "ANULADO" | "INCOBRABLE" | "RECUPERADO";
export type Loan = {
  id: string;
  cliente_id?: string;
  socio_id: string;
  custodia_id: string;
  fecha_desembolso?: string | null;
  capital_original?: string;
  capital_pendiente: string;
  tasa_mensual: string;
  fecha_proximo_pago: string;
  calcular_interes_desde?: string | null;
  es_heredado?: boolean;
  interes_inicial_heredado?: string | null;
  observaciones?: string | null;
  estado: LoanState;
  eliminado_at?: string | null;
  eliminado_por?: string | null;
  motivo_eliminacion?: string | null;
  estado_antes_eliminacion?: LoanState | null;
};
type Interest = {
  id: string;
  fecha_vencimiento: string;
  saldo_pendiente: string;
  monto_interes?: string;
  capital_base?: string;
};

export function addMonth(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match)
    throw new AppError(422, "La fecha mensual no es válida.", "INVALID_DATE");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}
const interestAmount = (capital: number, rate: number) =>
  money(toCents((capital * rate) / 100));
async function lockLoansCustody(
  client: PoolClient,
  custodyId: string,
  partnerId: string,
) {
  const result = await client.query<{ saldo_actual: string }>(
    `SELECT saldo_actual FROM custodias WHERE id=$1 AND socio_id=$2 AND actividad='PRESTAMOS' FOR UPDATE`,
    [custodyId, partnerId],
  );
  if (!result.rows[0])
    throw new AppError(
      422,
      "El fondo debe ser PRESTAMOS y pertenecer al socio indicado.",
      "INVALID_CUSTODY",
    );
  return Number(result.rows[0].saldo_actual);
}
async function requireActivePartner(client: PoolClient, partnerId: string) {
  const result = await client.query(
    "SELECT id FROM socios WHERE id=$1 AND activo=true FOR SHARE",
    [partnerId],
  );
  if (!result.rows[0])
    throw new AppError(
      422,
      "El socio no existe o está inactivo.",
      "INVALID_PARTNER",
    );
}
async function createInterest(
  client: PoolClient,
  loan: Loan,
  dueDate: string,
  generatedByPaymentId?: string,
) {
  const amount = interestAmount(
    Number(loan.capital_pendiente),
    Number(loan.tasa_mensual),
  );
  const capitalBase = money(toCents(Number(loan.capital_pendiente)));
  const existing = await client.query<{
    id: string;
    cancelado_at: string | null;
    cancelado_por_reversion_pago_id: string | null;
  }>(
    `SELECT id,cancelado_at,cancelado_por_reversion_pago_id FROM intereses_prestamo WHERE prestamo_id=$1 AND fecha_vencimiento=$2 AND (cancelado_at IS NOT NULL OR saldo_pendiente>0 OR generado_por_pago_id IS NOT DISTINCT FROM $3) ORDER BY cancelado_at NULLS FIRST,created_at DESC LIMIT 1 FOR UPDATE`,
    [loan.id, dueDate, generatedByPaymentId ?? null],
  );
  if (!existing.rows[0]) {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO intereses_prestamo (prestamo_id,fecha_vencimiento,capital_base,tasa_mensual,monto_interes,saldo_pendiente,generado_por_pago_id) VALUES ($1,$2,$3,$4,$5,$5,$6) RETURNING id`,
      [
        loan.id,
        dueDate,
        capitalBase,
        Number(loan.tasa_mensual),
        amount,
        generatedByPaymentId ?? null,
      ],
    );
    return { id: inserted.rows[0].id, action: "CREADO" as const };
  }
  if (!existing.rows[0].cancelado_at)
    return { id: existing.rows[0].id, action: "VIGENTE" as const };
  if (!existing.rows[0].cancelado_por_reversion_pago_id)
    return { id: existing.rows[0].id, action: "CANCELADO_TERMINAL" as const };
  await client.query(
    `UPDATE intereses_prestamo SET capital_base=$1,tasa_mensual=$2,monto_interes=$3,saldo_pendiente=$3,cancelado_at=NULL,motivo_cancelacion=NULL,cancelado_por=NULL,cancelado_por_reversion_pago_id=NULL,generado_por_pago_id=$4 WHERE id=$5`,
    [
      capitalBase,
      Number(loan.tasa_mensual),
      amount,
      generatedByPaymentId ?? null,
      existing.rows[0].id,
    ],
  );
  return { id: existing.rows[0].id, action: "REACTIVADO" as const };
}

export async function accrueLoanInterest(
  client: PoolClient,
  loan: Loan,
  through: string,
) {
  if (
    !["ACTIVO", "VENCIDO"].includes(loan.estado) ||
    Number(loan.capital_pendiente) <= 0
  )
    return loan;
  let nextDate = loan.fecha_proximo_pago;
  let overdue = false;
  let periods = 0;
  while (nextDate <= through) {
    if (++periods > 1200)
      throw new AppError(
        422,
        "El préstamo excede el límite seguro de períodos pendientes.",
        "TOO_MANY_LOAN_PERIODS",
      );
    if (!loan.calcular_interes_desde || nextDate >= loan.calcular_interes_desde)
      await createInterest(client, loan, nextDate);
    overdue = true;
    nextDate = addMonth(nextDate);
  }
  const state: LoanState =
    overdue || loan.estado === "VENCIDO" ? "VENCIDO" : "ACTIVO";
  if (nextDate !== loan.fecha_proximo_pago || state !== loan.estado)
    await client.query(
      "UPDATE prestamos SET fecha_proximo_pago=$1,estado=$2 WHERE id=$3",
      [nextDate, state, loan.id],
    );
  return { ...loan, fecha_proximo_pago: nextDate, estado: state };
}
export async function refreshOverdueLoans(client: PoolClient, through: string) {
  const result = await client.query<Loan>(
    `SELECT id,socio_id,custodia_id,capital_pendiente,tasa_mensual,fecha_proximo_pago,calcular_interes_desde,estado FROM prestamos WHERE eliminado_at IS NULL AND estado IN ('ACTIVO','VENCIDO') FOR UPDATE`,
  );
  for (const loan of result.rows)
    await accrueLoanInterest(client, loan, through);
}

export async function createLoan(
  client: PoolClient,
  input: LoanInput,
  userId?: string,
) {
  await requireActiveClient(client, input.clienteId);
  await requireActivePartner(client, input.socioId);
  const capitalCents = toCents(input.capital);
  const balance = await lockLoansCustody(
    client,
    input.custodiaId,
    input.socioId,
  );
  const nextDate = input.fechaProximoPago ?? addMonth(input.fechaDesembolso);
  const result = await client.query<Loan>(
    `INSERT INTO prestamos (cliente_id,socio_id,custodia_id,fecha_desembolso,fecha_proximo_pago,tasa_mensual,capital_original,capital_pendiente,estado,observaciones,created_by,calcular_interes_desde) VALUES ($1,$2,$3,$4,$5,$6,$7,$7,'ACTIVO',$8,$9,$4) RETURNING id,socio_id,custodia_id,capital_original,capital_pendiente,tasa_mensual,fecha_proximo_pago,calcular_interes_desde,estado`,
    [
      input.clienteId,
      input.socioId,
      input.custodiaId,
      input.fechaDesembolso,
      nextDate,
      input.tasaMensual,
      money(capitalCents),
      input.observaciones || null,
      userId ?? null,
    ],
  );
  const loan = result.rows[0];
  await createInterest(client, loan, nextDate);
  const after = money(toCents(balance) - capitalCents);
  await client.query("UPDATE custodias SET saldo_actual=$1 WHERE id=$2", [
    after,
    input.custodiaId,
  ]);
  await client.query(
    `INSERT INTO movimientos_custodia (custodia_id,tipo,variacion,saldo_anterior,saldo_posterior,referencia_tipo,referencia_id,created_by) VALUES ($1,'DESEMBOLSO_PRESTAMO',$2,$3,$4,'PRESTAMO',$5,$6)`,
    [
      input.custodiaId,
      money(-capitalCents),
      balance,
      after,
      loan.id,
      userId ?? null,
    ],
  );
  await client.query(
    `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('DESEMBOLSO_PRESTAMO',$1,$2,$3,'PRESTAMO',$4,$5)`,
    [
      input.fechaDesembolso,
      money(capitalCents),
      input.socioId,
      loan.id,
      input.observaciones || "Desembolso de préstamo",
    ],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "prestamo",
    entidadId: loan.id,
    accion: "CREAR",
    nuevos: {
      capital: money(capitalCents),
      tasaMensual: input.tasaMensual,
      fechaProximoPago: nextDate,
    },
  });
  return {
    id: loan.id,
    capitalPendiente: money(capitalCents),
    interesInicial: interestAmount(input.capital, input.tasaMensual),
    fechaProximoPago: nextDate,
    saldoFondo: after,
  };
}

async function lockedLoan(
  client: PoolClient,
  loanId: string,
  allowDeleted = false,
) {
  const result = await client.query<Loan>(
    `SELECT id,cliente_id,socio_id,custodia_id,fecha_desembolso,capital_original,capital_pendiente,tasa_mensual,fecha_proximo_pago,calcular_interes_desde,es_heredado,interes_inicial_heredado,observaciones,estado,eliminado_at,eliminado_por,motivo_eliminacion,estado_antes_eliminacion FROM prestamos WHERE id=$1 FOR UPDATE`,
    [loanId],
  );
  const loan = result.rows[0];
  if (!loan) throw new AppError(404, "Préstamo no encontrado.", "NOT_FOUND");
  if (loan.eliminado_at && !allowDeleted)
    throw new AppError(
      422,
      "El préstamo fue eliminado de la cartera y solo está disponible para consulta.",
      "LOAN_DELETED",
    );
  return loan;
}
async function pendingInterests(client: PoolClient, loanId: string) {
  return (
    await client.query<Interest>(
      `SELECT id,fecha_vencimiento,capital_base,monto_interes,saldo_pendiente FROM intereses_prestamo WHERE prestamo_id=$1 AND saldo_pendiente>0 AND cancelado_at IS NULL ORDER BY fecha_vencimiento FOR UPDATE`,
      [loanId],
    )
  ).rows;
}

type BadDebtBalance = {
  id: string;
  capital_declarado: string;
  saldo_pendiente: string;
};

async function currentLoanExposure(client: PoolClient, loan: Loan) {
  if (["ACTIVO", "VENCIDO"].includes(loan.estado))
    return {
      cents: toCents(Number(loan.capital_pendiente)),
      badDebt: null as BadDebtBalance | null,
    };
  if (["INCOBRABLE", "RECUPERADO"].includes(loan.estado)) {
    const result = await client.query<BadDebtBalance>(
      "SELECT id,capital_declarado,saldo_pendiente FROM prestamos_incobrables WHERE prestamo_id=$1 FOR UPDATE",
      [loan.id],
    );
    return {
      cents: toCents(Number(result.rows[0]?.saldo_pendiente ?? 0)),
      badDebt: result.rows[0] ?? null,
    };
  }
  return { cents: 0, badDebt: null as BadDebtBalance | null };
}

async function recordLoanFundAdjustment(
  client: PoolClient,
  input: {
    custodyId: string;
    partnerId: string;
    variationCents: number;
    loanId: string;
    reasonText: string;
    userId?: string;
  },
) {
  if (!input.variationCents) return null;
  const before = await lockLoansCustody(
    client,
    input.custodyId,
    input.partnerId,
  );
  const afterCents = toCents(before) + input.variationCents;
  const after = money(afterCents);
  const variation = money(input.variationCents);
  await client.query("UPDATE custodias SET saldo_actual=$1 WHERE id=$2", [
    after,
    input.custodyId,
  ]);
  await client.query(
    `INSERT INTO movimientos_custodia (custodia_id,tipo,variacion,saldo_anterior,saldo_posterior,referencia_tipo,referencia_id,created_by) VALUES ($1,'AJUSTE_PRESTAMO',$2,$3,$4,'AJUSTE_PRESTAMO',$5,$6)`,
    [
      input.custodyId,
      variation,
      before,
      after,
      input.loanId,
      input.userId ?? null,
    ],
  );
  await client.query(
    `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('AJUSTE_PRESTAMO',CURRENT_DATE,$1,$2,'PRESTAMO',$3,$4)`,
    [
      money(Math.abs(input.variationCents)),
      input.partnerId,
      input.loanId,
      input.reasonText,
    ],
  );
  return {
    custodiaId: input.custodyId,
    socioId: input.partnerId,
    saldoAnterior: money(toCents(before)),
    saldoPosterior: after,
    variacion: variation,
  };
}

function editedLoanState(
  current: LoanState,
  pendingCents: number,
  nextDate: string,
): LoanState {
  if (current === "ANULADO") return current;
  if (current === "INCOBRABLE" || current === "RECUPERADO")
    return pendingCents > 0 ? "INCOBRABLE" : "RECUPERADO";
  if (pendingCents === 0) return "PAGADO";
  return nextDate <= new Date().toISOString().slice(0, 10)
    ? "VENCIDO"
    : "ACTIVO";
}

export async function editLoan(
  client: PoolClient,
  loanId: string,
  input: z.infer<typeof loanEditInput>,
  userId?: string,
) {
  const loan = await lockedLoan(client, loanId);
  if (loan.cliente_id !== input.clienteId)
    await requireActiveClient(client, input.clienteId);
  if (loan.socio_id !== input.socioId)
    await requireActivePartner(client, input.socioId);
  const exposure = await currentLoanExposure(client, loan);
  const previousInterests = await client.query<Interest>(
    "SELECT id,fecha_vencimiento,capital_base,monto_interes,saldo_pendiente FROM intereses_prestamo WHERE prestamo_id=$1 ORDER BY fecha_vencimiento FOR UPDATE",
    [loanId],
  );
  const capitalOriginal = money(toCents(input.capitalOriginal));
  const capitalPending = money(toCents(input.capitalPendiente));
  const pendingInterest = money(toCents(input.interesPendiente));
  const pendingCents = toCents(input.capitalPendiente);
  const state = editedLoanState(
    loan.estado,
    pendingCents,
    input.fechaProximoPago,
  );
  if (
    !["ACTIVO", "VENCIDO"].includes(state) &&
    toCents(input.interesPendiente) > 0
  )
    throw new AppError(
      422,
      "Los préstamos en estado terminal deben conservar interés pendiente igual a cero.",
      "INTEREST_NOT_APPLICABLE",
    );

  const desiredExposure = ["ACTIVO", "VENCIDO", "INCOBRABLE"].includes(state)
    ? pendingCents
    : 0;
  const fundAdjustments = [];
  if (
    loan.custodia_id === input.custodiaId &&
    loan.socio_id === input.socioId
  ) {
    const movement = await recordLoanFundAdjustment(client, {
      custodyId: loan.custodia_id,
      partnerId: loan.socio_id,
      variationCents: exposure.cents - desiredExposure,
      loanId,
      reasonText: `Edición de préstamo: ${input.motivo}`,
      userId,
    });
    if (movement) fundAdjustments.push(movement);
  } else {
    const returned = await recordLoanFundAdjustment(client, {
      custodyId: loan.custodia_id,
      partnerId: loan.socio_id,
      variationCents: exposure.cents,
      loanId,
      reasonText: `Edición de préstamo: devolución al fondo anterior. ${input.motivo}`,
      userId,
    });
    if (returned) fundAdjustments.push(returned);
    const assigned = await recordLoanFundAdjustment(client, {
      custodyId: input.custodiaId,
      partnerId: input.socioId,
      variationCents: -desiredExposure,
      loanId,
      reasonText: `Edición de préstamo: asignación al fondo nuevo. ${input.motivo}`,
      userId,
    });
    if (assigned) fundAdjustments.push(assigned);
    if (!desiredExposure)
      await lockLoansCustody(client, input.custodiaId, input.socioId);
  }

  await client.query(
    `UPDATE intereses_prestamo SET saldo_pendiente=0,cancelado_at=now(),motivo_cancelacion=$2,cancelado_por=$3 WHERE prestamo_id=$1 AND saldo_pendiente>0 AND cancelado_at IS NULL`,
    [loanId, `Edición: ${input.motivo}`, userId ?? null],
  );
  if (
    toCents(input.interesPendiente) > 0 &&
    ["ACTIVO", "VENCIDO"].includes(state)
  ) {
    await client.query(
      `INSERT INTO intereses_prestamo (prestamo_id,fecha_vencimiento,capital_base,tasa_mensual,monto_interes,saldo_pendiente)
      VALUES ($1,$2,$3,$4,$5,$5)`,
      [
        loanId,
        input.fechaProximoPago,
        capitalPending,
        input.tasaMensual,
        pendingInterest,
      ],
    );
  }
  if (exposure.badDebt) {
    const recoveredCents = Math.max(
      0,
      toCents(Number(exposure.badDebt.capital_declarado)) - exposure.cents,
    );
    await client.query(
      "UPDATE prestamos_incobrables SET capital_declarado=$1,saldo_pendiente=$2 WHERE id=$3",
      [
        money(recoveredCents + desiredExposure),
        money(desiredExposure),
        exposure.badDebt.id,
      ],
    );
  }
  const updated = await client.query<Loan>(
    `UPDATE prestamos SET cliente_id=$1,socio_id=$2,custodia_id=$3,fecha_desembolso=$4,
    fecha_proximo_pago=$5,tasa_mensual=$6,capital_original=$7,capital_pendiente=$8,estado=$9,observaciones=$10,
    fecha_proximo_pago_heredada=$5,interes_inicial_heredado=$11,calcular_interes_desde=$5,updated_at=now()
    WHERE id=$12 RETURNING *`,
    [
      input.clienteId,
      input.socioId,
      input.custodiaId,
      input.fechaDesembolso,
      input.fechaProximoPago,
      input.tasaMensual,
      capitalOriginal,
      capitalPending,
      state,
      input.observaciones || null,
      pendingInterest,
      loanId,
    ],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "prestamo",
    entidadId: loanId,
    accion: "EDITAR",
    anteriores: { ...loan, intereses: previousInterests.rows },
    nuevos: {
      ...updated.rows[0],
      interesPendiente: pendingInterest,
      ajustesFondos: fundAdjustments,
      motivo: input.motivo,
    },
  });
  return {
    id: loanId,
    estado: state,
    capitalPendiente: capitalPending,
    interesPendiente: pendingInterest,
    fechaProximoPago: input.fechaProximoPago,
    ajustesFondos: fundAdjustments,
  };
}

export async function deleteLoan(
  client: PoolClient,
  loanId: string,
  input: z.infer<typeof deleteLoanInput>,
  userId?: string,
) {
  if (!userId)
    throw new AppError(
      401,
      "Se requiere un usuario autenticado para eliminar el préstamo.",
      "UNAUTHORIZED",
    );
  const loan = await lockedLoan(client, loanId, true);
  if (loan.eliminado_at)
    throw new AppError(
      422,
      "El préstamo ya fue eliminado de la cartera.",
      "LOAN_ALREADY_DELETED",
    );
  const exposure = await currentLoanExposure(client, loan);
  const fundAdjustment = await recordLoanFundAdjustment(client, {
    custodyId: loan.custodia_id,
    partnerId: loan.socio_id,
    variationCents: exposure.cents,
    loanId,
    reasonText: `Eliminación lógica de préstamo: ${input.motivo}`,
    userId,
  });
  const result = await client.query<Loan>(
    `UPDATE prestamos SET eliminado_at=now(),eliminado_por=$1,motivo_eliminacion=$2,estado_antes_eliminacion=estado,updated_at=now() WHERE id=$3 RETURNING *`,
    [userId, input.motivo, loanId],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "prestamo",
    entidadId: loanId,
    accion: "ELIMINAR_LOGICO",
    anteriores: loan,
    nuevos: {
      eliminadoAt: result.rows[0].eliminado_at,
      eliminadoPor: userId,
      motivo: input.motivo,
      estadoAnterior: loan.estado,
      clienteId: loan.cliente_id,
      capitalDevuelto: money(exposure.cents),
      ajusteFondo: fundAdjustment,
    },
  });
  return {
    id: loanId,
    eliminadoAt: result.rows[0].eliminado_at,
    eliminadoPor: userId,
    motivo: input.motivo,
    estadoAnterior: loan.estado,
    capitalDevuelto: money(exposure.cents),
    saldoFondo: fundAdjustment?.saldoPosterior ?? null,
  };
}
export function paymentBreakdown(
  capital: number,
  interests: number,
  payment: number,
) {
  const capitalCents = toCents(capital);
  const interestCents = toCents(interests);
  const paymentCents = toCents(payment);
  if (paymentCents < interestCents)
    throw new AppError(
      422,
      "El pago debe cubrir por completo el interés pendiente.",
      "INSUFFICIENT_INTEREST_PAYMENT",
    );
  if (paymentCents > interestCents + capitalCents)
    throw new AppError(
      422,
      "El pago excede el total adeudado.",
      "EXCESSIVE_PAYMENT",
    );
  const paidCapital = paymentCents - interestCents;
  return {
    interes: money(interestCents),
    capital: money(paidCapital),
    capitalRestante: money(capitalCents - paidCapital),
    totalAdeudado: money(interestCents + capitalCents),
  };
}
export function nextPaymentDateAfterPayment(
  paymentDate: string,
  remainingCapital: number,
  latestInterestDue?: string | Date,
) {
  if (remainingCapital <= 0) return null;
  // pg convierte columnas DATE a objetos Date; conservar el día civil local.
  const due = latestInterestDue instanceof Date
    ? `${latestInterestDue.getFullYear()}-${String(latestInterestDue.getMonth() + 1).padStart(2, "0")}-${String(latestInterestDue.getDate()).padStart(2, "0")}`
    : latestInterestDue;
  // El calendario depende del período de interés cobrado y no del día del pago.
  return due ? addMonth(due) : addMonth(paymentDate);
}

export async function previewLoanPayment(
  client: PoolClient,
  loanId: string,
  paymentDate: string,
  amount?: number,
) {
  let loan = await lockedLoan(client, loanId);
  if (!["ACTIVO", "VENCIDO"].includes(loan.estado))
    throw new AppError(
      422,
      "El préstamo no está disponible para recibir pagos.",
      "INVALID_LOAN_STATE",
    );
  loan = await accrueLoanInterest(client, loan, paymentDate);
  const interests = await pendingInterests(client, loanId);
  const interestTotal = interests.reduce(
    (sum, item) => sum + Number(item.saldo_pendiente),
    0,
  );
  const application =
    amount === undefined
      ? null
      : paymentBreakdown(Number(loan.capital_pendiente), interestTotal, amount);
  const projectedDate = application
    ? nextPaymentDateAfterPayment(
        paymentDate,
        Number(application.capitalRestante),
        Number(application.capital) === 0
          ? interests.at(-1)?.fecha_vencimiento
          : undefined,
      )
    : null;
  return {
    prestamoId: loanId,
    fechaPago: paymentDate,
    capitalPendiente: Number(loan.capital_pendiente),
    interesesPendientes: interestTotal,
    periodosPendientes: interests.length,
    pagoMinimo: interestTotal,
    totalMaximo: interestTotal + Number(loan.capital_pendiente),
    aplicacion: application,
    proximaFecha: projectedDate ?? loan.fecha_proximo_pago,
    estadoActual: loan.estado,
    estadoResultante: application
      ? projectedDate
        ? "ACTIVO"
        : "PAGADO"
      : loan.estado,
  };
}

export async function registerLoanPayment(
  client: PoolClient,
  loanId: string,
  input: z.infer<typeof paymentInput>,
  userId?: string,
) {
  let loan = await lockedLoan(client, loanId);
  if (!["ACTIVO", "VENCIDO"].includes(loan.estado))
    throw new AppError(
      422,
      "El préstamo no está disponible para recibir pagos.",
      "INVALID_LOAN_STATE",
    );
  const previousState = loan.estado;
  const previousDate = loan.fecha_proximo_pago;
  loan = await accrueLoanInterest(client, loan, input.fechaPago);
  const interests = await pendingInterests(client, loanId);
  const interestTotal = interests.reduce(
    (sum, item) => sum + Number(item.saldo_pendiente),
    0,
  );
  const part = paymentBreakdown(
    Number(loan.capital_pendiente),
    interestTotal,
    input.monto,
  );
  const extraCents = toCents(input.montoExtra ?? 0);
  const payment = await client.query<{ id: string }>(
    `INSERT INTO pagos_prestamo (prestamo_id,custodia_id,fecha_pago,monto_total,monto_extra,monto_interes,monto_capital,saldo_capital_anterior,saldo_capital_posterior,created_by,estado_prestamo_anterior,fecha_proximo_pago_anterior) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [
      loanId,
      loan.custodia_id,
      input.fechaPago,
      money(toCents(input.monto)),
      money(extraCents),
      part.interes,
      part.capital,
      money(toCents(Number(loan.capital_pendiente))),
      part.capitalRestante,
      userId ?? null,
      previousState,
      previousDate,
    ],
  );
  for (const interest of interests) {
    await client.query(
      "UPDATE intereses_prestamo SET saldo_pendiente=0 WHERE id=$1",
      [interest.id],
    );
    await client.query(
      "INSERT INTO pagos_intereses_prestamo (pago_prestamo_id,interes_prestamo_id,monto_aplicado) VALUES ($1,$2,$3)",
      [payment.rows[0].id, interest.id, interest.saldo_pendiente],
    );
  }
  const nextDate =
    nextPaymentDateAfterPayment(
      input.fechaPago,
      Number(part.capitalRestante),
      Number(part.capital) === 0
        ? interests.at(-1)?.fecha_vencimiento
        : undefined,
    ) ?? loan.fecha_proximo_pago;
  const state: LoanState =
    Number(part.capitalRestante) === 0 ? "PAGADO" : "ACTIVO";
  await client.query(
    "UPDATE prestamos SET capital_pendiente=$1,fecha_proximo_pago=$2,estado=$3 WHERE id=$4",
    [part.capitalRestante, nextDate, state, loanId],
  );
  const generatedInterest =
    state === "ACTIVO"
      ? await createInterest(
          client,
          {
            ...loan,
            capital_pendiente: part.capitalRestante,
            fecha_proximo_pago: nextDate,
            estado: state,
          },
          nextDate,
          payment.rows[0].id,
        )
      : null;
  const custodyBalance = await lockLoansCustody(
    client,
    loan.custodia_id,
    loan.socio_id,
  );
  const totalReceivedCents = toCents(input.monto) + extraCents;
  const after = money(toCents(custodyBalance) + totalReceivedCents);
  await client.query("UPDATE custodias SET saldo_actual=$1 WHERE id=$2", [
    after,
    loan.custodia_id,
  ]);
  await client.query(
    `INSERT INTO movimientos_custodia (custodia_id,tipo,variacion,saldo_anterior,saldo_posterior,referencia_tipo,referencia_id,created_by) VALUES ($1,'PAGO_PRESTAMO',$2,$3,$4,'PAGO_PRESTAMO',$5,$6)`,
    [
      loan.custodia_id,
      money(totalReceivedCents),
      custodyBalance,
      after,
      payment.rows[0].id,
      userId ?? null,
    ],
  );
  if (Number(part.interes))
    await client.query(
      `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('INGRESO_INTERES',$1,$2,$3,'PAGO_PRESTAMO',$4,'Interés de préstamo')`,
      [input.fechaPago, part.interes, loan.socio_id, payment.rows[0].id],
    );
  if (Number(part.capital))
    await client.query(
      `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('COBRO_CAPITAL',$1,$2,$3,'PAGO_PRESTAMO',$4,'Recuperación de capital')`,
      [input.fechaPago, part.capital, loan.socio_id, payment.rows[0].id],
    );
  if (extraCents > 0)
    await client.query(
      `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('INGRESO_EXTRA_PRESTAMO',$1,$2,$3,'PAGO_PRESTAMO',$4,'Monto extra voluntario de préstamo')`,
      [input.fechaPago, money(extraCents), loan.socio_id, payment.rows[0].id],
    );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "pago_prestamo",
    entidadId: payment.rows[0].id,
    accion: "REGISTRAR",
    nuevos: {
      prestamoId: loanId,
      ...part,
      montoExtra: money(extraCents),
      totalRecibido: money(totalReceivedCents),
      estado: state,
      fechaProximoPago: nextDate,
      interesSiguiente: generatedInterest,
    },
  });
  return {
    id: payment.rows[0].id,
    ...part,
    montoExtra: money(extraCents),
    totalRecibido: money(totalReceivedCents),
    estado: state,
    fechaProximoPago: nextDate,
    saldoFondo: after,
    interesSiguiente: generatedInterest,
  };
}

export async function changeNextPaymentDate(
  client: PoolClient,
  loanId: string,
  input: z.infer<typeof rescheduleInput>,
  userId?: string,
) {
  const loan = await lockedLoan(client, loanId);
  if (!["ACTIVO", "VENCIDO"].includes(loan.estado))
    throw new AppError(
      422,
      "No se puede reprogramar este préstamo.",
      "INVALID_LOAN_STATE",
    );
  if (loan.fecha_desembolso && input.fechaProximoPago < loan.fecha_desembolso)
    throw new AppError(
      422,
      "La nueva fecha no puede ser anterior al desembolso.",
      "INVALID_DATE",
    );
  if (input.fechaProximoPago === loan.fecha_proximo_pago)
    throw new AppError(422, "La fecha nueva debe ser diferente.", "NO_CHANGES");
  try {
    await client.query(
      `UPDATE intereses_prestamo SET fecha_vencimiento=$1 WHERE prestamo_id=$2 AND fecha_vencimiento=$3 AND fecha_vencimiento>CURRENT_DATE AND saldo_pendiente>0 AND cancelado_at IS NULL`,
      [input.fechaProximoPago, loanId, loan.fecha_proximo_pago],
    );
  } catch (error) {
    if ((error as { code?: string }).code === "23505")
      throw new AppError(
        409,
        "Ya existe un período de interés en la fecha indicada.",
        "DUPLICATE_INTEREST_DATE",
      );
    throw error;
  }
  const state: LoanState =
    loan.estado === "VENCIDO"
      ? "VENCIDO"
      : input.fechaProximoPago <= new Date().toISOString().slice(0, 10)
        ? "VENCIDO"
        : "ACTIVO";
  await client.query(
    "UPDATE prestamos SET fecha_proximo_pago=$1,estado=$2 WHERE id=$3",
    [input.fechaProximoPago, state, loanId],
  );
  const record = await client.query<{ id: string }>(
    "INSERT INTO reprogramaciones_prestamo (prestamo_id,fecha_anterior,fecha_nueva,motivo,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
    [
      loanId,
      loan.fecha_proximo_pago,
      input.fechaProximoPago,
      input.motivo,
      userId ?? null,
    ],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "prestamo",
    entidadId: loanId,
    accion: "REPROGRAMAR",
    anteriores: {
      fechaProximoPago: loan.fecha_proximo_pago,
      estado: loan.estado,
    },
    nuevos: {
      fechaProximoPago: input.fechaProximoPago,
      estado: state,
      motivo: input.motivo,
      reprogramacionId: record.rows[0].id,
    },
  });
  return {
    id: loanId,
    fechaProximoPago: input.fechaProximoPago,
    estado: state,
  };
}
async function cancelInterests(
  client: PoolClient,
  loanId: string,
  reasonText: string,
  userId?: string,
) {
  const pending = await client.query<{ saldo_pendiente: string }>(
    "SELECT saldo_pendiente FROM intereses_prestamo WHERE prestamo_id=$1 AND saldo_pendiente>0 AND cancelado_at IS NULL FOR UPDATE",
    [loanId],
  );
  const total = pending.rows.reduce(
    (sum, item) => sum + Number(item.saldo_pendiente),
    0,
  );
  await client.query(
    "UPDATE intereses_prestamo SET saldo_pendiente=0,cancelado_at=now(),motivo_cancelacion=$2,cancelado_por=$3 WHERE prestamo_id=$1 AND saldo_pendiente>0 AND cancelado_at IS NULL",
    [loanId, reasonText, userId ?? null],
  );
  return total;
}

export async function declareBadDebt(
  client: PoolClient,
  loanId: string,
  input: z.infer<typeof badDebtInput>,
  userId?: string,
) {
  let loan = await lockedLoan(client, loanId);
  if (!["ACTIVO", "VENCIDO"].includes(loan.estado))
    throw new AppError(
      422,
      "Solo un préstamo activo o vencido puede declararse incobrable.",
      "INVALID_LOAN_STATE",
    );
  loan = await accrueLoanInterest(client, loan, input.fecha);
  const cancelled = await cancelInterests(
    client,
    loanId,
    `Incobrable: ${input.motivo}`,
    userId,
  );
  const capital = money(toCents(Number(loan.capital_pendiente)));
  const record = await client.query<{ id: string }>(
    `INSERT INTO prestamos_incobrables (prestamo_id,fecha_declaracion,capital_declarado,intereses_cancelados,saldo_pendiente,motivo,created_by) VALUES ($1,$2,$3,$4,$3,$5,$6) RETURNING id`,
    [
      loanId,
      input.fecha,
      capital,
      money(toCents(cancelled)),
      input.motivo,
      userId ?? null,
    ],
  );
  await client.query(`UPDATE prestamos SET estado='INCOBRABLE' WHERE id=$1`, [
    loanId,
  ]);
  await client.query(
    `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('PERDIDA_PRESTAMO',$1,$2,$3,'INCOBRABLE',$4,$5)`,
    [input.fecha, capital, loan.socio_id, record.rows[0].id, input.motivo],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "prestamo",
    entidadId: loanId,
    accion: "DECLARAR_INCOBRABLE",
    anteriores: loan,
    nuevos: {
      estado: "INCOBRABLE",
      capitalDeclarado: capital,
      interesesCancelados: money(toCents(cancelled)),
      motivo: input.motivo,
    },
  });
  return {
    id: loanId,
    incobrableId: record.rows[0].id,
    estado: "INCOBRABLE",
    capitalIncobrable: capital,
    interesesCancelados: money(toCents(cancelled)),
  };
}

export async function registerBadDebtRecovery(
  client: PoolClient,
  loanId: string,
  input: z.infer<typeof recoveryInput>,
  userId?: string,
) {
  const loan = await lockedLoan(client, loanId);
  if (loan.estado !== "INCOBRABLE")
    throw new AppError(
      422,
      "Solo un préstamo incobrable admite recuperaciones.",
      "INVALID_LOAN_STATE",
    );
  const record = await client.query<{ id: string; saldo_pendiente: string }>(
    "SELECT id,saldo_pendiente FROM prestamos_incobrables WHERE prestamo_id=$1 FOR UPDATE",
    [loanId],
  );
  const beforeBad = Number(record.rows[0]?.saldo_pendiente ?? 0);
  const amountCents = toCents(input.monto);
  if (!record.rows[0] || amountCents > toCents(beforeBad))
    throw new AppError(
      422,
      "La recuperación excede el saldo incobrable pendiente.",
      "EXCESSIVE_RECOVERY",
    );
  const afterBad = money(toCents(beforeBad) - amountCents);
  const custodyBefore = await lockLoansCustody(
    client,
    loan.custodia_id,
    loan.socio_id,
  );
  const custodyAfter = money(toCents(custodyBefore) + amountCents);
  const recovery = await client.query<{ id: string }>(
    `INSERT INTO recuperaciones_incobrables (incobrable_id,prestamo_id,custodia_id,fecha,monto,saldo_anterior,saldo_posterior,observaciones,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      record.rows[0].id,
      loanId,
      loan.custodia_id,
      input.fecha,
      money(amountCents),
      money(toCents(beforeBad)),
      afterBad,
      input.observaciones || null,
      userId ?? null,
    ],
  );
  const state: LoanState = Number(afterBad) === 0 ? "RECUPERADO" : "INCOBRABLE";
  await client.query(
    "UPDATE prestamos_incobrables SET saldo_pendiente=$1 WHERE id=$2",
    [afterBad, record.rows[0].id],
  );
  await client.query("UPDATE prestamos SET estado=$1 WHERE id=$2", [
    state,
    loanId,
  ]);
  await client.query("UPDATE custodias SET saldo_actual=$1 WHERE id=$2", [
    custodyAfter,
    loan.custodia_id,
  ]);
  await client.query(
    `INSERT INTO movimientos_custodia (custodia_id,tipo,variacion,saldo_anterior,saldo_posterior,referencia_tipo,referencia_id,created_by) VALUES ($1,'RECUPERACION_INCOBRABLE',$2,$3,$4,'RECUPERACION_INCOBRABLE',$5,$6)`,
    [
      loan.custodia_id,
      money(amountCents),
      custodyBefore,
      custodyAfter,
      recovery.rows[0].id,
      userId ?? null,
    ],
  );
  await client.query(
    `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('RECUPERACION_INCOBRABLE',$1,$2,$3,'RECUPERACION_INCOBRABLE',$4,$5)`,
    [
      input.fecha,
      money(amountCents),
      loan.socio_id,
      recovery.rows[0].id,
      input.observaciones || "Recuperación de préstamo incobrable",
    ],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "recuperacion_incobrable",
    entidadId: recovery.rows[0].id,
    accion: "REGISTRAR",
    nuevos: {
      prestamoId: loanId,
      monto: money(amountCents),
      saldoPendiente: afterBad,
      estado: state,
    },
  });
  return {
    id: recovery.rows[0].id,
    prestamoId: loanId,
    saldoIncobrable: afterBad,
    saldoFondo: custodyAfter,
    estado: state,
  };
}

export async function reverseBadDebtRecovery(
  client: PoolClient,
  loanId: string,
  recoveryId: string,
  input: z.infer<typeof reversalInput>,
  userId?: string,
) {
  const loan = await lockedLoan(client, loanId);
  if (!["INCOBRABLE", "RECUPERADO"].includes(loan.estado))
    throw new AppError(
      422,
      "El préstamo no admite reversión de recuperación.",
      "INVALID_LOAN_STATE",
    );
  const result = await client.query<{
    id: string;
    monto: string;
    custodia_id: string;
    fecha: string;
    revertido_at: string | null;
  }>(
    `SELECT id,monto,custodia_id,fecha,revertido_at FROM recuperaciones_incobrables WHERE id=$1 AND prestamo_id=$2 FOR UPDATE`,
    [recoveryId, loanId],
  );
  const recovery = result.rows[0];
  if (!recovery || recovery.revertido_at)
    throw new AppError(
      422,
      "La recuperación no existe o ya fue revertida.",
      "INVALID_RECOVERY",
    );
  const later = await client.query(
    `SELECT id FROM recuperaciones_incobrables WHERE prestamo_id=$1 AND revertido_at IS NULL AND created_at>(SELECT created_at FROM recuperaciones_incobrables WHERE id=$2) LIMIT 1`,
    [loanId, recoveryId],
  );
  if (later.rows[0])
    throw new AppError(
      422,
      "Primero debe revertirse la recuperación más reciente.",
      "REVERSE_ORDER_REQUIRED",
    );
  const bad = await client.query<{ id: string; saldo_pendiente: string }>(
    "SELECT id,saldo_pendiente FROM prestamos_incobrables WHERE prestamo_id=$1 FOR UPDATE",
    [loanId],
  );
  const custody = await lockLoansCustody(
    client,
    recovery.custodia_id,
    loan.socio_id,
  );
  const amountCents = toCents(Number(recovery.monto));
  const badAfter = money(
    toCents(Number(bad.rows[0].saldo_pendiente)) + amountCents,
  );
  const custodyAfter = money(toCents(custody) - amountCents);
  await client.query(
    "UPDATE recuperaciones_incobrables SET revertido_at=now(),motivo_reversion=$1,revertido_por=$2 WHERE id=$3",
    [input.motivo, userId ?? null, recoveryId],
  );
  await client.query(
    "UPDATE prestamos_incobrables SET saldo_pendiente=$1 WHERE id=$2",
    [badAfter, bad.rows[0].id],
  );
  await client.query(`UPDATE prestamos SET estado='INCOBRABLE' WHERE id=$1`, [
    loanId,
  ]);
  await client.query("UPDATE custodias SET saldo_actual=$1 WHERE id=$2", [
    custodyAfter,
    recovery.custodia_id,
  ]);
  await client.query(
    `INSERT INTO movimientos_custodia (custodia_id,tipo,variacion,saldo_anterior,saldo_posterior,referencia_tipo,referencia_id,created_by) VALUES ($1,'REVERSO',$2,$3,$4,'REVERSO_RECUPERACION',$5,$6)`,
    [
      recovery.custodia_id,
      money(-amountCents),
      custody,
      custodyAfter,
      recoveryId,
      userId ?? null,
    ],
  );
  await client.query(
    `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('REVERSO',$1,$2,$3,'RECUPERACION_INCOBRABLE',$4,$5)`,
    [
      recovery.fecha,
      money(amountCents),
      loan.socio_id,
      recoveryId,
      input.motivo,
    ],
  );
  const reversal = await client.query<{ id: string }>(
    `INSERT INTO reversiones_operacion (operacion_original_tipo,operacion_original_id,operacion_reverso_tipo,operacion_reverso_id,motivo,created_by) VALUES ('RECUPERACION_INCOBRABLE',$1,'REVERSO_RECUPERACION',$1,$2,$3) RETURNING id`,
    [recoveryId, input.motivo, userId ?? null],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "recuperacion_incobrable",
    entidadId: recoveryId,
    accion: "REVERTIR",
    anteriores: recovery,
    nuevos: {
      reversionId: reversal.rows[0].id,
      saldoIncobrable: badAfter,
      saldoFondo: custodyAfter,
      motivo: input.motivo,
    },
  });
  return {
    id: recoveryId,
    prestamoId: loanId,
    estado: "INCOBRABLE",
    saldoIncobrable: badAfter,
    saldoFondo: custodyAfter,
  };
}

export async function cancelLoan(
  client: PoolClient,
  loanId: string,
  input: z.infer<typeof badDebtInput>,
  userId?: string,
) {
  const loan = await lockedLoan(client, loanId);
  if (!["ACTIVO", "VENCIDO"].includes(loan.estado))
    throw new AppError(
      422,
      "Este préstamo no puede anularse.",
      "INVALID_LOAN_STATE",
    );
  const payments = await client.query(
    `SELECT id FROM pagos_prestamo WHERE prestamo_id=$1 AND revertido_at IS NULL LIMIT 1`,
    [loanId],
  );
  if (payments.rows[0])
    throw new AppError(
      422,
      "Primero deben revertirse todos los pagos vigentes.",
      "ACTIVE_PAYMENTS_EXIST",
    );
  const capitalCents = toCents(Number(loan.capital_pendiente));
  const custodyBefore = await lockLoansCustody(
    client,
    loan.custodia_id,
    loan.socio_id,
  );
  const custodyAfter = money(toCents(custodyBefore) + capitalCents);
  const cancelled = await cancelInterests(
    client,
    loanId,
    `Anulación: ${input.motivo}`,
    userId,
  );
  const record = await client.query<{ id: string }>(
    "INSERT INTO anulaciones_prestamo (prestamo_id,fecha,capital_devuelto,intereses_cancelados,motivo,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
    [
      loanId,
      input.fecha,
      money(capitalCents),
      money(toCents(cancelled)),
      input.motivo,
      userId ?? null,
    ],
  );
  await client.query(`UPDATE prestamos SET estado='ANULADO' WHERE id=$1`, [
    loanId,
  ]);
  await client.query("UPDATE custodias SET saldo_actual=$1 WHERE id=$2", [
    custodyAfter,
    loan.custodia_id,
  ]);
  await client.query(
    `INSERT INTO movimientos_custodia (custodia_id,tipo,variacion,saldo_anterior,saldo_posterior,referencia_tipo,referencia_id,created_by) VALUES ($1,'REVERSO',$2,$3,$4,'ANULACION_PRESTAMO',$5,$6)`,
    [
      loan.custodia_id,
      money(capitalCents),
      custodyBefore,
      custodyAfter,
      record.rows[0].id,
      userId ?? null,
    ],
  );
  await client.query(
    `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) VALUES ('REVERSO',$1,$2,$3,'PRESTAMO',$4,$5)`,
    [input.fecha, money(capitalCents), loan.socio_id, loanId, input.motivo],
  );
  await client.query(
    `INSERT INTO reversiones_operacion (operacion_original_tipo,operacion_original_id,operacion_reverso_tipo,operacion_reverso_id,motivo,created_by) VALUES ('PRESTAMO',$1,'ANULACION_PRESTAMO',$2,$3,$4)`,
    [loanId, record.rows[0].id, input.motivo, userId ?? null],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "prestamo",
    entidadId: loanId,
    accion: "ANULAR",
    anteriores: loan,
    nuevos: {
      estado: "ANULADO",
      capitalDevuelto: money(capitalCents),
      motivo: input.motivo,
    },
  });
  return {
    id: loanId,
    estado: "ANULADO",
    capitalDevuelto: money(capitalCents),
    saldoFondo: custodyAfter,
  };
}

export async function reverseLoanPayment(
  client: PoolClient,
  loanId: string,
  paymentId: string,
  input: z.infer<typeof reversalInput>,
  userId?: string,
) {
  const loan = await lockedLoan(client, loanId);
  if (["INCOBRABLE", "RECUPERADO", "ANULADO"].includes(loan.estado))
    throw new AppError(
      422,
      "El préstamo no admite reversión de pagos.",
      "INVALID_LOAN_STATE",
    );
  const result = await client.query<{
    id: string;
    monto_total: string;
    monto_extra: string;
    monto_capital: string;
    fecha_pago: string;
    estado_prestamo_anterior: LoanState | null;
    fecha_proximo_pago_anterior: string | null;
    revertido_at: string | null;
  }>(
    `SELECT id,monto_total,monto_capital,fecha_pago,estado_prestamo_anterior,fecha_proximo_pago_anterior,revertido_at,monto_extra FROM pagos_prestamo WHERE id=$1 AND prestamo_id=$2 FOR UPDATE`,
    [paymentId, loanId],
  );
  const payment = result.rows[0];
  if (!payment || payment.revertido_at)
    throw new AppError(
      422,
      "El pago no existe o ya fue revertido.",
      "INVALID_PAYMENT",
    );
  const later = await client.query(
    `SELECT id FROM pagos_prestamo WHERE prestamo_id=$1 AND revertido_at IS NULL AND created_at>(SELECT created_at FROM pagos_prestamo WHERE id=$2) LIMIT 1`,
    [loanId, paymentId],
  );
  if (later.rows[0])
    throw new AppError(
      422,
      "Solo puede revertirse el último pago vigente.",
      "REVERSE_ORDER_REQUIRED",
    );
  const custodyBefore = await lockLoansCustody(
    client,
    loan.custodia_id,
    loan.socio_id,
  );
  const totalCents = toCents(Number(payment.monto_total)) + toCents(Number(payment.monto_extra ?? 0));
  const custodyAfter = money(toCents(custodyBefore) - totalCents);
  const allocations = await client.query<{
    interes_prestamo_id: string;
    monto_aplicado: string;
  }>(
    "SELECT interes_prestamo_id,monto_aplicado FROM pagos_intereses_prestamo WHERE pago_prestamo_id=$1 FOR UPDATE",
    [paymentId],
  );
  for (const allocation of allocations.rows)
    await client.query(
      "UPDATE intereses_prestamo SET saldo_pendiente=saldo_pendiente+$1 WHERE id=$2",
      [allocation.monto_aplicado, allocation.interes_prestamo_id],
    );
  const futureInterests = await client.query<{
    id: string;
    fecha_vencimiento: string;
    capital_base: string;
    monto_interes: string;
    saldo_pendiente: string;
  }>(
    "SELECT id,fecha_vencimiento,capital_base,monto_interes,saldo_pendiente FROM intereses_prestamo WHERE generado_por_pago_id=$1 AND cancelado_at IS NULL FOR UPDATE",
    [paymentId],
  );
  for (const interest of futureInterests.rows)
    await client.query(
      `UPDATE intereses_prestamo SET saldo_pendiente=0,cancelado_at=now(),motivo_cancelacion=$1,cancelado_por=$2,cancelado_por_reversion_pago_id=$3 WHERE id=$4`,
      [
        `Reversión de pago: ${input.motivo}`,
        userId ?? null,
        paymentId,
        interest.id,
      ],
    );
  const restoredCapital = money(
    toCents(Number(loan.capital_pendiente)) +
      toCents(Number(payment.monto_capital)),
  );
  const restoredDate =
    payment.fecha_proximo_pago_anterior ?? loan.fecha_proximo_pago;
  const restoredState =
    payment.estado_prestamo_anterior ??
    (restoredDate <= new Date().toISOString().slice(0, 10)
      ? "VENCIDO"
      : "ACTIVO");
  await client.query(
    "UPDATE pagos_prestamo SET revertido_at=now(),motivo_reversion=$1,revertido_por=$2 WHERE id=$3",
    [input.motivo, userId ?? null, paymentId],
  );
  await client.query(
    "UPDATE prestamos SET capital_pendiente=$1,fecha_proximo_pago=$2,estado=$3 WHERE id=$4",
    [restoredCapital, restoredDate, restoredState, loanId],
  );
  await client.query("UPDATE custodias SET saldo_actual=$1 WHERE id=$2", [
    custodyAfter,
    loan.custodia_id,
  ]);
  await client.query(
    `INSERT INTO movimientos_custodia (custodia_id,tipo,variacion,saldo_anterior,saldo_posterior,referencia_tipo,referencia_id,created_by) VALUES ($1,'REVERSO',$2,$3,$4,'REVERSO_PAGO_PRESTAMO',$5,$6)`,
    [
      loan.custodia_id,
      money(-totalCents),
      custodyBefore,
      custodyAfter,
      paymentId,
      userId ?? null,
    ],
  );
  await client.query(
    `INSERT INTO movimientos_financieros (tipo,fecha,monto,socio_id,referencia_tipo,referencia_id,descripcion) SELECT 'REVERSO',fecha,monto,socio_id,'PAGO_PRESTAMO',referencia_id,$2 FROM movimientos_financieros WHERE referencia_tipo='PAGO_PRESTAMO' AND referencia_id=$1 AND tipo IN ('INGRESO_INTERES','COBRO_CAPITAL','INGRESO_EXTRA_PRESTAMO')`,
    [paymentId, input.motivo],
  );
  const reversal = await client.query<{ id: string }>(
    `INSERT INTO reversiones_operacion (operacion_original_tipo,operacion_original_id,operacion_reverso_tipo,operacion_reverso_id,motivo,created_by) VALUES ('PAGO_PRESTAMO',$1,'REVERSO_PAGO_PRESTAMO',$1,$2,$3) RETURNING id`,
    [paymentId, input.motivo, userId ?? null],
  );
  await writeAudit(client, {
    usuarioId: userId,
    entidadTipo: "pago_prestamo",
    entidadId: paymentId,
    accion: "REVERTIR",
    anteriores: {
      ...payment,
      capitalPrestamo: loan.capital_pendiente,
      fechaPrestamo: loan.fecha_proximo_pago,
      estadoPrestamo: loan.estado,
      saldoFondo: custodyBefore,
    },
    nuevos: {
      prestamoId: loanId,
      reversionId: reversal.rows[0].id,
      interesesRestaurados: allocations.rows,
      interesFuturoCancelado: futureInterests.rows,
      capitalPendiente: restoredCapital,
      estado: restoredState,
      fechaProximoPago: restoredDate,
      saldoFondo: custodyAfter,
      motivo: input.motivo,
    },
  });
  return {
    id: paymentId,
    prestamoId: loanId,
    capitalPendiente: restoredCapital,
    estado: restoredState,
    fechaProximoPago: restoredDate,
    saldoFondo: custodyAfter,
    interesesRestaurados: allocations.rows,
    interesesFuturosCancelados: futureInterests.rows,
  };
}

export const loanListSql = `SELECT p.*,c.nombre AS cliente,c.activo AS cliente_activo,s.nombre AS socio,cu.actividad AS fondo_actividad,cu.saldo_actual AS fondo_saldo,ue.nombre AS eliminado_por_nombre,COALESCE(i.intereses_pendientes,0)::numeric AS intereses_pendientes,COALESCE(i.periodos_pendientes,0)::integer AS periodos_pendientes,(CASE WHEN p.estado IN ('INCOBRABLE','RECUPERADO') THEN COALESCE(b.saldo_pendiente,0) ELSE p.capital_pendiente+COALESCE(i.intereses_pendientes,0) END)::numeric AS total_adeudado,b.capital_declarado AS capital_incobrable,b.saldo_pendiente AS saldo_incobrable,b.fecha_declaracion AS fecha_incobrable,b.motivo AS motivo_incobrable,(p.eliminado_at IS NULL) AS edicion_habilitada FROM prestamos p JOIN clientes c ON c.id=p.cliente_id JOIN socios s ON s.id=p.socio_id JOIN custodias cu ON cu.id=p.custodia_id LEFT JOIN usuarios ue ON ue.id=p.eliminado_por LEFT JOIN (SELECT prestamo_id,sum(saldo_pendiente) AS intereses_pendientes,count(*) FILTER (WHERE saldo_pendiente>0) AS periodos_pendientes FROM intereses_prestamo WHERE cancelado_at IS NULL GROUP BY prestamo_id)i ON i.prestamo_id=p.id LEFT JOIN prestamos_incobrables b ON b.prestamo_id=p.id`;
export async function getLoanDetail(client: PoolClient, loanId: string) {
  const loan = await client.query(`${loanListSql} WHERE p.id=$1`, [loanId]);
  if (!loan.rows[0])
    throw new AppError(404, "Préstamo no encontrado.", "NOT_FOUND");
  const [interests, payments, schedules, recoveries, cancellation, audit] =
    await Promise.all([
      client.query(
        "SELECT * FROM intereses_prestamo WHERE prestamo_id=$1 ORDER BY fecha_vencimiento",
        [loanId],
      ),
      client.query(
        `SELECT pp.*,COALESCE(json_agg(json_build_object('interesId',pip.interes_prestamo_id,'monto',pip.monto_aplicado)) FILTER (WHERE pip.interes_prestamo_id IS NOT NULL),'[]') AS intereses_aplicados FROM pagos_prestamo pp LEFT JOIN pagos_intereses_prestamo pip ON pip.pago_prestamo_id=pp.id WHERE pp.prestamo_id=$1 GROUP BY pp.id ORDER BY pp.fecha_pago DESC,pp.created_at DESC`,
        [loanId],
      ),
      client.query(
        "SELECT * FROM reprogramaciones_prestamo WHERE prestamo_id=$1 ORDER BY created_at DESC",
        [loanId],
      ),
      client.query(
        "SELECT * FROM recuperaciones_incobrables WHERE prestamo_id=$1 ORDER BY fecha DESC,created_at DESC",
        [loanId],
      ),
      client.query("SELECT * FROM anulaciones_prestamo WHERE prestamo_id=$1", [
        loanId,
      ]),
      client.query(
        `SELECT a.*,u.nombre AS usuario_nombre FROM auditoria_sistema a LEFT JOIN usuarios u ON u.id=a.usuario_id WHERE (a.entidad_tipo='prestamo' AND a.entidad_id=$1) OR (a.entidad_tipo IN ('pago_prestamo','recuperacion_incobrable') AND a.datos_nuevos->>'prestamoId'=$1::text) ORDER BY a.created_at DESC`,
        [loanId],
      ),
    ]);
  return {
    prestamo: loan.rows[0],
    intereses: interests.rows,
    pagos: payments.rows,
    reprogramaciones: schedules.rows,
    recuperaciones: recoveries.rows,
    anulacion: cancellation.rows[0] ?? null,
    auditoria: audit.rows,
  };
}
