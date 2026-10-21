import { errorRegla } from '../lib/errores.js';
import { enBolivia } from '../lib/fechas.js';

/**
 * El horario semanal del cuidador y los huecos que deja libres.
 *
 * **Ésta es la autoridad de la reserva dirigida**, igual que `status.ts` lo es
 * de las transiciones de estado. Todo lo de aquí son funciones puras sobre
 * enteros —minutos desde la medianoche— y eso es deliberado: la aritmética de
 * intervalos es donde viven los errores de este tipo de función, y así se puede
 * comprobar entera en `reglas.mts` sin base de datos ni servidor.
 *
 * El modelo es una **plantilla que se repite cada semana**: el cuidador declara
 * "los martes de 08:00 a 12:00" una vez y vale para todos los martes. Lo que el
 * dueño ve no es esa plantilla, sino lo que queda de ella después de restarle
 * los paseos que el cuidador ya tiene comprometidos.
 *
 * Nada de esto toca el mercado abierto. El mapa del cuidador le sigue mostrando
 * todas las solicitudes publicadas que tenga cerca, caigan o no en su horario:
 * el horario dice **cuándo se le puede pedir**, no cuándo se le permite
 * trabajar. Un cuidador que no configure nada no aparece en el buscador y no
 * pierde nada de lo que ya tenía.
 */

/** Un intervalo de minutos dentro de un día. `hastaMin` es exclusivo. */
export type Tramo = { desdeMin: number; hastaMin: number };

/** Un tramo con el día al que pertenece. 0 = domingo … 6 = sábado. */
export type TramoSemanal = Tramo & { diaSemana: number };

export const MINUTOS_POR_DIA = 24 * 60;

/** Días de la semana. 0 = domingo, la convención de `Date.getUTCDay()`. */
export const DIAS_SEMANA = 7;

/**
 * El tramo más corto que tiene sentido declarar.
 *
 * Son los mismos 30 minutos que `DURACION_MIN` de `requests.schemas.ts`: un
 * tramo más corto que el paseo más corto no puede albergar ningún paseo, así
 * que aceptarlo sería dejar al cuidador declarar disponibilidad que el
 * buscador nunca podría ofrecer.
 *
 * Está escrito aquí y no importado de ahí a propósito. `domain/` depende de
 * `lib/` y de `generated/`, nunca de un módulo, y hacer que dependiera de
 * `modules/requests` invertiría las capas. La igualdad entre los dos números la
 * fija una comprobación en `reglas.mts`, que es donde este proyecto ya ancla
 * las constantes que tienen que coincidir entre dos lados.
 */
export const TRAMO_MINIMO_MIN = 30;

/**
 * Lo que se reserva alrededor de cada paseo ya comprometido.
 *
 * Un cuidador no termina un paseo en Sarco a las 10:00 y empieza otro en Cala
 * Cala a las 10:00: tiene que devolver un perro, llegar a otra casa y recoger
 * al siguiente. Sin este margen el buscador ofrecería huecos que en la práctica
 * obligan a rechazar, y el dueño cargaría con un "no puedo" que la app podía
 * haber previsto.
 *
 * Se aplica **a los dos lados** del paseo, así que uno de 09:00 a 10:00 bloquea
 * de 08:30 a 10:30. Treinta minutos es lo que se tarda en cruzar el Cercado,
 * que es todo el área que cubre PetGo; si el proyecto saliera de Cochabamba
 * esto tendría que depender de la distancia y no ser una constante.
 */
export const MARGEN_ENTRE_PASEOS_MIN = 30;

// ── Validar y normalizar lo que declara el cuidador ─────────────────────────

