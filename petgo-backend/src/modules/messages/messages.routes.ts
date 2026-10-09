import { Router } from 'express';
import { z } from 'zod';
import { EstadoServicio, Rol } from '../../generated/prisma/enums.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma.js';
import { asincrono, errorNoEncontrado, errorProhibido } from '../../lib/errores.js';
import { fechaHora, hora, horaODia } from '../../lib/fechas.js';
import { bolivianos, codigoSolicitud, duracion, unirNombres } from '../../lib/texto.js';
import { codigoAgotado, entregaPendiente } from '../../domain/status.js';
import { ETIQUETA_ESTADO } from '../requests/requests.serializer.js';
import { exigirSesion, sesionDe } from '../../middleware/auth.js';
import { paramDe, validar } from '../../middleware/validar.js';
import { emitirA } from '../../realtime/socket.js';
import { serializarUsuario, CAMPOS_PUBLICOS } from '../auth/auth.routes.js';

/**
 * Chat.
 *
 * **Una conversación es un interés más sus mensajes.** Sigue sin haber tabla
 * `conversations` y sigue sin hacer falta: el interés ya era la pareja
 * (solicitud, cuidador), que es justo lo que identifica un hilo.
 *
 * Antes el hilo se anclaba a la solicitud, y eso lo ataba a que ya hubiera
 * cuidador asignado: el dueño no podía hablar con nadie antes de elegir, que
 * es precisamente cuando más falta le hace. Ahora el hilo nace cuando el
 * cuidador se ofrece, y si tres se ofrecen a la misma solicitud hay tres hilos
 * separados en vez de uno compartido.
 *
 * **Un hilo se cierra sin borrarse.** Cuando el dueño acepta a alguien, los
 * demás quedan de sólo lectura: la conversación se conserva, pero nadie sigue
 * escribiendo en algo que ya se decidió. Lo manda `puedeEscribir`, para que la
 * app no tenga que deducirlo de la combinación de estado y cuidador.
 */
export const rutasMensajes = Router();

rutasMensajes.use(exigirSesion);

const idSchema = z.object({ id: z.uuid() });

const mensajeSchema = z.object({
  texto: z.string().trim().min(1, 'El mensaje está vacío').max(2000),
});

// `satisfies` y no `as const`: con `as const` el objeto queda de sólo lectura y
// Prisma deja de poder inferir la forma del resultado.
const INCLUIR_HILO = {
  cuidador: { select: CAMPOS_PUBLICOS },
  solicitud: {
    include: {
      mascotas: { include: { mascota: true } },
      dueno: { select: CAMPOS_PUBLICOS },
    },
  },
} satisfies Prisma.InteresInclude;

type FilaHilo = {
  id: string;
  cuidadorId: string;
  cuidador: Parameters<typeof serializarUsuario>[0];
  solicitud: {
    id: string;
    codigo: number;
    duenoId: string;
    cuidadorId: string | null;
    estado: EstadoServicio;
    awaitingConfirmation: boolean;
    codigoEntrega: string | null;
    intentosEntrega: number;
    fechaHora: Date;
    duracionMin: number;
    pagoBs: number;
    mascotas: { mascota: { nombre: string; fotoUrl: string | null } }[];
    dueno: Parameters<typeof serializarUsuario>[0];
  };
};

/**
 * Si el hilo sigue vivo.
 *
 * Mientras la solicitud está publicada, todos los interesados pueden escribir.
 * En cuanto hay cuidador, sólo el suyo — y sólo mientras el servicio no haya
 * terminado ni se haya cancelado.
 */
function puedeEscribir(fila: FilaHilo): boolean {
  const { solicitud } = fila;
  if (solicitud.estado === EstadoServicio.cancelada) return false;
  if (solicitud.estado === EstadoServicio.finalizada) return false;
  if (!solicitud.cuidadorId) return true;
  return solicitud.cuidadorId === fila.cuidadorId;
}

