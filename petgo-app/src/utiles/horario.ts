/**
 * Aritmética del horario del cuidador, sin dependencias.
 *
 * Espejo de `petgo-backend/src/domain/horario.ts`, que es la autoridad. Vive
 * aquí por el mismo motivo que `utiles/tarifa.ts`: el adaptador simulado
 * necesita calcular huecos igual que el servidor, y la vista previa del editor
 * necesita saber si un tramo es válido antes de mandarlo.
 *
 * **Si los dos se separan, el simulado y la API dan listas distintas para la
 * misma semana** — y eso en este proyecto ya escondió fallos más de una vez. La
 * igualdad la fija `pruebas/reglas.mts` de los dos lados con la misma tabla de
 * casos.
 */

/** Un intervalo de minutos dentro de un día. `hastaMin` es exclusivo. */
export type Tramo = { desdeMin: number; hastaMin: number };

export const MINUTOS_POR_DIA = 24 * 60;

/** 0 = domingo, la convención de `Date.getDay()`. */
export const DIAS_SEMANA = 7;

/**
 * El tramo más corto que tiene sentido declarar: el paseo más corto.
 *
 * Son los mismos 30 minutos que `DURACION_MIN` de `utiles/agenda.ts`, y la
 * igualdad la comprueba la suite — un tramo más corto que el paseo más corto es
 * disponibilidad que el buscador nunca podría ofrecer.
 */
export const TRAMO_MINIMO_MIN = 30;

/**
 * Lo que se reserva alrededor de cada paseo comprometido, a cada lado.
 *
 * Un cuidador no termina en Sarco a las 10:00 y empieza en Cala Cala a las
 * 10:00. Treinta minutos es lo que se tarda en cruzar el Cercado.
 */
export const MARGEN_ENTRE_PASEOS_MIN = 30;

