-- Borra los datos que dejan las pruebas MANUALES, SIN tocar las cuentas.
--
-- Para qué: después de recorrer el flujo a mano unas cuantas veces desde la
-- app, la base se llena de servicios a medias —paseos en `proceso` con decenas
-- de posiciones del GPS, chats, notificaciones— y cuesta ver si lo que estás
-- probando funciona. Esto la deja como recién sembrada pero conservando tus
-- logins.
--
-- Esto NO hace falta para `npm run pruebas:humo`: esa suite se lleva lo que
-- crea, incluso cuando falla. Es para lo que generas tú con el teléfono y el
-- simulador en la mano, que no tiene quién lo limpie.
--
-- Por qué no `npm run db:reset` ni `npm run db:seed`: los dos empiezan con
-- `usuario.deleteMany()`, así que se llevan por delante las cuentas que creaste
-- a mano desde la app (naim@gmail.com, ruben@gmail.com, duenio5…) y te obligan
-- a registrarlas otra vez con sus mascotas. El seed sólo sabe recrear las suyas.
--
-- Se ejecuta así, desde `petgo-backend/`:
--   npx prisma db execute --schema prisma/schema.prisma --file prisma/limpiar-pruebas.sql
--
-- Es idempotente: correrlo dos veces seguidas no hace nada la segunda vez.

-- 1. Las solicitudes en las que participa una cuenta que no es del seed, o sea
--    las de tus pruebas. Todo lo que pase sólo entre cuentas del seed se queda:
--    son las publicadas que hacen que el mapa del cuidador no salga vacío, y
--    los chats de ejemplo.
--
--    Las cascadas del esquema se llevan detrás las posiciones del recorrido,
--    los eventos de estado, los intereses, los mensajes de cada chat y las
--    notificaciones. La lista de correos va en línea a propósito, sin vista
--    temporal: `prisma db execute` no promete una sola sesión para todo el
--    archivo.
DELETE FROM requests
WHERE owner_id NOT IN (
        SELECT id FROM users WHERE correo IN (
          'camila.v@gmail.com', 'diego.r@gmail.com', 'ana.p@gmail.com',
          'luis.o@gmail.com', 'mariana.c@gmail.com', 'javier.t@gmail.com'))
   OR (carer_id IS NOT NULL AND carer_id NOT IN (
        SELECT id FROM users WHERE correo IN (
          'camila.v@gmail.com', 'diego.r@gmail.com', 'ana.p@gmail.com',
          'luis.o@gmail.com', 'mariana.c@gmail.com', 'javier.t@gmail.com')));

-- 2. Las cuentas que deja `npm run pruebas:humo` cada vez que corre.
DELETE FROM users WHERE correo LIKE 'prueba.%@petgo.test';

-- 3. Las fotos guardadas antes de que existiera `POST /api/uploads`: son rutas
--    del teléfono donde se eligió la imagen (`file:///var/mobile/…`), inútiles
--    en cualquier otro aparato. Mientras estén ahí la app pinta un cuadro en
--    blanco; a NULL vuelve a salir el marcador con la inicial, y la foto se
--    puede volver a subir desde el formulario de la mascota.
UPDATE pets
SET foto_url = NULL
WHERE foto_url IS NOT NULL AND foto_url NOT LIKE '/archivos/%';

-- 4. Las notificaciones que no cuelgan de ninguna solicitud ni interés: no las
--    alcanza ninguna cascada.
DELETE FROM notifications WHERE request_id IS NULL AND interest_id IS NULL;
