import {
  EstadoServicio,
  ReceptorDevolucion,
  Rol,
  TipoNotificacion,
} from '../../generated/prisma/enums.js';
import { prisma } from '../../lib/prisma.js';
import {
  errorConflicto,
  errorNoEncontrado,
  errorProhibido,
  errorRegla,
} from '../../lib/errores.js';
import { codigoSolicitud, concuerda, primerNombre, unirNombres } from '../../lib/texto.js';
import { coincideCodigo } from '../../lib/codigos.js';
import { hora } from '../../lib/fechas.js';
import { calcularPago } from '../../domain/tarifa.js';
import {
  INTENTOS_ENTREGA_MAX,
  exigirPuedeDevolver,
  exigirPuedeCancelar,
  exigirPuedeConfirmar,
  exigirPuedeConfirmarEntrega,
  exigirPuedeEntregar,
  papelEn,
  resolverAccionCuidador,
} from '../../domain/status.js';
import { emitirA } from '../../realtime/socket.js';
import {
  INCLUIR_SOLICITUD,
  buscarCercanas,
  buscarParaReglas,
  buscarPorId,
  buscarPorIdPara,
  hidratarEnOrden,
} from './requests.repository.js';
import { serializarSolicitud, type SolicitudSerializada } from './requests.serializer.js';
import type { CrearSolicitud, FiltrosCercanas } from './requests.schemas.js';

/**
 * Lógica de solicitudes.
 *
 * Las transiciones de estado pasan **todas** por `domain/status.ts`, que es la
 * autoridad. Este archivo se ocupa de lo que va alrededor: guardar el cambio,
 * registrar el evento del timeline, crear la notificación que corresponda,
 * empujarla por el socket y devolver el texto del toast.
 */

/** Respuesta de una mutación: el dato nuevo y el aviso que la app va a mostrar. */
export type Resultado<T> = { datos: T; toast: string };

// ── Lecturas ────────────────────────────────────────────────────────────────

/**
 * "Mis solicitudes" (dueño) o "Mis servicios" (cuidador).
 *
 * El rol decide la fuente: el dueño ve todas las suyas, el cuidador **sólo las
 * que aceptó**. No es una preferencia de vista, es qué filas le corresponden.
 */
export async function listarDelUsuario(
  usuarioId: string,
  rol: Rol,
  estado: EstadoServicio | null,
): Promise<SolicitudSerializada[]> {
  const filas = await prisma.solicitud.findMany({
    where: {
      ...(rol === Rol.dueno ? { duenoId: usuarioId } : { cuidadorId: usuarioId }),
      ...(estado ? { estado } : {}),
    },
    include: INCLUIR_SOLICITUD,
    orderBy: { fechaHora: 'desc' },
  });

  return filas.map((f) => serializarSolicitud(f, { papel: rol }));
}

/** Las que siguen vivas, para el inicio del dueño. */
export async function activasDelDueno(duenoId: string): Promise<SolicitudSerializada[]> {
  const filas = await prisma.solicitud.findMany({
    where: {
      duenoId,
      estado: {
        in: [
          EstadoServicio.publicada,
          EstadoServicio.aceptada,
          EstadoServicio.enCamino,
          EstadoServicio.proceso,
        ],
      },
    },
    include: INCLUIR_SOLICITUD,
    orderBy: { fechaHora: 'asc' },
  });

  return filas.map((f) => serializarSolicitud(f, { papel: Rol.dueno }));
}

/** Solicitudes cerca del cuidador. Es la consulta geoespacial. */
export async function cercanas(
  cuidadorId: string,
  filtros: FiltrosCercanas,
): Promise<SolicitudSerializada[]> {
  const cercanas = await buscarCercanas(filtros, cuidadorId);
  const filas = await hidratarEnOrden(cercanas.map((c) => c.id));

  const metrosPorId = new Map(cercanas.map((c) => [c.id, c.metros]));

  return filas.map((f) =>
    serializarSolicitud(f, {
      metros: metrosPorId.get(f.id) ?? null,
      papel: Rol.cuidador,
    }),
  );
}

