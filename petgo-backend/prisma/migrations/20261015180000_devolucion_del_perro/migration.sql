-- La devolución del perro: la prueba del final del servicio.
--
-- Aditiva: un tipo nuevo y cinco columnas, todas nulables. Las solicitudes que
-- ya existen quedan sin devolución registrada, que es exactamente lo que
-- ocurrió — se cerraron con un botón, antes de que hubiera nada que registrar.

CREATE TYPE "ReceptorDevolucion" AS ENUM ('dueno', 'autorizado', 'otro');

ALTER TABLE "requests"
  ADD COLUMN "devolucion_foto_url" TEXT,
  ADD COLUMN "devolucion_receptor" "ReceptorDevolucion",
  ADD COLUMN "devolucion_nombre_receptor" TEXT,
  ADD COLUMN "devolucion_comentario" TEXT,
  ADD COLUMN "devolucion_en" TIMESTAMP(3);
