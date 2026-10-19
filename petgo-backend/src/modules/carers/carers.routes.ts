import { Router } from 'express';
import { z } from 'zod';
import { Rol } from '../../generated/prisma/enums.js';
import {
  diaSemanaDe,
  esFranja,
  FRANJAS,
  minutosAHora,
  type Franja,
} from '../../domain/horario.js';
import { metrosEntre } from '../../lib/geo.js';
import { DIAS_LARGOS } from '../../lib/texto.js';
import { prisma } from '../../lib/prisma.js';
import { asincrono, errorNoEncontrado } from '../../lib/errores.js';
import { inicioDelDia, inicioDelDiaBoliviano } from '../../lib/fechas.js';
import { exigirSesion, sesionDe } from '../../middleware/auth.js';
import { consultaDe, paramDe, validar } from '../../middleware/validar.js';
import { DURACION_MAX, DURACION_MIN, DURACION_PASO } from '../requests/requests.schemas.js';
import {
  buscarCuidadores,
  CAMPOS_CUIDADOR,
  DIAS_PROYECTADOS,
  huecosDeCuidador,
  serializarCuidador,
} from './carers.service.js';

/**
 * Encontrar cuidadores por cuándo tienen hueco.
 *
 * Es la puerta de la reserva dirigida, y está puesta sobre el **cuándo** y no
 * sobre el quién a propósito: el dueño no conoce a los cuidadores del Cercado,
 * así que una lista de nombres no le dice nada. Lo que sabe es que el martes por
 * la tarde no va a estar en casa.
 *
 * Nada de aquí toca el mercado abierto. El mapa del cuidador le sigue mostrando
 * todas las solicitudes publicadas que tenga cerca, caigan o no en su horario.
 */
export const rutasCuidadores = Router();

rutasCuidadores.use(exigirSesion);

/**
 * La duración, para medir si el paseo cabe en el hueco.
 *
 * Es la misma rejilla que al publicar, y por el mismo motivo: si el buscador
 * admitiera 50 minutos, ofrecería huecos para un paseo que después el formulario
 * no dejaría pedir.
 */
const duracionSchema = z.coerce
  .number()
  .int()
  .min(DURACION_MIN)
  .max(DURACION_MAX)
  .refine((v) => (v - DURACION_MIN) % DURACION_PASO === 0, {
    message: `La duración va en tramos de ${DURACION_PASO} minutos`,
  })
  .default(DURACION_MIN);

const busquedaSchema = z.object({
  /**
   * El día, como `YYYY-MM-DD` en **calendario boliviano**.
   *
   * No se usa `z.coerce.date()`: ése lee la fecha suelta como medianoche UTC,
   * que en Cochabamba son las 20:00 del día anterior, y el buscador acabaría
   * devolviendo los huecos del lunes cuando le piden el martes — sin error, con
   * una lista vacía indistinguible de "nadie tiene hueco". Ya pasó mientras se
   * escribía esto.
   *
   * Tiene que caer además dentro del horizonte que se proyecta: fuera de él no
   * hay huecos calculados que devolver.
   */
  fecha: z
    .string()
    .transform((v, ctx) => {
      const dia = inicioDelDiaBoliviano(v);
      if (!dia) {
        ctx.addIssue({ code: 'custom', message: 'La fecha va como AAAA-MM-DD' });
        return z.NEVER;
      }
      return dia;
    })
    .refine((d) => {
      const dia = inicioDelDia(d).getTime();
      const hoy = inicioDelDia(new Date()).getTime();
      const ultimo = hoy + (DIAS_PROYECTADOS - 1) * 24 * 60 * 60 * 1000;
      return dia >= hoy && dia <= ultimo;
    }, `Sólo se puede buscar dentro de los próximos ${DIAS_PROYECTADOS} días`),

  franja: z
    .string()
    .refine(esFranja, 'La franja es mañana, tarde o noche')
    .transform((v) => v as Franja),

  duracionMin: duracionSchema,
});

type Busqueda = z.infer<typeof busquedaSchema>;

/** Dónde está el dueño, para medir distancias. Nulo si nunca la guardó. */
async function origenDe(usuarioId: string) {
  const yo = await prisma.usuario.findUnique({
    where: { id: usuarioId },
    select: { lat: true, lng: true },
  });

  if (!yo || yo.lat === null || yo.lng === null) return null;
  return { lat: yo.lat, lng: yo.lng };
}

/**
 * `GET /api/carers/search` — quién tiene hueco ese día en esa franja.
 *
 * Va antes de `/:id` porque Express resuelve por orden: con `/:id` delante,
 * "search" entraría como identificador.
 */