/**
 * Una solicitud concreta.
 *
 * Una solicitud publicada la puede ver cualquier cuidador — para eso está
 * publicada. En cuanto tiene cuidador asignado, sólo la ven las dos partes.
 */
export async function obtener(
  id: string,
  usuarioId: string,
): Promise<SolicitudSerializada> {
  const fila = await buscarPorIdPara(id, usuarioId);
  if (!fila) throw errorNoEncontrado('No encontramos esta solicitud');

  const esParte = papelEn(fila, usuarioId) !== null;
  const esPublica = fila.estado === EstadoServicio.publicada && !fila.cuidadorId;

  if (!esParte && !esPublica) {
    throw errorProhibido('Esta solicitud ya no está disponible');
  }

  const mio = fila.intereses.find((i) => i.cuidadorId === usuarioId);
  const delAsignado = fila.cuidadorId
    ? fila.intereses.find((i) => i.cuidadorId === fila.cuidadorId)
    : undefined;

  return serializarSolicitud(fila, {
    yaMeOfreci: Boolean(mio),
    miInteresId: mio?.id ?? null,
    hiloId: delAsignado?.id ?? null,
    // De la fila y no del rol de la sesión: un dueño que mire la solicitud de
    // otro es un tercero, y a un tercero no le toca ningún código.
    papel: papelEn(fila, usuarioId),
  });
}

// ── Crear ───────────────────────────────────────────────────────────────────

export async function crear(
  duenoId: string,
  datos: CrearSolicitud,
): Promise<Resultado<SolicitudSerializada>> {
  // Las mascotas tienen que ser suyas. Sin esta comprobación, cualquiera podría
  // publicar un paseo con el perro de otra persona.
  //
  // Se traen en vez de contarse porque ahora hacen falta sus tamaños: el precio
  // sale de la duración, de cuántas son y de cuántas son grandes.
  const propias = await prisma.mascota.findMany({
    where: { id: { in: datos.mascotaIds }, duenoId },
    select: { tamano: true },
  });

  if (propias.length !== datos.mascotaIds.length) {
    throw errorRegla('Alguna de esas mascotas no es tuya');
  }

  // **El precio lo pone el servidor.** El dueño ya no lo elige: ni lo manda la
  // app ni se acepta si lo mandara.
  const pagoBs = calcularPago(datos.duracionMin, propias);

  const creada = await prisma.$transaction(async (tx) => {
    const solicitud = await tx.solicitud.create({
      data: {
        duenoId,
        fechaHora: datos.fechaHora,
        duracionMin: datos.duracionMin,
        pagoBs,
        metodoPago: datos.metodoPago,
        // Nulo deja que gane el del perfil del dueño, resuelto al serializar.
        autorizadoNombre: datos.autorizado?.nombre ?? null,
        autorizadoTelefono: datos.autorizado?.telefono ?? null,
        autorizadoRelacion: datos.autorizado?.relacion ?? null,
        direccion: datos.direccion,
        zona: datos.zona,
        lat: datos.lat,
        lng: datos.lng,
        notas: datos.notas,
        // `ubicacion` no se escribe nunca desde Prisma: el trigger la deriva de
        // lat/lng en el mismo INSERT.
        mascotas: {
          create: datos.mascotaIds.map((mascotaId) => ({ mascotaId })),
        },
        eventos: { create: { estado: EstadoServicio.publicada } },
      },
      include: INCLUIR_SOLICITUD,
    });

    return solicitud;
  });

  return {
    datos: serializarSolicitud(creada, { papel: Rol.dueno }),
    toast: 'Solicitud publicada · los cuidadores cercanos ya la ven',
  };
}

// ── Transiciones ────────────────────────────────────────────────────────────

