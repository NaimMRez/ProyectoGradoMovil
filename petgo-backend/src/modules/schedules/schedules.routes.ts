import { Router } from 'express';
import { z } from 'zod';
import { Rol } from '../../generated/prisma/enums.js';
import {
  MINUTOS_POR_DIA,
  minutosAHora,
  normalizarDia,
  type Tramo,
} from '../../domain/horario.js';
import { DIAS_LARGOS } from '../../lib/texto.js';
import { prisma } from '../../lib/prisma.js';
import { asincrono, errorProhibido } from '../../lib/errores.js';
import { exigirSesion, sesionDe } from '../../middleware/auth.js';
import { validar } from '../../middleware/validar.js';

/**
 * El horario semanal del cuidador: el suyo, para leerlo y reemplazarlo.
 *
 * Aparte de `carers.routes.ts` porque son dos cosas distintas con dos públicos
 * distintos. Esto es "mi agenda", sólo la ve y la escribe su dueño. Aquello es
 * "qué cuidadores tienen hueco", que lo consultan los dueños y donde el horario
 * ya viene masticado en bloques libres.
 *
 * **Se reemplaza entero, no se parchea tramo a tramo.** El editor de la app
 * tiene la semana completa delante y manda la semana completa: con operaciones
 * por tramo haría falta que el cliente llevara los ids de cada fila y que el
 * servidor resolviera qué cambió, para un formulario que de todas formas se
 * guarda de una vez. Reemplazar dentro de una transacción es además idempotente
 * — reintentar el mismo guardado deja lo mismo.
 */
export const rutasHorario = Router();

rutasHorario.use(exigirSesion);

/**
 * Cuántos tramos admite un día.
 *
 * Seis son de sobra para cualquier agenda real —mañana, tarde y noche con sus
 * descansos son tres— y el tope existe para que nadie pueda mandar diez mil
 * filas en una petición.
 */
const TRAMOS_POR_DIA_MAX = 6;

const tramoSchema = z.object({
  desdeMin: z.number().int().min(0).max(MINUTOS_POR_DIA),
  hastaMin: z.number().int().min(0).max(MINUTOS_POR_DIA),
});

const horarioSchema = z.object({
  dias: z
    .array(
      z.object({
        diaSemana: z.number().int().min(0).max(6),
        tramos: z.array(tramoSchema).max(TRAMOS_POR_DIA_MAX),
      }),
    )
    .max(7)
    // Un mismo día dos veces en la misma petición no es un error de dedo del
    // usuario: es un cliente mal escrito, y aceptarlo dejaría que el segundo
    // pisara al primero sin que nadie se enterara de cuál ganó.
    .refine(
      (dias) => new Set(dias.map((d) => d.diaSemana)).size === dias.length,
      'Un día no puede venir dos veces',
    ),
});

type Horario = z.infer<typeof horarioSchema>;

/** Un tramo tal como lo pinta la app, con sus horas ya escritas. */
function serializarTramo(t: Tramo) {
  return {
    desdeMin: t.desdeMin,
    hastaMin: t.hastaMin,
    // Las etiquetas las redacta el servidor, igual que todas las demás: la app
    // no compone horas.
    desdeEtiqueta: minutosAHora(t.desdeMin),
    hastaEtiqueta: minutosAHora(t.hastaMin),
    rangoEtiqueta: `${minutosAHora(t.desdeMin)} a ${minutosAHora(t.hastaMin)}`,
  };
}

type FilaHorario = { diaSemana: number; desdeMin: number; hastaMin: number };

/**
 * La semana entera, con sus siete días siempre presentes.
 *
 * Los días sin tramos van con la lista vacía y no se omiten: el editor dibuja
 * siete filas, y que el servidor mande sólo los días configurados obligaría al
 * cliente a rellenar los huecos — o sea, a saber cuántos días tiene una semana,
 * que es conocimiento que no le toca a él.
 */