rutasCuidadores.get(
  '/search',
  validar(busquedaSchema, 'query'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    // `consultaDe` y no `req.query`: en Express 5 la query es de sólo
    // lectura, así que `validar` deja lo convertido en `req.consulta`.
    // Leyendo `req.query` llegan las cadenas sin pasar por el esquema —
    // `fecha` como texto en vez de Date— y el cálculo revienta.
    const { fecha, franja, duracionMin } = consultaDe<Busqueda>(req);

    const cuidadores = await buscarCuidadores({
      fecha,
      franja: { ...FRANJAS[franja], nombre: franja },
      duracionMin,
      origen: await origenDe(usuarioId),
    });

    res.json({
      cuidadores,
      /** Lo que se preguntó, redactado, para que la pantalla no lo recomponga. */
      /**
       * Lo que se preguntó, en los términos en que se preguntó.
       *
       * **Sin las horas de la franja.** "mañana" va de 00:00 a 12:00 porque las
       * tres franjas parten el día entero y así ningún horario queda fuera de
       * toda búsqueda, pero anunciar "mañana (00:00 a 12:00)" hace pensar que
       * alguien pasea perros a medianoche. El nombre de la franja ya dice lo
       * que el dueño eligió; los bordes son de la implementación.
       *
       * `diaSemanaDe` y no `getUTCDay()` sobre `inicioDelDia`: aquél pasa por
       * `enBolivia` antes de leer, y éste devuelve un instante UTC real —las
       * 04:00 UTC de ese día— cuyo día UTC coincide con el boliviano sólo por
       * suerte. Es la trampa que documenta `lib/fechas.ts`.
       */
      busquedaEtiqueta: `${DIAS_LARGOS[diaSemanaDe(fecha)]} por la ${franja}`,
      vacioEtiqueta:
        'Ningún cuidador tiene ese rato libre. Prueba otra franja u otro día.',
    });
  }),
);

/**
 * `GET /api/carers/:id` — su perfil, su semana declarada y sus huecos.
 *
 * Devuelve las dos cosas porque responden a preguntas distintas: la plantilla
 * dice "los martes trabaja de mañana", que es lo que el dueño quiere saber para
 * volver; los huecos dicen qué queda libre de verdad esta semana, ya con los
 * paseos comprometidos descontados.
 */
rutasCuidadores.get(
  '/:id',
  validar(z.object({ id: z.uuid() }), 'params'),
  validar(z.object({ duracionMin: duracionSchema }), 'query'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const id = paramDe(req, 'id');
    const { duracionMin } = consultaDe<{ duracionMin: number }>(req);

    const cuidador = await prisma.usuario.findUnique({
      where: { id },
      select: CAMPOS_CUIDADOR,
    });

    // El mismo 404 para "no existe" y para "no es cuidador": distinguirlos
    // confirmaría a quien pregunta que esa cuenta existe.
    if (!cuidador || cuidador.rol !== Rol.cuidador) {
      throw errorNoEncontrado('No encontramos a este cuidador');
    }

    const [horario, dias, origen] = await Promise.all([
      prisma.horarioCuidador.findMany({
        where: { cuidadorId: id },
        select: { diaSemana: true, desdeMin: true, hastaMin: true },
        orderBy: [{ diaSemana: 'asc' }, { desdeMin: 'asc' }],
      }),
      huecosDeCuidador(id, duracionMin),
      origenDe(usuarioId),
    ]);

    const metros =
      origen && cuidador.lat !== null && cuidador.lng !== null
        ? metrosEntre(origen, { lat: cuidador.lat, lng: cuidador.lng })
        : null;

    res.json({
      cuidador: serializarCuidador(cuidador, metros),
      semana: DIAS_LARGOS.map((etiqueta, diaSemana) => {
        const tramos = horario.filter((h) => h.diaSemana === diaSemana);
        return {
          diaSemana,
          etiqueta,
          tramos: tramos.map((t) => ({
            desdeMin: t.desdeMin,
            hastaMin: t.hastaMin,
            rangoEtiqueta: `${minutosAHora(t.desdeMin)} a ${minutosAHora(t.hastaMin)}`,
          })),
        };
      }),
      dias,
      configurado: horario.length > 0,
      vacioEtiqueta:
        horario.length === 0
          ? 'Este cuidador todavía no publicó su horario'
          : 'No le queda nada libre esta semana para un paseo de esa duración',
    });
  }),
);
