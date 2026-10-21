-- El aviso al cuidador de que el dueño registró el pago.
--
-- Aparte de la migración del cobro porque esa ya está aplicada, y añadir un
-- valor a un enum que ya existe es su propia operación. Aditivo: ninguna fila
-- cambia.
--
-- El cuerpo del aviso dice que el pago es simulado. El cuidador es quien
-- esperaría el dinero de verdad, así que es el único a quien la app no puede
-- dejar con la duda.
ALTER TYPE "TipoNotificacion" ADD VALUE 'pago';