const ETIQUETA_MINUSCULA: Record<EstadoServicio, string> = {
  publicada: 'publicada',
  propuesta: 'esperando respuesta',
  aceptada: 'aceptada',
  enCamino: 'en camino',
  proceso: 'en proceso',
  finalizada: 'finalizada',
  cancelada: 'cancelada',
  vencida: 'vencida',
};

/**
 * El cuidador avanza el estado.
 *
 * **Ya sólo hace una cosa: `aceptada → enCamino`.** Y es unilateral a
 * propósito, porque sólo informa. Los otros dos pasos se fueron de aquí porque
 * los dos son traspasos del perro y los dos piden prueba: entrar en `proceso`
 * necesita el código del dueño (`entregarConCodigo`) y terminar necesita la
 * foto del cuidador (`registrarDevolucion`).
 */
export async function avanzarEstado(
  id: string,
  usuarioId: string,
): Promise<Resultado<SolicitudSerializada>> {
  const previa = await buscarParaReglas(id);
  if (!previa) throw errorNoEncontrado('No encontramos esta solicitud');

  const accion = resolverAccionCuidador(previa, usuarioId);

  const actualizada = await prisma.$transaction(async (tx) => {
    const solicitud = await tx.solicitud.update({
      where: { id },
      data: {
        estado: accion.siguiente,
        eventos: { create: { estado: accion.siguiente } },
      },
      include: INCLUIR_SOLICITUD,
    });

    // "Va en camino" es el momento exacto en que el código empieza a hacer
    // falta, así que la notificación lo lleva puesto: el dueño lo lee de la
    // bandeja sin ir a buscarlo a ninguna pantalla, que es lo que se agradece
    // con un perro tirando de la correa.
    if (accion.siguiente === EstadoServicio.enCamino) {
      const nombres = unirNombres(solicitud.mascotas.map((p) => p.mascota.nombre));
      const cuidador = await tx.usuario.findUniqueOrThrow({
        where: { id: usuarioId },
        select: { nombre: true },
      });

      await tx.notificacion.create({
        data: {
          usuarioId: solicitud.duenoId,
          tipo: TipoNotificacion.entrega,
          titulo: `${primerNombre(cuidador.nombre)} va en camino`,
          cuerpo: solicitud.codigoEntrega
            ? `Tu código de entrega es ${solicitud.codigoEntrega} · dáselo cuando le pases a ${nombres}.`
            : `Solicitud ${codigoSolicitud(solicitud.codigo)} · prepara a ${nombres}.`,
          solicitudId: id,
        },
      });
    }

    return solicitud;
  });

  emitirA([actualizada.duenoId, actualizada.cuidadorId], {
    tipo: 'solicitud',
    solicitudId: id,
  });
  emitirA([actualizada.duenoId], { tipo: 'notificacion' });

  return {
    datos: serializarSolicitud(actualizada, { papel: Rol.cuidador }),
    toast: `Estado actualizado a ${ETIQUETA_MINUSCULA[accion.siguiente]}`,
  };
}

// ── La devolución del perro ─────────────────────────────────────────────────

/** Lo que el cuidador manda al devolver al perro. */
export type DatosDevolucion = {
  fotoRuta: string;
  receptor: ReceptorDevolucion;
  /** Obligatorio si no lo recibió el dueño. */
  nombreReceptor?: string | undefined;
  comentario?: string | undefined;
};

/** Cómo se nombra a quien recibió, para la notificación y el registro. */
const COMO_RECIBIO: Record<ReceptorDevolucion, string> = {
  dueno: 'te lo entregó a ti',
  autorizado: 'se lo entregó a la persona que autorizaste',
  otro: 'se lo entregó a otra persona',
};