/** Por qué no se puede escribir. Nulo si sí se puede. */
function motivoCerrado(fila: FilaHilo): string | null {
  if (puedeEscribir(fila)) return null;
  const { solicitud } = fila;
  if (solicitud.estado === EstadoServicio.cancelada) return 'Esta solicitud se canceló.';
  if (solicitud.estado === EstadoServicio.finalizada) return 'Este servicio ya terminó.';
  return 'Esta solicitud ya tiene otro cuidador.';
}

function serializarConversacion(
  fila: FilaHilo,
  papel: Rol,
  ultimo: { texto: string; creadoEn: Date } | null,
  noLeidos: number,
) {
  const { solicitud } = fila;
  const contraparte = papel === Rol.dueno ? fila.cuidador : solicitud.dueno;
  const nombres = unirNombres(solicitud.mascotas.map((p) => p.mascota.nombre));
  const codigo = codigoSolicitud(solicitud.codigo);

  return {
    // El id de la conversación **es** el del interés. No hay otra entidad.
    id: fila.id,
    contraparte: serializarUsuario(contraparte),
    solicitud: {
      id: solicitud.id,
      codigo,
      // El estado viaja al chat para que la cabecera pueda decir en qué punto
      // está el trato. Sin él, dos conversaciones idénticas —una todavía por
      // decidir y otra ya cerrada— se ven iguales.
      estado: solicitud.estado,
      estadoEtiqueta: ETIQUETA_ESTADO[solicitud.estado],
      mascotasEtiqueta: nombres,
      fechaEtiqueta: fechaHora(solicitud.fechaHora),
      duracionEtiqueta: duracion(solicitud.duracionMin),
      pagoEtiqueta: bolivianos(solicitud.pagoBs),
      fotoUrl: solicitud.mascotas[0]?.mascota.fotoUrl ?? null,
    },
    ultimoMensaje: ultimo?.texto ?? '',
    horaEtiqueta: ultimo ? horaODia(ultimo.creadoEn) : '',
    noLeidos,
    vinculoEtiqueta: `Solicitud ${codigo} · ${nombres}`,
    puedeEscribir: puedeEscribir(fila),
    motivoCerrado: motivoCerrado(fila),
    /**
     * Si quien pide puede cerrar el trato desde aquí.
     *
     * Es el dueño, mientras la solicitud siga publicada y libre. Es lo que
     * pinta la tarjeta de "Aceptar servicio" en la cabecera del chat.
     */
    puedeAceptar:
      papel === Rol.dueno &&
      solicitud.estado === EstadoServicio.publicada &&
      !solicitud.cuidadorId,

    /**
     * El traspaso del perro, para la tarjeta fija del chat.
     *
     * **Sólo en el hilo del cuidador elegido.** Si tres se ofrecieron hay tres
     * hilos y la solicitud ya tiene cuidador en los tres, así que preguntarle
     * sólo al estado le sacaría la tarjeta también a los dos descartados — y al
     * dueño, el código, en una conversación que no es la del paseo.
     */
    entrega:
      solicitud.cuidadorId === fila.cuidadorId && entregaPendiente(solicitud)
        ? {
            // Igual que en el serializador de solicitudes: el código nunca va
            // al lado del cuidador.
            codigo: papel === Rol.dueno ? solicitud.codigoEntrega : null,
            intentosFallidos: solicitud.intentosEntrega,
            agotado: codigoAgotado(solicitud),
            puedeConfirmarDueno: papel === Rol.dueno && codigoAgotado(solicitud),
          }
        : null,
  };
}

/** El participante del hilo, o 403. Devuelve su papel. */
function exigirDelHilo(fila: FilaHilo, usuarioId: string): Rol {
  if (fila.solicitud.duenoId === usuarioId) return Rol.dueno;
  if (fila.cuidadorId === usuarioId) return Rol.cuidador;
  throw errorProhibido('Esta conversación no es tuya');
}

