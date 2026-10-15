-- Quién puede recibir a la mascota si el dueño no está.
--
-- Aditiva: seis columnas nulables, tres en cada tabla. Nadie tiene contacto de
-- respaldo todavía, y eso es correcto — es un dato que el dueño añade cuando
-- quiere, no algo que se pueda inventar por él.
--
-- En las dos tablas porque la resolución es solicitud primero, perfil después:
-- el del perfil es el habitual y el de la solicitud lo reemplaza para ese
-- paseo. Nulo en la solicitud significa "usa el del perfil", no "nadie".

ALTER TABLE "users"
  ADD COLUMN "autorizado_nombre" TEXT,
  ADD COLUMN "autorizado_telefono" TEXT,
  ADD COLUMN "autorizado_relacion" TEXT;

ALTER TABLE "requests"
  ADD COLUMN "autorizado_nombre" TEXT,
  ADD COLUMN "autorizado_telefono" TEXT,
  ADD COLUMN "autorizado_relacion" TEXT;
