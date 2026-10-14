import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { asincrono, errorNoEncontrado } from '../../lib/errores.js';
import { haceCuanto } from '../../lib/fechas.js';
import { metrosEntre } from '../../lib/geo.js';
import { distancia } from '../../lib/texto.js';
import {
  compartiendoUbicacion,
  exigirPuedeCompartirUbicacion,
  exigirPuedeVerRecorrido,
  umbralDeMovimiento,
} from '../../domain/status.js';
import { exigirSesion, sesionDe } from '../../middleware/auth.js';
import { paramDe, validar } from '../../middleware/validar.js';
import { emitirA } from '../../realtime/socket.js';
import { buscarParaReglas } from '../requests/requests.repository.js';

/**
 * El recorrido del paseo.
 *
 * El cuidador sube las lecturas de su GPS mientras pasea y el dueño ve por
 * dónde va su perro. Al terminar, el recorrido se queda como constancia de que
 * el paseo se hizo.
 *
 * **Se escribe por HTTP y se avisa por socket.** Podría escribirse emitiendo
 * por el socket, que estaría abierto de todas formas, y no se hace por tres
 * razones: así la autorización es el mismo middleware y el mismo archivo de
 * reglas que el resto de la API en vez de una copia; así se prueba con curl
 * como todo lo demás; y así el teléfono puede **acumular puntos sin cobertura y
 * subirlos en lote después**, que en Cercado va a pasar. El socket se queda
 * haciendo lo único que hace bien, que es avisar hacia el cliente.
 */
export const rutasRecorrido = Router();

rutasRecorrido.use(exigirSesion);

const idSchema = z.object({ id: z.uuid() });

/**
 * Cuánto se tolera que el reloj del teléfono vaya adelantado.
 *
 * Una lectura "del futuro" no es un ataque, es un reloj mal puesto. Pero sin
 * tope, un teléfono con la fecha de 2030 metería un punto que gana la
 * comparación de "más reciente" para siempre y congelaría el recorrido.
 */
const DESFASE_TOLERADO_MS = 5 * 60_000;

/** Cuántas lecturas caben en un lote. */
const PUNTOS_POR_LOTE = 200;

const puntoSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Radio de error en metros, si el teléfono lo dio. */
  precision: z.number().nonnegative().max(100_000).optional(),
  medidoEn: z.coerce
    .date()
    .refine(
      (d) => d.getTime() <= Date.now() + DESFASE_TOLERADO_MS,
      'Esa lectura viene del futuro',
    ),
});

const lotePosicionesSchema = z.object({
  // El tope existe porque el lote llega de un buffer: a una lectura cada quince
  // segundos, doscientos puntos son casi una hora de paseo acumulada.
  puntos: z.array(puntoSchema).min(1).max(PUNTOS_POR_LOTE),
});

type LotePosiciones = z.infer<typeof lotePosicionesSchema>;
export type Punto = LotePosiciones['puntos'][number];

/**
 * Descarta lo que no aporta al recorrido.
 *
 * Dos filtros, y ninguno de los dos es cosmético:
 *
 * - **Lo viejo.** El lote puede llegar tarde y desordenado, así que se ignora
 *   todo lo que no sea posterior a la última lectura guardada. Sin esto, un
 *   lote reenviado dibujaría una línea que vuelve atrás.
 * - **El temblor.** Un teléfono quieto salta unos metros en cada lectura. Un
 *   cuidador parado en un semáforo generaría un garabato y una fila por
 *   lectura, para no decir nada. El umbral no es fijo: lo pone cada lectura con
 *   su propia precisión, así que se aprieta donde la señal es sucia y se suelta
 *   donde es limpia. Ver `umbralDeMovimiento`.
 */
export function depurar(
  puntos: readonly Punto[],
  ultimoGuardado: { lat: number; lng: number; medidoEn: Date } | null,
): Punto[] {
  const enOrden = [...puntos].sort((a, b) => a.medidoEn.getTime() - b.medidoEn.getTime());

  const aceptados: Punto[] = [];
  let referencia = ultimoGuardado;

  for (const punto of enOrden) {
    if (referencia && punto.medidoEn.getTime() <= referencia.medidoEn.getTime()) continue;
    if (
      referencia &&
      metrosEntre(referencia, punto) < umbralDeMovimiento(punto.precision)
    ) {
      continue;
    }

    aceptados.push(punto);
    referencia = punto;
  }

  return aceptados;
}