/**
 * `POST /api/requests/:id/return` — el cuidador registra la devolución.
 *
 * Es el segundo traspaso. Antes era un botón suelto —"Marcar como terminado"—
 * que no dejaba constancia de nada: ni de que el perro hubiera vuelto ni de a
 * quién. Ahora pide foto y pide decir quién lo recibió, porque el dueño puede
 * no estar cuando el perro vuelve.
 *
 * **No cierra el servicio.** Activa `awaitingConfirmation` y deja el estado en
 * `proceso`; cerrarlo sigue siendo del dueño. Que su confirmación sea asíncrona
 * es lo que hace que su ausencia no bloquee nada: confirma cuando llegue y vea
 * la foto.
 */
export async function registrarDevolucion(
  id: string,
  usuarioId: string,
  datos: DatosDevolucion,
): Promise<Resultado<SolicitudSerializada>> {
  const previa = await buscarParaReglas(id);
  if (!previa) throw errorNoEncontrado('No encontramos esta solicitud');

  exigirPuedeDevolver(previa, usuarioId);

  /**
   * Con `autorizado`, el nombre lo pone el servidor y no el cliente.
   *
   * Es quien sabe cuál es el contacto de respaldo vigente, y así el registro no
   * depende de que la app mandara el nombre correcto. Si no hay ninguno
   * configurado, la opción no existe y se rechaza — un "se lo entregué a la
   * persona autorizada" sin persona autorizada no dice nada.
   */
  let nombreReceptor = datos.nombreReceptor?.trim() ?? '';

  if (datos.receptor === ReceptorDevolucion.autorizado) {
    const delPaseo = await prisma.solicitud.findUniqueOrThrow({
      where: { id },
      select: {
        autorizadoNombre: true,
        dueno: { select: { autorizadoNombre: true } },
      },
    });

    nombreReceptor = delPaseo.autorizadoNombre ?? delPaseo.dueno.autorizadoNombre ?? '';

    if (!nombreReceptor) {
      throw errorRegla('Este paseo no tiene una persona autorizada para recibir');
    }
  }

  // Sin nombre no se sabe a quién se le dejó el perro, que es justo lo que esta
  // pantalla existe para registrar.
  if (datos.receptor !== ReceptorDevolucion.dueno && !nombreReceptor) {
    throw errorRegla('Dinos el nombre de quien recibió a la mascota');
  }

  const actualizada = await prisma.$transaction(async (tx) => {
    const solicitud = await tx.solicitud.update({
      where: { id },
      data: {
        awaitingConfirmation: true,
        devolucionFotoUrl: datos.fotoRuta,
        devolucionReceptor: datos.receptor,
        // Copia del momento, no referencia: si el dueño cambia después su
        // contacto de respaldo, el registro tiene que seguir diciendo a quién
        // se le entregó el perro aquel día.
        devolucionNombreReceptor:
          datos.receptor === ReceptorDevolucion.dueno ? null : nombreReceptor,
        devolucionComentario: datos.comentario?.trim() || null,
        devolucionEn: new Date(),
      },
      include: INCLUIR_SOLICITUD,
    });

    const nombres = unirNombres(solicitud.mascotas.map((p) => p.mascota.nombre));
    const cuidador = await tx.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { nombre: true },
    });

    const quien =
      solicitud.devolucionReceptor === ReceptorDevolucion.dueno
        ? COMO_RECIBIO.dueno
        : `se lo entregó a ${solicitud.devolucionNombreReceptor}`;

    await tx.notificacion.create({
      data: {
        usuarioId: solicitud.duenoId,
        tipo: TipoNotificacion.confirmar,
        titulo: `${primerNombre(cuidador.nombre)} devolvió a ${nombres}`,
        cuerpo: `${quien}. Mira la foto y confirma para cerrar el servicio.`,
        solicitudId: id,
      },
    });

    return solicitud;
  });

  emitirA([actualizada.duenoId], { tipo: 'notificacion' });
  emitirA([actualizada.duenoId, actualizada.cuidadorId], {
    tipo: 'solicitud',
    solicitudId: id,
  });

  return {
    datos: serializarSolicitud(actualizada, { papel: Rol.cuidador }),
    toast: 'Devolución registrada · esperando la confirmación del dueño',
  };
}