/** Los hilos del usuario. */
rutasMensajes.get(
  '/',
  asincrono(async (req, res) => {
    const { usuarioId, rol } = sesionDe(req);

    const hilos = await prisma.interes.findMany({
      where:
        rol === Rol.dueno ? { solicitud: { duenoId: usuarioId } } : { cuidadorId: usuarioId },
      include: {
        ...INCLUIR_HILO,
        mensajes: { orderBy: { creadoEn: 'desc' }, take: 1 },
        _count: {
          select: {
            mensajes: { where: { autorId: { not: usuarioId }, leidoEn: null } },
          },
        },
      },
      orderBy: { creadoEn: 'desc' },
    });

    res.json(
      hilos.map((h) => serializarConversacion(h, rol, h.mensajes[0] ?? null, h._count.mensajes)),
    );
  }),
);

/** La cabecera de un chat: contraparte, solicitud vinculada y qué se puede hacer. */
rutasMensajes.get(
  '/:id',
  validar(idSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);

    const hilo = await prisma.interes.findUnique({
      where: { id: paramDe(req, 'id') },
      include: {
        ...INCLUIR_HILO,
        mensajes: { orderBy: { creadoEn: 'desc' }, take: 1 },
        _count: {
          select: {
            mensajes: { where: { autorId: { not: usuarioId }, leidoEn: null } },
          },
        },
      },
    });

    if (!hilo) throw errorNoEncontrado('No encontramos esta conversación');
    const papel = exigirDelHilo(hilo, usuarioId);

    res.json(serializarConversacion(hilo, papel, hilo.mensajes[0] ?? null, hilo._count.mensajes));
  }),
);

/** El historial. Marca como leídos los mensajes de la contraparte al abrirlo. */
rutasMensajes.get(
  '/:id/messages',
  validar(idSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const interesId = paramDe(req, 'id');

    const hilo = await prisma.interes.findUnique({
      where: { id: interesId },
      include: INCLUIR_HILO,
    });

    if (!hilo) throw errorNoEncontrado('No encontramos esta conversación');
    exigirDelHilo(hilo, usuarioId);

    const mensajes = await prisma.mensaje.findMany({
      where: { interesId },
      orderBy: { creadoEn: 'asc' },
    });

    // Abrir el chat es haberlos leído. Se hace después de la lectura para no
    // retrasar la respuesta con una escritura que al cliente no le importa.
    void prisma.mensaje
      .updateMany({
        where: { interesId, autorId: { not: usuarioId }, leidoEn: null },
        data: { leidoEn: new Date() },
      })
      .catch(() => {
        // Que falle marcar como leído no debe romper la lectura del chat.
      });

    res.json(
      mensajes.map((m) => ({
        id: m.id,
        interesId: m.interesId,
        autorId: m.autorId,
        texto: m.texto,
        horaEtiqueta: hora(m.creadoEn),
      })),
    );
  }),
);

rutasMensajes.post(
  '/:id/messages',
  validar(idSchema, 'params'),
  validar(mensajeSchema),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const interesId = paramDe(req, 'id');
    const { texto } = req.body as z.infer<typeof mensajeSchema>;

    const hilo = await prisma.interes.findUnique({
      where: { id: interesId },
      include: INCLUIR_HILO,
    });

    if (!hilo) throw errorNoEncontrado('No encontramos esta conversación');
    exigirDelHilo(hilo, usuarioId);

    const cerrado = motivoCerrado(hilo);
    if (cerrado) throw errorProhibido(cerrado);

    const mensaje = await prisma.mensaje.create({
      data: { interesId, autorId: usuarioId, texto },
    });

    // A los dos: el que escribe también, para que sus otras sesiones abiertas
    // vean el mensaje sin recargar.
    emitirA([hilo.solicitud.duenoId, hilo.cuidadorId], {
      tipo: 'mensaje',
      solicitudId: hilo.solicitud.id,
    });

    res.status(201).json({
      id: mensaje.id,
      interesId,
      autorId: usuarioId,
      texto: mensaje.texto,
      horaEtiqueta: hora(mensaje.creadoEn),
    });
  }),
);