/** "08:00". Para los mensajes de error y las etiquetas. */
export function minutosAHora(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Valida y ordena los tramos de **un** día, fundiendo los que se tocan.
 *
 * Fundir en vez de rechazar es una decisión de trato: quien declara 08:00–12:00
 * y 11:00–14:00 no está cometiendo un error que haya que señalarle, está
 * diciendo 08:00–14:00 de dos maneras. Y los que se tocan en el borde
 * —08:00–12:00 y 12:00–15:00— tienen que fundirse porque si no un paseo de
 * 11:30 a 12:30 no cabría en ninguno de los dos, aunque el cuidador esté
 * disponible todo ese rato.
 *
 * Lo que sí se rechaza es lo que no puede querer decir nada: un tramo
 * invertido, uno que se sale del día, o uno más corto que el paseo más corto.
 */
export function normalizarDia(tramos: readonly Tramo[]): Tramo[] {
  for (const t of tramos) {
    if (!Number.isInteger(t.desdeMin) || !Number.isInteger(t.hastaMin)) {
      throw errorRegla('Las horas del horario tienen que ser minutos enteros');
    }

    if (t.desdeMin < 0 || t.hastaMin > MINUTOS_POR_DIA) {
      throw errorRegla('Un tramo no puede salirse del día');
    }

    if (t.hastaMin <= t.desdeMin) {
      throw errorRegla(
        `El tramo que empieza a las ${minutosAHora(t.desdeMin)} termina antes de empezar`,
      );
    }

    if (t.hastaMin - t.desdeMin < TRAMO_MINIMO_MIN) {
      throw errorRegla(
        `Cada tramo tiene que durar al menos ${TRAMO_MINIMO_MIN} minutos, que es el paseo más corto`,
      );
    }
  }

  return unir(tramos);
}

/**
 * Ordena y funde. Los que se tocan por el borde cuentan como solapados.
 *
 * Es la operación de la que dependen las demás: `restar` y `huecosQueCaben`
 * dan por hecho que reciben tramos ordenados y disjuntos, y si no lo estuvieran
 * devolverían huecos duplicados.
 */
export function unir(tramos: readonly Tramo[]): Tramo[] {
  if (tramos.length === 0) return [];

  const orden = [...tramos].sort((a, b) => a.desdeMin - b.desdeMin);
  const unidos: Tramo[] = [{ ...orden[0]! }];

  for (const t of orden.slice(1)) {
    const ultimo = unidos.at(-1)!;

    // `<=` y no `<`: dos tramos que se tocan en el borde son uno solo.
    if (t.desdeMin <= ultimo.hastaMin) {
      ultimo.hastaMin = Math.max(ultimo.hastaMin, t.hastaMin);
    } else {
      unidos.push({ ...t });
    }
  }

  return unidos;
}

// ── Lo que queda libre ──────────────────────────────────────────────────────

/**
 * Un paseo comprometido, más el margen de traslado a cada lado.
 *
 * Se recorta al día porque un paseo de 23:45 no reserva hasta las 00:15 del día
 * siguiente: los tramos viven dentro de un día y un bloqueo que se saliera
 * dejaría a `restar` comparando números que no están en la misma escala. El
 * paseo del día siguiente, si lo hay, trae su propio bloqueo.
 */
export function conMargen(tramo: Tramo, margen = MARGEN_ENTRE_PASEOS_MIN): Tramo {
  return {
    desdeMin: Math.max(0, tramo.desdeMin - margen),
    hastaMin: Math.min(MINUTOS_POR_DIA, tramo.hastaMin + margen),
  };
}

/**
 * Lo que queda de `disponibles` al quitarle `ocupados`.
 *
 * Aritmética de intervalos y nada más: los dos lados se normalizan primero, así
 * que cada ocupado recorta como mucho el tramo en el que cae y puede partirlo
 * en dos —un paseo en medio de la mañana deja un hueco antes y otro después—.
 */
export function restar(
  disponibles: readonly Tramo[],
  ocupados: readonly Tramo[],
): Tramo[] {
  const bloqueos = unir(ocupados);
  let libres = unir(disponibles);

  for (const bloqueo of bloqueos) {
    const siguiente: Tramo[] = [];

    for (const libre of libres) {
      // Sin intersección: el tramo sobrevive entero.
      if (bloqueo.hastaMin <= libre.desdeMin || bloqueo.desdeMin >= libre.hastaMin) {
        siguiente.push(libre);
        continue;
      }

      // Lo que queda antes del bloqueo, si queda algo.
      if (bloqueo.desdeMin > libre.desdeMin) {
        siguiente.push({ desdeMin: libre.desdeMin, hastaMin: bloqueo.desdeMin });
      }

      // Y lo que queda después.
      if (bloqueo.hastaMin < libre.hastaMin) {
        siguiente.push({ desdeMin: bloqueo.hastaMin, hastaMin: libre.hastaMin });
      }
    }

    libres = siguiente;
  }

  return libres;
}

/**
 * Los huecos donde cabe un paseo de `duracionMin`.
 *
 * Filtra por largo, no parte en porciones: al dueño se le enseña el bloque
 * entero —"09:00 a 12:00, 3 h libres"— y es él quien elige a qué hora empieza
 * dentro de él. Partirlo en franjas de la duración pedida daría una lista de
 * horas de inicio arbitrarias y escondería que el hueco es más grande.
 */
export function huecosQueCaben(
  libres: readonly Tramo[],
  duracionMin: number,
): Tramo[] {
  return libres.filter((t) => t.hastaMin - t.desdeMin >= duracionMin);
}

/**
 * Lo que queda libre **a partir de una hora concreta**.
 *
 * Es lo que contesta la pregunta del buscador desde que dejó de preguntar por
 * franjas: no "¿tienes algo libre esta tarde?" sino "¿puedes empezar a las
 * 10:00?". La respuesta útil no es el bloque entero que contiene esa hora, es
 * lo que queda **desde ella** — porque el dueño ya decidió cuándo empieza, y lo
 * que le falta saber es hasta cuándo puede estirar el paseo.
 *
 * Devuelve `null` cuando la hora no cae en ningún hueco, o cuando cae tan al
 * final de uno que el paseo más corto ya no entra. Los dos casos son el mismo
 * para quien pregunta: a esa hora, no.
 *
 * Da por hecho que los huecos vienen unidos y disjuntos —lo que devuelve
 * `restar`— así que una hora cae en uno o en ninguno, nunca en dos.
 */
export function huecoDesdeLaHora(
  libres: readonly Tramo[],
  horaMin: number,
  duracionMin: number,
): Tramo | null {
  const bloque = libres.find((t) => t.desdeMin <= horaMin && t.hastaMin > horaMin);
  if (!bloque) return null;

  const desde = { desdeMin: horaMin, hastaMin: bloque.hastaMin };
  return desde.hastaMin - desde.desdeMin >= duracionMin ? desde : null;
}

/** Si un tramo cae, aunque sea en parte, dentro de otro. */
export function solapan(a: Tramo, b: Tramo): boolean {
  return a.desdeMin < b.hastaMin && b.desdeMin < a.hastaMin;
}

/** La parte de `tramo` que cae dentro de `ventana`, o `null` si no cae nada. */
export function recortar(tramo: Tramo, ventana: Tramo): Tramo | null {
  const desdeMin = Math.max(tramo.desdeMin, ventana.desdeMin);
  const hastaMin = Math.min(tramo.hastaMin, ventana.hastaMin);
  return hastaMin > desdeMin ? { desdeMin, hastaMin } : null;
}

// ── Del reloj de pared a los minutos, y al revés ────────────────────────────

/**
 * En qué minuto del día cae un instante, en hora de Cochabamba.
 *
 * Se lee con los getters UTC sobre el resultado de `enBolivia`, que es la
 * convención de `lib/fechas.ts`: el desplazamiento va dentro del timestamp, así
 * que es el reloj UTC el que marca la hora local. Con `getHours()` saldría la
 * hora corrida otra vez por la zona de la máquina.
 */
export function minutosDelDia(fecha: Date): number {
  const b = enBolivia(fecha);
  return b.getUTCHours() * 60 + b.getUTCMinutes();
}

/** Qué día de la semana es un instante en Cochabamba. 0 = domingo. */
export function diaSemanaDe(fecha: Date): number {
  return enBolivia(fecha).getUTCDay();
}

/**
 * El instante real que corresponde a un minuto del día de una fecha dada.
 *
 * Es la vuelta de `minutosDelDia`, y la que convierte el hueco que el dueño
 * tocó en el `fechaHora` que se guarda en la solicitud. Se construye desde la
 * medianoche boliviana de ese día para que no dependa de la zona del servidor.
 */
export function instanteDe(inicioDelDiaUtc: Date, minutos: number): Date {
  return new Date(inicioDelDiaUtc.getTime() + minutos * 60_000);
}

/**
 * El tramo que ocupa un paseo dentro de su día.
 *
 * Un paseo que cruza la medianoche se recorta al día en el que empieza: los
 * tramos viven dentro de un día, y el único efecto de recortarlo es que el
 * cuidador aparece libre de madrugada del día siguiente — un caso que la
 * ventana de 7 días y una duración máxima de 3 horas hacen casi imposible, y
 * que a cambio mantiene toda la aritmética en una sola escala.
 */
export function tramoDelPaseo(fechaHora: Date, duracionMin: number): TramoSemanal {
  const desdeMin = minutosDelDia(fechaHora);
  return {
    diaSemana: diaSemanaDe(fechaHora),
    desdeMin,
    hastaMin: Math.min(MINUTOS_POR_DIA, desdeMin + duracionMin),
  };
}
