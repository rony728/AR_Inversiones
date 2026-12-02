-- MEJ-008: reservas de utilidad para reinversión, independientes de distribuciones.
BEGIN;

ALTER TYPE tipo_movimiento_financiero ADD VALUE IF NOT EXISTS 'REINVERSION_UTILIDAD';

CREATE TABLE IF NOT EXISTS reinversiones_utilidades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha date NOT NULL,
  rubro actividad_custodia NOT NULL,
  monto numeric(14,2) NOT NULL CHECK (monto > 0),
  clave_idempotencia uuid NOT NULL UNIQUE,
  observaciones text,
  created_by uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reinversiones_observaciones_max CHECK (observaciones IS NULL OR char_length(observaciones) <= 2000)
);

CREATE INDEX IF NOT EXISTS reinversiones_utilidades_rubro_fecha_idx
  ON reinversiones_utilidades(rubro, fecha);

COMMIT;
