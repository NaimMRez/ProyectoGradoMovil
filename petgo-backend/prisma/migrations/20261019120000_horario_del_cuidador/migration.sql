-- El horario semanal del cuidador, y la segunda puerta de entrada al servicio.
--
-- Todo es aditivo: un valor nuevo de enum y una tabla nueva. Ninguna fila
-- existente cambia, ninguna consulta de hoy se entera. `ADD VALUE` dentro de
-- una transacción es legal desde Postgres 12 siempre que el valor nuevo no se
-- **use** en la misma transacción, y aquí no se inserta ninguna fila con él.

-- La reserva dirigida: el dueño le pidió el paseo a un cuidador concreto y
-- falta su respuesta. Va BEFORE 'aceptada' para que el orden del enum siga el
-- orden del flujo — importa porque hay consultas que ordenan por estado.
ALTER TYPE "EstadoServicio" ADD VALUE 'propuesta' BEFORE 'aceptada';

-- Al cuidador cuando le piden un hueco; al dueño cuando se lo rechazan.
ALTER TYPE "TipoNotificacion" ADD VALUE 'propuesta';
ALTER TYPE "TipoNotificacion" ADD VALUE 'rechazada';

-- La plantilla semanal. Se repite cada semana: el cuidador declara "los martes
-- de 08:00 a 12:00" una vez y vale para todos los martes.
CREATE TABLE "carer_schedules" (
  "id"         TEXT NOT NULL,
  "carer_id"   TEXT NOT NULL,

  -- 0 = domingo … 6 = sábado, la convención de Date.getDay() que ya usan los
  -- DIAS_CORTOS de los dos lados.
  "dia_semana" INTEGER NOT NULL,

  -- Minutos desde la medianoche en hora de La Paz. 480 son las 08:00.
  -- `hasta_min` es exclusivo y siempre mayor: los tramos que cruzarían la
  -- medianoche se parten en dos al guardarse.
  "desde_min"  INTEGER NOT NULL,
  "hasta_min"  INTEGER NOT NULL,

  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "carer_schedules_pkey" PRIMARY KEY ("id")
);

-- Las tres cosas que no pueden pasar, dichas en la base y no sólo en el
-- servicio: un día que no existe, un tramo invertido o vacío, y una hora fuera
-- del día. Son barreras, no la validación de verdad —ésa da mensajes en
-- español— pero impiden que un error de código deje la tabla sin sentido.
ALTER TABLE "carer_schedules"
  ADD CONSTRAINT "carer_schedules_dia_valido"
  CHECK ("dia_semana" >= 0 AND "dia_semana" <= 6);

ALTER TABLE "carer_schedules"
  ADD CONSTRAINT "carer_schedules_tramo_valido"
  CHECK ("desde_min" >= 0 AND "hasta_min" > "desde_min" AND "hasta_min" <= 1440);

-- Dos tramos del mismo día no arrancan a la misma hora. Los solapes de verdad
-- los impide el servicio, que une los tramos que se tocan antes de guardar.
CREATE UNIQUE INDEX "carer_schedules_carer_id_dia_semana_desde_min_key"
  ON "carer_schedules" ("carer_id", "dia_semana", "desde_min");

CREATE INDEX "carer_schedules_carer_id_idx" ON "carer_schedules" ("carer_id");

ALTER TABLE "carer_schedules"
  ADD CONSTRAINT "carer_schedules_carer_id_fkey"
  FOREIGN KEY ("carer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