// ── El traspaso del perro ───────────────────────────────────────────────────

/**
 * `POST /api/requests/:id/handover` — **el único camino a `proceso`**.
 *
 * El cuidador teclea los cuatro dígitos que el dueño le acaba de dictar. Antes
 * esto era un botón que el cuidador pulsaba solo, y ahí estaba el agujero del
 * flujo: declaraba por su cuenta que ya tenía el perro en la mano.
 *
 * El código no demuestra que el dueño esté *de acuerdo* —eso ya lo demostró al
 * aceptarlo—, demuestra que **estaba ahí**. A un botón de confirmar se le puede
 * dar desde el otro lado de la ciudad; un número que sólo está en su pantalla,
 * no.
 */
export async function entregarConCodigo(
  id: string,
  usuarioId: string,
  codigo: string,
): Promise<Resultado<SolicitudSerializada>> {
  const previa = await buscarParaReglas(id);
  if (!previa) throw errorNoEncontrado('No encontramos esta solicitud');

  exigirPuedeEntregar(previa, usuarioId);

  if (!coincideCodigo(previa.codigoEntrega, codigo)) {
    // El fallo se guarda aunque no haya transición: es el contador el que
    // sostiene el tope, y sin persistirlo bastaría con reintentar.
    const { intentosEntrega } = await prisma.solicitud.update({
      where: { id },
      data: { intentosEntrega: { increment: 1 } },
      select: { intentosEntrega: true },
    });

    const restantes = INTENTOS_ENTREGA_MAX - intentosEntrega;

    if (restantes > 0) {
      throw errorConflicto(
        `Ese no es el código de este paseo. ${
          restantes === 1 ? 'Te queda 1 intento.' : `Te quedan ${restantes} intentos.`
        }`,
        'codigoIncorrecto',
      );
    }

    // Agotado. Se avisa al dueño, porque a partir de ahora la entrega depende
    // de él y no tiene cómo enterarse: el cuidador está en su puerta y el
    // botón de respaldo le acaba de aparecer sin explicación.
    const solicitud = await prisma.solicitud.findUniqueOrThrow({
      where: { id },
      include: INCLUIR_SOLICITUD,
    });
    const nombres = unirNombres(solicitud.mascotas.map((p) => p.mascota.nombre));

    await prisma.notificacion.create({
      data: {
        usuarioId: solicitud.duenoId,
        tipo: TipoNotificacion.entrega,
        titulo: 'El código de entrega quedó bloqueado',
        cuerpo: `Se falló ${INTENTOS_ENTREGA_MAX} veces el código del paseo de ${nombres}. Confirma la entrega desde tu teléfono si ya le pasaste la correa.`,
        solicitudId: id,
      },
    });

    emitirA([solicitud.duenoId], { tipo: 'notificacion' });
    emitirA([solicitud.duenoId, solicitud.cuidadorId], {
      tipo: 'solicitud',
      solicitudId: id,
    });

    throw errorConflicto(
      `El código quedó bloqueado tras ${INTENTOS_ENTREGA_MAX} intentos. Pídele al dueño que confirme la entrega desde su teléfono.`,
      'codigoAgotado',
    );
  }

  const actualizada = await prisma.$transaction(async (tx) => {
    const solicitud = await tx.solicitud.update({
      where: { id },
      data: {
        estado: EstadoServicio.proceso,
        // El código se gasta al usarlo. Sirve para una entrega, no para el
        // servicio entero: dejarlo vivo sería dejar una llave puesta.
        codigoEntrega: null,
        intentosEntrega: 0,
        eventos: { create: { estado: EstadoServicio.proceso } },
      },
      include: INCLUIR_SOLICITUD,
    });

    const nombres = unirNombres(solicitud.mascotas.map((p) => p.mascota.nombre));

    await tx.notificacion.create({
      data: {
        usuarioId: solicitud.duenoId,
        tipo: TipoNotificacion.iniciado,
        titulo: `El paseo de ${nombres} empezó`,
        cuerpo: `Solicitud ${codigoSolicitud(solicitud.codigo)} · salieron a las ${hora(new Date())}.`,
        solicitudId: id,
      },
    });

    // El aviso del código ya cumplió: el paseo arrancó y ese número no vuelve
    // a servir para nada.
    await tx.notificacion.deleteMany({
      where: { solicitudId: id, tipo: TipoNotificacion.entrega },
    });

    return solicitud;
  });

  emitirA([actualizada.duenoId, actualizada.cuidadorId], {
    tipo: 'solicitud',
    solicitudId: id,
  });
  emitirA([actualizada.duenoId], { tipo: 'notificacion' });

  const nombres = unirNombres(actualizada.mascotas.map((p) => p.mascota.nombre));

  return {
    datos: serializarSolicitud(actualizada, { papel: Rol.cuidador }),
    // El verbo concuerda con cuántos perros son. Estaba clavado en plural y
    // con un solo perro decía "Rocco ya están contigo".
    toast: `Paseo iniciado · ${nombres} ya ${concuerda(
      actualizada.mascotas.length,
      'está',
      'están',
    )} contigo`,
  };
}

