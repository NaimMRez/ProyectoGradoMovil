import { EstadoServicio, TipoNotificacion } from '../generated/prisma/enums.js';
import { prisma } from '../lib/prisma.js';
import { fechaHora } from '../lib/fechas.js';
import { codigoSolicitud, unirNombres } from '../lib/texto.js';
import { emitirA } from '../realtime/socket.js';

/**
 * Vencimiento de solicitudes que nadie tomó.
 *
 * Cuando llega la hora de un paseo y la solicitud sigue publicada —porque
 * nadie se ofreció, o porque el dueño no llegó a elegir— deja de tener
 * sentido: ese paseo ya no puede ocurrir. Pasa a `vencida` y se avisa.
 *
 * **Es un barrido sobre el estado, no una alarma por solicitud.** La
 * diferencia importa: un temporizador armado al publicar se pierde si el
 * proceso se reinicia, y la solicitud se quedaría publicada para siempre.
 * Preguntando "¿cuáles ya pasaron de hora?" cada minuto, un servidor que
 * estuvo caído se pone al día solo en el primer barrido tras arrancar.
 *
 * **Sólo vence lo que sigue `publicada` y sin cuidador.** Una solicitud ya
 * aceptada cuya hora pasa es un paseo que va con retraso, no algo que cancelar
 * a espaldas de las dos partes.
 */

/** Cada cuánto se pregunta. Un minuto: la puntualidad es justamente el punto. */
const CADA_MS = 60_000;

/**
 * Vence las solicitudes cuya hora ya pasó. Devuelve cuántas.
 *
 * `ahora` se inyecta para poder comprobarlo sin esperar a que el reloj llegue.
 */
export async function vencerSolicitudes(ahora = new Date()): Promise<number> {
  const caducadas = await prisma.solicitud.findMany({
    where: {
      estado: EstadoServicio.publicada,
      cuidadorId: null,
      fechaHora: { lt: ahora },
    },
    include: {
      mascotas: { include: { mascota: { select: { nombre: true } } } },
      // A quién más hay que avisar: los que se ofrecieron y están esperando.
      intereses: { select: { cuidadorId: true } },
    },
  });

  for (const solicitud of caducadas) {
    const nombres = unirNombres(solicitud.mascotas.map((p) => p.mascota.nombre));
    const codigo = codigoSolicitud(solicitud.codigo);
    // Se le pasa el reloj del barrido y no el del sistema: el día relativo
    // —"Hoy", "Ayer"— tiene que medirse contra el momento en que vence, que es
    // el que la notificación está contando.
    const cuando = fechaHora(solicitud.fechaHora, ahora);

    await prisma.$transaction(async (tx) => {
      await tx.solicitud.update({
        where: { id: solicitud.id },
        data: {
          estado: EstadoServicio.vencida,
          awaitingConfirmation: false,
          eventos: { create: { estado: EstadoServicio.vencida } },
        },
      });

      // El dueño: por qué se venció, que es lo que no se ve en la etiqueta.
      await tx.notificacion.create({
        data: {
          usuarioId: solicitud.duenoId,
          tipo: TipoNotificacion.cancelada,
          titulo: `Nadie tomó tu solicitud de ${nombres}`,
          cuerpo: `${codigo} · era para ${cuando}. Puedes publicarla de nuevo con otra fecha.`,
          solicitudId: solicitud.id,
        },
      });

      // Y los cuidadores que se habían ofrecido: su hilo se cierra solo, y sin
      // esto se quedarían esperando una respuesta que ya no va a llegar.
      if (solicitud.intereses.length > 0) {
        await tx.notificacion.createMany({
          data: solicitud.intereses.map((i) => ({
            usuarioId: i.cuidadorId,
            tipo: TipoNotificacion.cancelada,
            titulo: `El paseo de ${nombres} ya no se hará`,
            cuerpo: `${codigo} · era para ${cuando} y el dueño no eligió cuidador.`,
            solicitudId: solicitud.id,
          })),
        });
      }
    });

    const avisados = [solicitud.duenoId, ...solicitud.intereses.map((i) => i.cuidadorId)];
    emitirA(avisados, { tipo: 'notificacion' });
    emitirA(avisados, { tipo: 'solicitud', solicitudId: solicitud.id });
  }

  return caducadas.length;
}

let temporizador: ReturnType<typeof setInterval> | null = null;

/**
 * Arranca el barrido y hace uno de inmediato.
 *
 * El primero no espera al intervalo a propósito: si el servidor estuvo apagado
 * durante la hora de varias solicitudes, lo correcto es ponerse al día al
 * arrancar y no un minuto después.
 */
export function iniciarVencimientos(): void {
  if (temporizador) return;

  const barrer = () => {
    void vencerSolicitudes().then(
      (cuantas) => {
        if (cuantas > 0) console.log(`  ${cuantas} solicitud(es) vencida(s)`);
      },
      (error: unknown) => {
        // Que un barrido falle no debe tumbar el servidor: el siguiente lo
        // vuelve a intentar sobre el mismo estado.
        console.error('  El barrido de vencimientos falló:', error);
      },
    );
  };

  barrer();
  temporizador = setInterval(barrer, CADA_MS);
}

export function detenerVencimientos(): void {
  if (!temporizador) return;
  clearInterval(temporizador);
  temporizador = null;
}