/**
 * `POST /api/requests/:id/positions` — el cuidador sube un lote de lecturas.
 *
 * Devuelve cuántas se guardaron de verdad, que casi nunca son todas: entre el
 * filtro de temblor y el de orden, un cuidador parado sube diez puntos y se
 * guardan cero. El teléfono usa ese número para nada, pero hace que el
 * comportamiento se pueda comprobar desde fuera.
 */
rutasRecorrido.post(
  '/:id/positions',
  validar(idSchema, 'params'),
  validar(lotePosicionesSchema, 'body'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const solicitudId = paramDe(req, 'id');
    const { puntos } = req.body as LotePosiciones;

    const solicitud = await buscarParaReglas(solicitudId);
    if (!solicitud) throw errorNoEncontrado('No encontramos esta solicitud');

    exigirPuedeCompartirUbicacion(solicitud, usuarioId);

    const ultimo = await prisma.posicionServicio.findFirst({
      where: { solicitudId },
      orderBy: { medidoEn: 'desc' },
      select: { lat: true, lng: true, medidoEn: true },
    });

    const aceptados = depurar(puntos, ultimo);

    if (aceptados.length > 0) {
      // `skipDuplicates` con el único de (solicitud, medidoEn) es lo que hace la
      // subida reintentable: un lote que ya había llegado no duplica nada.
      await prisma.posicionServicio.createMany({
        data: aceptados.map((p) => ({
          solicitudId,
          lat: p.lat,
          lng: p.lng,
          precision: p.precision ?? null,
          medidoEn: p.medidoEn,
        })),
        skipDuplicates: true,
      });

      // Sólo al dueño: el cuidador acaba de mandar esto, ya lo sabe. Y no se le
      // manda el punto por el socket, sólo el aviso — así quien autoriza el dato
      // sigue siendo el GET de abajo y no hay una segunda copia de la regla.
      emitirA([solicitud.duenoId], { tipo: 'posicion', solicitudId });
    }

    res.json({
      datos: { guardados: aceptados.length, recibidos: puntos.length },
      toast: '',
    });
  }),
);

/**
 * `GET /api/requests/:id/track` — el recorrido, para las dos partes.
 *
 * El cuidador también lo ve, y a propósito: lo correcto cuando se está
 * compartiendo la ubicación de alguien es que esa persona pueda ver exactamente
 * qué se compartió.
 */
rutasRecorrido.get(
  '/:id/track',
  validar(idSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const solicitudId = paramDe(req, 'id');

    const solicitud = await buscarParaReglas(solicitudId);
    if (!solicitud) throw errorNoEncontrado('No encontramos esta solicitud');

    exigirPuedeVerRecorrido(solicitud, usuarioId);

    const filas = await prisma.posicionServicio.findMany({
      where: { solicitudId },
      orderBy: { medidoEn: 'asc' },
      select: { lat: true, lng: true, medidoEn: true },
    });

    const ahora = new Date();
    const puntos = filas.map((f) => ({ lat: f.lat, lng: f.lng }));
    const ultimo = filas.at(-1) ?? null;

    /**
     * Los metros se suman en JavaScript y no con `ST_Length` de PostGIS.
     *
     * PostGIS sería más exacto —mide sobre el elipsoide y no sobre una esfera—,
     * pero la diferencia en un paseo de dos kilómetros son unos seis metros,
     * muy por debajo de la incertidumbre que ya trae cada lectura del GPS. A
     * cambio, sumar aquí deja la lectura en una consulta normal de Prisma y
     * hace que el cálculo se pueda probar sin base de datos.
     */
    let metros = 0;
    for (let i = 1; i < filas.length; i += 1) {
      metros += metrosEntre(filas[i - 1]!, filas[i]!);
    }

    res.json({
      puntos,
      ultimo: ultimo ? { lat: ultimo.lat, lng: ultimo.lng } : null,
      metros,
      metrosEtiqueta: distancia(metros),
      /** "Hace 40 s" se dice "Ahora"; a partir del minuto, los minutos. */
      ultimaSenalEtiqueta: ultimo ? haceCuanto(ultimo.medidoEn, ahora) : null,
      /**
       * Si el cuidador *debería* estar emitiendo ahora mismo.
       *
       * Lo manda el servidor en vez de que la app lo deduzca del estado porque
       * es la misma regla que autoriza la escritura, y de los dos lados tiene
       * que ser la misma: el cuidador la usa para saber si encender el GPS y el
       * dueño para saber si un hueco en la línea es falta de señal o que el
       * paseo ya terminó.
       */
      compartiendo: compartiendoUbicacion(solicitud),
    });
  }),
);
