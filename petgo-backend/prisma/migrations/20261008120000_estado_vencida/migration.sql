-- Estado para una solicitud a la que le llegó su hora sin cuidador.
--
-- No es `cancelada` porque no son lo mismo: una la decidió el dueño y la otra
-- es que no apareció nadie. En el historial del dueño distinguirlas importa —
-- si no, dos finales con causas opuestas se leen igual.

ALTER TYPE "EstadoServicio" ADD VALUE 'vencida';
