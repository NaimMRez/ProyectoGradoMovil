import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config, esProduccion } from './config.js';
import { manejadorDeErrores, rutaNoEncontrada } from './lib/errores.js';
import { rutasAuth } from './modules/auth/auth.routes.js';
import { rutasMascotas } from './modules/pets/pets.routes.js';
import { rutasSolicitudes } from './modules/requests/requests.routes.js';
import { rutasIntereses } from './modules/interests/interests.routes.js';
import { rutasRecorrido } from './modules/tracking/tracking.routes.js';
import { rutasTarifa } from './modules/tariff/tariff.routes.js';
import { rutasCuidadores } from './modules/carers/carers.routes.js';
import { rutasHorario } from './modules/schedules/schedules.routes.js';
import { rutasArchivos } from './modules/uploads/uploads.routes.js';
import { CARPETA_ARCHIVOS, RUTA_PUBLICA_ARCHIVOS } from './lib/archivos.js';
import { rutasMensajes } from './modules/messages/messages.routes.js';
import { rutasNotificaciones } from './modules/notifications/notifications.routes.js';

export function crearApp() {
  const app = express();

  app.use(helmet());

  app.use(
    cors({
      // Expo Go no manda cabecera `Origin`, así que en desarrollo esto casi no
      // interviene. Importa cuando la app corra en web o detrás de un dominio.
      origin: config.CORS_ORIGENES.length > 0 ? config.CORS_ORIGENES : true,
      credentials: true,
    }),
  );

  /**
   * El cuerpo en JSON, con un megabyte de tope — **salvo la subida de fotos**.
   *
   * El tope existe para que ninguna ruta tenga que tragarse megas: una
   * solicitud, un mensaje o un perfil caben de sobra en un megabyte. La
   * excepción es `/api/uploads`, que recibe una imagen en base64 y pone su
   * propio límite.
   *
   * **La exclusión hace falta por el orden, y ahí estuvo el fallo.** Este
   * middleware corre en todas las peticiones antes de llegar a ninguna ruta, así
   * que el límite de la ruta nunca se aplicaba: una foto de teléfono pasa del
   * megabyte y moría aquí con `PayloadTooLargeError`. No se detectó porque la
   * prueba subía un PNG de 1×1.
   */
  const cuerpoJson = express.json({ limit: '1mb' });
  app.use((req, res, siguiente) =>
    req.path.startsWith('/api/uploads') ? siguiente() : cuerpoJson(req, res, siguiente),
  );
  app.use(morgan(esProduccion ? 'combined' : 'dev'));

  /** Para saber si el servidor está vivo sin autenticarse. */
  app.get('/health', (_req, res) => {
    res.json({ ok: true, servicio: 'petgo-api' });
  });

  app.use('/api/auth', rutasAuth);
  app.use('/api/pets', rutasMascotas);

  // Los intereses cuelgan de una solicitud, así que comparten prefijo. Van
  // montados antes que `rutasSolicitudes` porque sus rutas son más específicas
  // (`/:id/interests`) y Express resuelve por orden de registro.
  app.use('/api/requests', rutasIntereses);
  app.use('/api/requests', rutasRecorrido);
  app.use('/api/requests', rutasSolicitudes);

  // La reserva dirigida. Dos routers y no uno: `/schedule` es "mi agenda", sólo
  // la toca su dueño; `/carers` es "quién tiene hueco", que consultan los
  // dueños y donde el horario ya viene en bloques libres.
  app.use('/api/schedule', rutasHorario);
  app.use('/api/carers', rutasCuidadores);

  app.use('/api/tariff', rutasTarifa);
  app.use('/api/uploads', rutasArchivos);
  app.use('/api/conversations', rutasMensajes);
  app.use('/api/notifications', rutasNotificaciones);

  /**
   * Las fotos, como estáticos y **fuera de `/api`**.
   *
   * Sin sesión a propósito: una etiqueta `<Image>` del teléfono no manda la
   * cabecera de autorización, así que una foto detrás del middleware de sesión
   * no se vería nunca. Los nombres son uuid aleatorios, que es lo que hace que
   * no se puedan adivinar — el mismo criterio con el que cualquier servicio
   * sirve adjuntos por enlace.
   */
  app.use(
    RUTA_PUBLICA_ARCHIVOS,
    express.static(CARPETA_ARCHIVOS, {
      // Un uuid nunca se reutiliza, así que el contenido de una ruta no cambia:
      // se puede cachear para siempre y el teléfono deja de volver a pedirla.
      immutable: true,
      maxAge: '365d',
      index: false,
    }),
  );

  app.use(rutaNoEncontrada);
  app.use(manejadorDeErrores);

  return app;
}
