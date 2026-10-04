-- El hilo de chat pasa a ser el interés, no la solicitud.
--
-- Antes un mensaje colgaba de `requests`, y eso ataba la conversación a que la
-- solicitud ya tuviera cuidador asignado: hasta que el dueño elegía a alguien
-- no existía hilo, y si tres cuidadores se ofrecían a la misma solicitud, los
-- tres habrían escrito en el mismo sitio. Colgándolo de `interests` —que ya es
-- la pareja (solicitud, cuidador)— el hilo nace cuando el cuidador se ofrece y
-- cada uno tiene el suyo.
--
-- La columna entra como NOT NULL sin relleno porque esta migración se aplica
-- sobre una base recién creada. Si alguna vez hubiera que aplicarla sobre datos
-- vivos, el relleno es directo: cada mensaje va al interés de su solicitud y su
-- cuidador asignado.

ALTER TABLE "messages" DROP CONSTRAINT "messages_request_id_fkey";
DROP INDEX "messages_request_id_created_at_idx";
ALTER TABLE "messages" DROP COLUMN "request_id";
ALTER TABLE "messages" ADD COLUMN "interest_id" TEXT NOT NULL;

CREATE INDEX "messages_interest_id_created_at_idx" ON "messages"("interest_id", "created_at");

ALTER TABLE "messages" ADD CONSTRAINT "messages_interest_id_fkey"
  FOREIGN KEY ("interest_id") REFERENCES "interests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Una notificación puede hablar de un interés concreto.
--
-- Es lo que permite que la bandeja ponga "Aceptar" y "Ver" en el bloque de
-- cada interesado. Sin esta columna, una notificación de interés sólo sabía de
-- qué solicitud hablaba, así que los dos botones acababan en la misma lista.

ALTER TABLE "notifications" ADD COLUMN "interest_id" TEXT;

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_interest_id_fkey"
  FOREIGN KEY ("interest_id") REFERENCES "interests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
