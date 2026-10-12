-- El recorrido del paseo: las lecturas del GPS del cuidador.
--
-- Aditiva: una tabla nueva y nada más. Ninguna fila existente se toca.

CREATE TABLE "service_positions" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy_m" DOUBLE PRECISION,
    "measured_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Como en `requests` y `users`: Prisma la declara `Unsupported` y nunca la
    -- escribe; la rellena el trigger de más abajo.
    "ubicacion" geography(Point, 4326),

    CONSTRAINT "service_positions_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "service_positions"
  ADD CONSTRAINT "service_positions_request_id_fkey"
  FOREIGN KEY ("request_id") REFERENCES "requests"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Único por instante de lectura. Hace la subida idempotente: el teléfono
-- acumula puntos sin cobertura y los reintenta, y un lote repetido no duplica
-- el recorrido.
CREATE UNIQUE INDEX "service_positions_request_id_measured_at_key"
  ON "service_positions"("request_id", "measured_at");

-- Reusa la función que ya sincroniza `ubicacion` en `requests` y `users`: la
-- misma derivación de lat/lng, con el mismo cuidado con el orden de
-- ST_MakePoint(lng, lat).
CREATE TRIGGER service_positions_ubicacion_sync
  BEFORE INSERT OR UPDATE OF lat, lng ON "service_positions"
  FOR EACH ROW EXECUTE FUNCTION petgo_sincronizar_ubicacion();

-- Para `ST_Length` sobre el recorrido y para cualquier consulta geoespacial
-- futura sobre los puntos.
CREATE INDEX service_positions_ubicacion_gix
  ON "service_positions" USING GIST (ubicacion);
