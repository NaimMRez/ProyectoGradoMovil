-- El registro de pago del servicio, y el testigo del cobro por QR.
--
-- Todo aditivo: un enum nuevo, una tabla nueva y una columna nulable. Ninguna
-- fila existente cambia y ninguna consulta de hoy se entera.
--
-- **Lo que se guarda aquí son pagos simulados.** El tutor pidió simular un
-- cobro por QR dentro de la app; no se mueve dinero, el QR que se genera no
-- sigue el estándar EMVCo ni el del BCB, y la columna `simulado` existe para
-- que ninguna fila de esta tabla pueda leerse nunca como una transacción real.

-- Cómo se disparó el registro. No todas las formas prueban lo mismo: el
-- escaneo prueba presencia, el botón es el respaldo para cuando no hay cámara,
-- y el efectivo es una declaración del dueño que la app no puede comprobar.
CREATE TYPE "ViaPago" AS ENUM ('escaneo', 'boton', 'efectivo');

-- El cobro abierto: un testigo de un solo uso que viaja dentro del QR y que el
-- dueño devuelve al escanearlo. Mismo mecanismo que `handover_code` y por el
-- mismo motivo — sin él, el escaneo no probaría nada.
ALTER TABLE "requests" ADD COLUMN "cobro_nonce" TEXT;

CREATE TABLE "payments" (
  "id"                 TEXT NOT NULL,
  "request_id"         TEXT NOT NULL,

  -- Copiados de la solicitud al pagar, no leídos de ella: un pago es un hecho
  -- de un momento. Si la tarifa cambiara después, el registro tiene que seguir
  -- diciendo lo que se pagó y no lo que costaría hoy.
  "monto"              INTEGER NOT NULL,
  "metodo"             "MetodoPago" NOT NULL,

  "via"                "ViaPago" NOT NULL,
  "registrado_por"     TEXT NOT NULL,

  -- Siempre verdadero. Ningún camino del código escribe `false`.
  "simulado"           BOOLEAN NOT NULL DEFAULT true,

  -- Dónde iría el identificador de transacción de un banco o intermediario.
  -- Nulo mientras esto sea una simulación; está aquí para poder señalar en el
  -- documento qué campo llenaría una integración real.
  "referencia_externa" TEXT,

  "pagado_en"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- Un pago por servicio. Si algún día hay pagos parciales o devoluciones, esto
-- deja de ser uno a uno, y será un cambio visible en vez de una columna que
-- empieza a significar otra cosa.
CREATE UNIQUE INDEX "payments_request_id_key" ON "payments" ("request_id");

-- El monto no puede ser negativo ni cero: un pago de Bs 0 no es un pago, y la
-- tarifa mínima del proyecto son Bs 25.
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_monto_positivo" CHECK ("monto" > 0);

-- Y ninguna fila puede declararse real. Es la misma promesa que el comentario
-- de arriba, dicha donde no se puede incumplir por un descuido de código.
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_siempre_simulado" CHECK ("simulado" = true);

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_request_id_fkey"
  FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
