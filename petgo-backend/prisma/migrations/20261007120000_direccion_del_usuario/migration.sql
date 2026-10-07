-- La dirección de referencia de la ubicación guardada del usuario.
--
-- `lat` y `lng` ya existían desde la primera migración y estaban sin usar.
-- Faltaba el texto: publicar una solicitud necesita una referencia escrita
-- además del punto, así que guardar sólo las coordenadas dejaría al dueño
-- rellenando un campo igualmente.

ALTER TABLE "users" ADD COLUMN "direccion" TEXT;
