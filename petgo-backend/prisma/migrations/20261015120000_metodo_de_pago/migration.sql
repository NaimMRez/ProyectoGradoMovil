-- Cómo se paga el paseo.
--
-- Aditiva: un tipo nuevo y una columna con valor por defecto, así que las
-- solicitudes que ya existen quedan en `efectivo` sin tocar ninguna fila a
-- mano. Es la lectura correcta de los datos viejos: hasta ahora la pantalla de
-- publicar decía que el pago se entregaba en efectivo al cuidador.

CREATE TYPE "MetodoPago" AS ENUM ('efectivo', 'qr');

ALTER TABLE "requests"
  ADD COLUMN "metodo_pago" "MetodoPago" NOT NULL DEFAULT 'efectivo';