/**
 * `POST /api/requests/:id/handover/confirm` — el respaldo del dueño.
 *
 * Lleva al mismo `proceso`, pero sólo se abre cuando el código ya se agotó. Es
 * la salida para el teléfono sin batería, la casa sin señal y el dueño que dejó
 * el móvil adentro — sin ella, el código convertiría cualquiera de esas tres
 * cosas en un paseo que no se puede empezar.
 */
export async function confirmarEntrega(
  id: string,
  usuarioId: string,
): Promise<Resultado<SolicitudSerializada>> {
  const previa = await buscarParaReglas(id);
  if (!previa) throw errorNoEncontrado('No encontramos esta solicitud');

  exigirPuedeConfirmarEntrega(previa, usuarioId);

  const actualizada = await prisma.$transaction(async (tx) => {
    const solicitud = await tx.solicitud.update({
      where: { id },
      data: {
        estado: EstadoServicio.proceso,
        codigoEntrega: null,
        intentosEntrega: 0,
        eventos: { create: { estado: EstadoServicio.proceso } },
      },
      include: INCLUIR_SOLICITUD,
    });

    const nombres = unirNombres(solicitud.mascotas.map((p) => p.mascota.nombre));
    const dueno = await tx.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { nombre: true },
    });

    // Aquí el avisado es el cuidador, al contrario que en el camino normal: es
    // él quien está esperando con el código bloqueado y necesita saber que ya
    // puede salir.
    if (solicitud.cuidadorId) {
      await tx.notificacion.create({
        data: {
          usuarioId: solicitud.cuidadorId,
          tipo: TipoNotificacion.iniciado,
          titulo: `${primerNombre(dueno.nombre)} confirmó la entrega`,
          cuerpo: `Solicitud ${codigoSolicitud(solicitud.codigo)} · el paseo de ${nombres} ya está en marcha.`,
          solicitudId: id,
        },
      });
    }

    await tx.notificacion.deleteMany({
      where: { solicitudId: id, tipo: TipoNotificacion.entrega },
    });

    return solicitud;
  });

  emitirA([actualizada.duenoId, actualizada.cuidadorId], {
    tipo: 'solicitud',
    solicitudId: id,
  });
  emitirA([actualizada.cuidadorId], { tipo: 'notificacion' });

  return {
    datos: serializarSolicitud(actualizada, { papel: Rol.dueno }),
    toast: 'Entrega confirmada · el paseo empezó',
  };
}

/**
 * `POST /api/requests/:id/confirm` — **el único camino a `finalizada`**.
 *
 * Sólo el dueño puede recorrerlo, y sólo cuando el cuidador ya marcó el fin del
 * paseo. Es la regla que sostiene todo el flujo del cliente.
 */
