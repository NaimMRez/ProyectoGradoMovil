-- La calificación del cuidador: lo que el dueño opina de un paseo ya cerrado.
--
-- Todo aditivo. Una tabla nueva, dos columnas con valor por defecto y un valor
-- más en un enum que ya existe: ninguna fila existente cambia y ninguna
-- consulta de hoy se entera.
--
-- Hasta aquí la única reputación de un cuidador era `paseos_completados`, y el
-- esquema lo decía explícitamente: «no hay calificaciones». Lo pidió el tutor,
-- así que ahora las hay — y conviven, porque cuántos paseos lleva y qué tal los
-- hizo son dos preguntas distintas.

CREATE TABLE "ratings" (
  "id"          TEXT NOT NULL,
  "request_id"  TEXT NOT NULL,

  -- Redundantes contra `requests`, y a propósito: `carer_id` es la columna por
  -- la que se lee la reputación de un cuidador, y resolverla por la solicitud
  -- en cada lectura sería un `join` para llegar al mismo sitio.
  "carer_id"    TEXT NOT NULL,
  "owner_id"    TEXT NOT NULL,

  "estrellas"   INTEGER NOT NULL,

  -- Opcional: exigir un comentario convertiría la calificación en un trámite.
  "comentario"  TEXT,

  "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ratings_pkey" PRIMARY KEY ("id")
);

-- Una calificación por servicio. Es lo que impide que un dueño vote dos veces
-- el mismo paseo, y lo impide en la base: una comprobación en el servicio se
-- puede saltar con dos peticiones a la vez.
CREATE UNIQUE INDEX "ratings_request_id_key" ON "ratings" ("request_id");

-- Por donde se consulta el perfil de un cuidador.
CREATE INDEX "ratings_carer_id_idx" ON "ratings" ("carer_id");

-- El rango de la escala, dicho donde no se puede incumplir por un descuido de
-- código. De él cuelga el promedio: con una fila de 7 estrellas el promedio
-- seguiría calculándose, sólo que mal.
ALTER TABLE "ratings"
  ADD CONSTRAINT "ratings_estrellas_rango" CHECK ("estrellas" BETWEEN 1 AND 5);

ALTER TABLE "ratings"
  ADD CONSTRAINT "ratings_request_id_fkey"
  FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ratings"
  ADD CONSTRAINT "ratings_carer_id_fkey"
  FOREIGN KEY ("carer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ratings"
  ADD CONSTRAINT "ratings_owner_id_fkey"
  FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- El resumen de la reputación, desnormalizado sobre el usuario.
--
-- Es una excepción al criterio del resto del modelo, y se toma por lo mismo
-- que `paseos_completados`: la nota aparece en todas las pantallas que ya
-- muestran un usuario, y calcularla al leer le colgaría una agregación a cada
-- una de esas consultas. La fuente de verdad sigue siendo `ratings`; esto se
-- mantiene en la misma transacción que inserta la fila, y que los dos
-- concuerden lo comprueba `pruebas/humo.mts` recontando contra estas columnas.
ALTER TABLE "users"
  ADD COLUMN "calificacion_suma"   INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "calificacion_conteo" INTEGER NOT NULL DEFAULT 0;

-- El aviso al cuidador de que ya lo calificaron. Sin acción: no hay nada que
-- responder, y darle un botón para contestar volvería la nota una discusión.
--
-- Va al final y nada lo usa en esta misma transacción, que es la condición
-- para que PostgreSQL admita añadir un valor a un enum dentro de una.
ALTER TYPE "TipoNotificacion" ADD VALUE 'calificacion';
