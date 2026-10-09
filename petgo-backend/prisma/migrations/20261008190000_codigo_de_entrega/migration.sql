-- El código de entrega, y el estado que pasa a significar algo.
--
-- Las tres operaciones son aditivas o un renombrado, así que ninguna fila se
-- pierde: `RENAME VALUE` cambia la etiqueta del enum dejando intactas las
-- solicitudes que ya lo usaban, y conserva su posición en el orden.

-- `programada` no registraba ningún hecho: si ya había cuidador y fecha, el
-- paseo ya estaba programado. `enCamino` sí dice algo que sólo el cuidador
-- sabe y que el dueño necesita para estar en la puerta.
ALTER TYPE "EstadoServicio" RENAME VALUE 'programada' TO 'enCamino';

-- Cuatro dígitos que el dueño le dicta al cuidador al entregarle el perro.
-- En claro a propósito: el dueño tiene que poder leerlos.
ALTER TABLE "requests" ADD COLUMN "handover_code" TEXT;
ALTER TABLE "requests" ADD COLUMN "handover_attempts" INTEGER NOT NULL DEFAULT 0;

-- Para el aviso del código y para el de los intentos fallidos.
ALTER TYPE "TipoNotificacion" ADD VALUE 'entrega';