export async function confirmarFinalizacion(
  id: string,
  usuarioId: string,
): Promise<Resultado<SolicitudSerializada>> {
  const previa = await buscarParaReglas(id);
  if (!previa) throw errorNoEncontrado('No encontramos esta solicitud');

  exigirPuedeConfirmar(previa, usuarioId);

  const actualizada = await prisma.$transaction(async (tx) => {
    const solicitud = await tx.solicitud.update({
      where: { id },
      data: {
        estado: EstadoServicio.finalizada,
        awaitingConfirmation: false,
        eventos: { create: { estado: EstadoServicio.finalizada } },
      },
      include: INCLUIR_SOLICITUD,
    });

    // La notificación de confirmación desaparece: ya se actuó sobre ella y
    // dejarla sería invitar al dueño a confirmar dos veces.
    await tx.notificacion.deleteMany({
      where: { solicitudId: id, tipo: TipoNotificacion.confirmar },
    });

    // El contador de paseos del cuidador sube sólo aquí. Es su única
    // reputación en la app, así que no puede incrementarse en `proceso`: un
    // paseo empezado no es un paseo completado.
    if (solicitud.cuidadorId) {
      await tx.usuario.update({
        where: { id: solicitud.cuidadorId },
        data: { paseosCompletados: { increment: 1 } },
      });
    }

    return solicitud;
  });

  emitirA([actualizada.duenoId, actualizada.cuidadorId], {
    tipo: 'solicitud',
    solicitudId: id,
  });
  emitirA([actualizada.cuidadorId], { tipo: 'notificacion' });

  const nombres = unirNombres(actualizada.mascotas.map((p) => p.mascota.nombre));

  return {
    datos: serializarSolicitud(actualizada, { papel: Rol.dueno }),
    toast: `Servicio de ${nombres} finalizado`,
  };
}

/** Ambas partes pueden cancelar antes de un estado terminal. */
export async function cancelar(
  id: string,
  usuarioId: string,
): Promise<Resultado<SolicitudSerializada>> {
  const previa = await buscarParaReglas(id);
  if (!previa) throw errorNoEncontrado('No encontramos esta solicitud');

  exigirPuedeCancelar(previa, usuarioId);

  const quienCancela = papelEn(previa, usuarioId);
  const laOtraParte =
    quienCancela === Rol.dueno ? previa.cuidadorId : previa.duenoId;

  const actualizada = await prisma.$transaction(async (tx) => {
    const solicitud = await tx.solicitud.update({
      where: { id },
      data: {
        estado: EstadoServicio.cancelada,
        awaitingConfirmation: false,
        eventos: { create: { estado: EstadoServicio.cancelada } },
      },
      include: INCLUIR_SOLICITUD,
    });

    await tx.notificacion.deleteMany({
      where: { solicitudId: id, tipo: TipoNotificacion.confirmar },
    });

    // A quien cancela no se le notifica lo que acaba de hacer.
    if (laOtraParte) {
      const nombres = unirNombres(solicitud.mascotas.map((p) => p.mascota.nombre));
      await tx.notificacion.create({
        data: {
          usuarioId: laOtraParte,
          tipo: TipoNotificacion.cancelada,
          titulo: `Solicitud ${codigoSolicitud(solicitud.codigo)} cancelada`,
          cuerpo: `Se canceló el paseo de ${nombres}.`,
          solicitudId: id,
        },
      });
    }

    return solicitud;
  });

  emitirA([actualizada.duenoId, actualizada.cuidadorId], {
    tipo: 'solicitud',
    solicitudId: id,
  });
  emitirA([laOtraParte], { tipo: 'notificacion' });

  return {
    datos: serializarSolicitud(actualizada, { papel: quienCancela }),
    toast: 'Servicio cancelado',
  };
}