function serializarSemana(filas: readonly FilaHorario[]) {
  const porDia = new Map<number, Tramo[]>();
  for (const f of filas) {
    const lista = porDia.get(f.diaSemana) ?? [];
    lista.push({ desdeMin: f.desdeMin, hastaMin: f.hastaMin });
    porDia.set(f.diaSemana, lista);
  }

  const dias = DIAS_LARGOS.map((etiqueta, diaSemana) => {
    const tramos = (porDia.get(diaSemana) ?? []).sort((a, b) => a.desdeMin - b.desdeMin);
    const minutos = tramos.reduce((suma, t) => suma + (t.hastaMin - t.desdeMin), 0);

    return {
      diaSemana,
      etiqueta,
      tramos: tramos.map(serializarTramo),
      /** "Sin horario" · "4 h disponibles". Es lo que lleva cada fila cerrada. */
      resumenEtiqueta:
        tramos.length === 0 ? 'Sin horario' : `${horasEtiqueta(minutos)} disponibles`,
    };
  });

  const totalMin = filas.reduce((suma, f) => suma + (f.hastaMin - f.desdeMin), 0);

  return {
    dias,
    configurado: filas.length > 0,
    totalEtiqueta:
      filas.length === 0
        ? 'Todavía no configuraste tu horario'
        : `${horasEtiqueta(totalMin)} a la semana`,
  };
}

/** "4 h" · "4 h 30 min" · "30 min". */
function horasEtiqueta(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

/**
 * Sólo los cuidadores tienen horario.
 *
 * Se decide con el rol del token, y eso es seguro aquí porque **el rol se elige
 * en el registro y no cambia**: no hay endpoint que lo mueva, tal como
 * documenta `auth.routes.ts`. Lo que el rol del token nunca decide son los
 * permisos sobre una solicitud concreta — eso sigue siendo de `domain/status.ts`
 * contra la fila.
 */
function exigirCuidador(rol: Rol) {
  if (rol !== Rol.cuidador) {
    throw errorProhibido('Sólo los cuidadores tienen horario de disponibilidad');
  }
}

/** `GET /api/schedule` — su propia semana. */
rutasHorario.get(
  '/',
  asincrono(async (req, res) => {
    const { usuarioId, rol } = sesionDe(req);
    exigirCuidador(rol);

    const filas = await prisma.horarioCuidador.findMany({
      where: { cuidadorId: usuarioId },
      select: { diaSemana: true, desdeMin: true, hastaMin: true },
      orderBy: [{ diaSemana: 'asc' }, { desdeMin: 'asc' }],
    });

    res.json(serializarSemana(filas));
  }),
);

/**
 * `PATCH /api/schedule` — la reemplaza entera.
 *
 * PATCH y no PUT aunque el cuerpo sea la semana completa: es el verbo que usa
 * todo el proyecto para actualizar —`PATCH /pets/:id`— y el cliente de la app
 * sólo conoce GET, POST, PATCH y DELETE. Meter un quinto verbo para un
 * endpoint obligaría a tocar el cliente, el contrato y el simulado, y lo que
 * se gana es una precisión semántica que aquí nadie consume.
 */
rutasHorario.patch(
  '/',
  validar(horarioSchema, 'body'),
  asincrono(async (req, res) => {
    const { usuarioId, rol } = sesionDe(req);
    exigirCuidador(rol);

    const { dias } = req.body as Horario;

    // Se normaliza **antes** de tocar la base: `normalizarDia` valida y funde
    // los tramos que se solapan, y es quien da los mensajes en español. Si
    // alguno está mal, la transacción no llega a abrirse y el horario anterior
    // sigue intacto.
    const filas = dias.flatMap((dia) =>
      normalizarDia(dia.tramos).map((t) => ({
        cuidadorId: usuarioId,
        diaSemana: dia.diaSemana,
        desdeMin: t.desdeMin,
        hastaMin: t.hastaMin,
      })),
    );

    const guardadas = await prisma.$transaction(async (tx) => {
      await tx.horarioCuidador.deleteMany({ where: { cuidadorId: usuarioId } });

      if (filas.length > 0) {
        await tx.horarioCuidador.createMany({ data: filas });
      }

      return tx.horarioCuidador.findMany({
        where: { cuidadorId: usuarioId },
        select: { diaSemana: true, desdeMin: true, hastaMin: true },
        orderBy: [{ diaSemana: 'asc' }, { desdeMin: 'asc' }],
      });
    });

    const semana = serializarSemana(guardadas);

    res.json({
      datos: semana,
      toast:
        guardadas.length === 0
          ? 'Horario vacío · no te van a llegar pedidos directos'
          : `Horario guardado · ${semana.totalEtiqueta}`,
    });
  }),
);