/** "08:00". */
export function minutosAHora(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** "4 h" · "4 h 30 min" · "30 min". */
export function largoEnHoras(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

/**
 * Ordena y funde. Los que se tocan por el borde cuentan como solapados.
 *
 * Es la operación de la que dependen las demás: `restar` y `huecosQueCaben` dan
 * por hecho que reciben tramos ordenados y disjuntos.
 */
export function unir(tramos: readonly Tramo[]): Tramo[] {
  if (tramos.length === 0) return [];

  const orden = [...tramos].sort((a, b) => a.desdeMin - b.desdeMin);
  const unidos: Tramo[] = [{ ...orden[0] }];

  for (const t of orden.slice(1)) {
    const ultimo = unidos[unidos.length - 1];

    // `<=` y no `<`: dos tramos que se tocan son uno solo. Sin esto, un paseo
    // de 11:30 a 12:30 no cabría entre 08:00–12:00 y 12:00–15:00.
    if (t.desdeMin <= ultimo.hastaMin) {
      ultimo.hastaMin = Math.max(ultimo.hastaMin, t.hastaMin);
    } else {
      unidos.push({ ...t });
    }
  }

  return unidos;
}

/**
 * Por qué un tramo no vale, o `null` si vale.
 *
 * Devuelve el motivo en vez de lanzar, al contrario que el backend: aquí sirve
 * para pintar el error debajo del campo mientras se edita, y una excepción en
 * medio de un render no es una forma de decirle a nadie que se equivocó de hora.
 * Los textos son los mismos que los del servidor a propósito — si la validación
 * del cliente deja pasar algo, el usuario tiene que leer lo mismo después.
 */
export function problemaDelTramo(tramo: Tramo): string | null {
  if (!Number.isInteger(tramo.desdeMin) || !Number.isInteger(tramo.hastaMin)) {
    return 'Las horas del horario tienen que ser minutos enteros';
  }

  if (tramo.desdeMin < 0 || tramo.hastaMin > MINUTOS_POR_DIA) {
    return 'Un tramo no puede salirse del día';
  }

  if (tramo.hastaMin <= tramo.desdeMin) {
    return `El tramo que empieza a las ${minutosAHora(tramo.desdeMin)} termina antes de empezar`;
  }

  if (tramo.hastaMin - tramo.desdeMin < TRAMO_MINIMO_MIN) {
    return `Cada tramo tiene que durar al menos ${TRAMO_MINIMO_MIN} minutos, que es el paseo más corto`;
  }

  return null;
}

/** Valida y normaliza los tramos de un día. Lanza con el mismo texto que el servidor. */
export function normalizarDia(tramos: readonly Tramo[]): Tramo[] {
  for (const t of tramos) {
    const problema = problemaDelTramo(t);
    if (problema) throw new Error(problema);
  }
  return unir(tramos);
}

/** Un paseo comprometido más el margen de traslado, recortado al día. */
export function conMargen(tramo: Tramo, margen = MARGEN_ENTRE_PASEOS_MIN): Tramo {
  return {
    desdeMin: Math.max(0, tramo.desdeMin - margen),
    hastaMin: Math.min(MINUTOS_POR_DIA, tramo.hastaMin + margen),
  };
}

/** Lo que queda de `disponibles` al quitarle `ocupados`. */
export function restar(
  disponibles: readonly Tramo[],
  ocupados: readonly Tramo[],
): Tramo[] {
  const bloqueos = unir(ocupados);
  let libres = unir(disponibles);

  for (const bloqueo of bloqueos) {
    const siguiente: Tramo[] = [];

    for (const libre of libres) {
      if (bloqueo.hastaMin <= libre.desdeMin || bloqueo.desdeMin >= libre.hastaMin) {
        siguiente.push(libre);
        continue;
      }

      if (bloqueo.desdeMin > libre.desdeMin) {
        siguiente.push({ desdeMin: libre.desdeMin, hastaMin: bloqueo.desdeMin });
      }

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
 * Filtra por largo, no parte en porciones: el bloque se ofrece entero y el
 * dueño elige a qué hora empieza dentro de él.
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
 * Espejo de `huecoDesdeLaHora` del backend. Es lo que contesta la pregunta del
 * buscador: no "¿tienes algo libre esta tarde?" sino "¿puedes empezar a las
 * 10:00?". La respuesta útil no es el bloque entero que contiene esa hora, es
 * lo que queda desde ella — el dueño ya decidió cuándo empieza.
 *
 * `null` cuando la hora no cae en ningún hueco, o cuando cae tan al final de
 * uno que el paseo más corto ya no entra. Para quien pregunta son el mismo
 * caso: a esa hora, no.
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

/** La parte de `tramo` que cae dentro de `ventana`, o `null` si no cae nada. */
export function recortar(tramo: Tramo, ventana: Tramo): Tramo | null {
  const desdeMin = Math.max(tramo.desdeMin, ventana.desdeMin);
  const hastaMin = Math.min(tramo.hastaMin, ventana.hastaMin);
  return hastaMin > desdeMin ? { desdeMin, hastaMin } : null;
}

/**
 * En qué minuto del día cae una fecha, con los campos **locales**.
 *
 * Al contrario que el backend, que convierte a hora de Bolivia a mano porque
 * puede estar desplegado en cualquier región. El teléfono ya está en la zona del
 * usuario, así que `getHours()` es la hora que él ve — y convertir aquí la
 * desplazaría dos veces.
 */
export function minutosDelDia(fecha: Date): number {
  return fecha.getHours() * 60 + fecha.getMinutes();
}

/** Qué día de la semana es una fecha, en la zona del teléfono. 0 = domingo. */
export function diaSemanaDe(fecha: Date): number {
  return fecha.getDay();
}

/** Medianoche local del día de `fecha`. */
export function inicioDeDia(fecha: Date): Date {
  const d = new Date(fecha);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** El instante que corresponde a un minuto del día. */
export function instanteDe(inicio: Date, minutos: number): Date {
  return new Date(inicio.getTime() + minutos * 60_000);
}

/** El tramo que ocupa un paseo dentro de su día, recortado a medianoche. */
export function tramoDelPaseo(
  fechaHora: Date,
  duracionMin: number,
): Tramo & { diaSemana: number } {
  const desdeMin = minutosDelDia(fechaHora);
  return {
    diaSemana: diaSemanaDe(fechaHora),
    desdeMin,
    hastaMin: Math.min(MINUTOS_POR_DIA, desdeMin + duracionMin),
  };
}
