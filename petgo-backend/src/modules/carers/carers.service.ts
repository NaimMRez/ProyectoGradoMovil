import { EstadoServicio, Rol } from '../../generated/prisma/enums.js';
import {
  conMargen,
  diaSemanaDe,
  huecoDesdeLaHora,
  huecosQueCaben,
  instanteDe,
  minutosAHora,
  minutosDelDia,
  recortar,
  restar,
  tramoDelPaseo,
  type Tramo,
} from '../../domain/horario.js';
import { estrellasDibujadas, reputacionDe } from '../../domain/reputacion.js';
import { metrosEntre } from '../../lib/geo.js';
import { diaRelativo, fechaHora, inicioDelDia } from '../../lib/fechas.js';
import { distancia, metaUsuario, primerNombre } from '../../lib/texto.js';
import { prisma } from '../../lib/prisma.js';

/**
 * Qué huecos libres tiene un cuidador, y qué cuidadores tienen hueco.
 *
 * Toda la aritmética vive en `domain/horario.ts` y está comprobada ahí sin base
 * de datos. Lo de este archivo es lo otro: traer las filas que hacen falta,
 * proyectar la plantilla semanal sobre los siete días concretos que el dueño
 * puede elegir, y redactar las etiquetas.
 *
 * **Los siete días no son casualidad.** `DIAS_MAXIMOS` ya limitaba la agenda a
 * una semana, así que proyectar la plantilla sobre esa ventana hace que el dueño
 * vea cada día de la semana exactamente una vez. La rejilla semanal y la
 * ventana de agenda coinciden sin que haya que inventar nada.
 */

/**
 * Los estados en los que el cuidador ya está comprometido.
 *
 * `propuesta` cuenta, y es la decisión que más se nota: una propuesta sin
 * responder **bloquea el hueco**. Si no lo hiciera, dos dueños podrían pedir la
 * misma hora, el cuidador aceptar las dos y acabar con dos perros en sitios
 * distintos a la vez. El precio es que una propuesta que nadie contesta
 * mantiene el hueco ocupado hasta que vence; el trabajo de `vencimientos.ts` la
 * cierra al llegar su hora.
 *
 * `publicada` no está porque todavía no tiene cuidador, y los terminales
 * tampoco porque ya no comprometen a nadie.
 */
const COMPROMETIDOS = [
  EstadoServicio.propuesta,
  EstadoServicio.aceptada,
  EstadoServicio.enCamino,
  EstadoServicio.proceso,
] as const;

/** Cuántos días por delante se proyecta la plantilla. Hoy y los seis siguientes. */
export const DIAS_PROYECTADOS = 7;

const DIA_MS = 24 * 60 * 60 * 1000;

/** Un día concreto con lo que le queda libre. */
export type DiaConHuecos = {
  /** Medianoche boliviana de ese día, como instante real. */
  inicio: Date;
  diaSemana: number;
  fechaEtiqueta: string;
  huecos: {
    desdeMin: number;
    hastaMin: number;
    /** El instante real en que empieza el hueco. Es lo que la app manda al pedir. */
    desde: string;
    rangoEtiqueta: string;
    largoEtiqueta: string;
  }[];
};

/** "3 h libres" · "45 min libres". */
function largoEtiqueta(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m} min libres`;
  if (m === 0) return `${h} h libres`;
  return `${h} h ${m} min libres`;
}

type FilaHorario = { cuidadorId: string; diaSemana: number; desdeMin: number; hastaMin: number };
type FilaPaseo = { cuidadorId: string | null; fechaHora: Date; duracionMin: number };

/**
 * Los días del calendario sobre los que se proyecta, desde hoy.
 *
 * Se suman días de 24 horas exactas y eso es correcto **porque Bolivia no tiene
 * horario de verano**: en un país con cambio de hora, dos de estas sumas al año
 * caerían a las 23:00 o a la 01:00 del día siguiente.
 */
function diasDelHorizonte(ahora: Date): Date[] {
  const hoy = inicioDelDia(ahora);
  return Array.from(
    { length: DIAS_PROYECTADOS },
    (_, i) => new Date(hoy.getTime() + i * DIA_MS),
  );
}

/**
 * Proyecta la plantilla de un cuidador sobre los próximos siete días.
 *
 * Tres cosas recortan lo que declaró, en este orden:
 *
 * 1. Los paseos que ya tiene comprometidos, **con el margen de traslado**.
 * 2. El pasado: hoy, lo que ya pasó no es un hueco. El hueco se recorta a
 *    partir de ahora en vez de descartarse entero, para que a las 10:00 un
 *    horario de 08:00 a 14:00 siga ofreciendo de 10:00 a 14:00.
 * 3. La duración pedida: un hueco donde el paseo no cabe no es un hueco.
 */
function proyectar(
  horario: readonly FilaHorario[],
  paseos: readonly FilaPaseo[],
  duracionMin: number,
  ahora: Date,
): DiaConHuecos[] {
  const minutosAhora = minutosDelDia(ahora);
  const hoy = inicioDelDia(ahora).getTime();

  return diasDelHorizonte(ahora).map((inicio) => {
    const diaSemana = diaSemanaDe(inicio);

    const plantilla: Tramo[] = horario
      .filter((h) => h.diaSemana === diaSemana)
      .map((h) => ({ desdeMin: h.desdeMin, hastaMin: h.hastaMin }));

    // Los paseos de **ese** día del calendario, no de ese día de la semana: el
    // horizonte sólo tiene un martes, pero filtrar por día de la semana haría
    // que un paseo de hoy bloqueara el mismo hueco dentro de siete días si la
    // ventana llegara a repetir día.
    const bloqueos = paseos
      .filter((p) => inicioDelDia(p.fechaHora).getTime() === inicio.getTime())
      .map((p) => conMargen(tramoDelPaseo(p.fechaHora, p.duracionMin)));

    let libres = restar(plantilla, bloqueos);

    if (inicio.getTime() === hoy) {
      libres = libres
        .map((t) => recortar(t, { desdeMin: minutosAhora, hastaMin: 24 * 60 }))
        .filter((t): t is Tramo => t !== null);
    }

    return {
      inicio,
      diaSemana,
      fechaEtiqueta: diaRelativo(inicio, ahora),
      huecos: huecosQueCaben(libres, duracionMin).map((t) => {
        const desde = instanteDe(inicio, t.desdeMin);
        return {
          desdeMin: t.desdeMin,
          hastaMin: t.hastaMin,
          desde: desde.toISOString(),
          rangoEtiqueta: `${minutosAHora(t.desdeMin)} a ${minutosAHora(t.hastaMin)}`,
          largoEtiqueta: largoEtiqueta(t.hastaMin - t.desdeMin),
        };
      }),
    };
  });
}

/**
 * Lo que se le manda al dueño de un cuidador que no conoce.
 *
 * **Sin correo ni teléfono, a propósito.** `CAMPOS_PUBLICOS` de `auth.routes.ts`
 * sí los lleva, y está bien donde se usa: la contraparte de un servicio ya
 * acordado tiene que poder llamar. Pero esto es un directorio de desconocidos,
 * y serializar con aquél le daría el teléfono de todos los cuidadores del
 * Cercado a cualquiera que se registre como dueño. El contacto aparece cuando
 * hay relación — una propuesta aceptada— y no antes.
 *
 * Tampoco van `lat`, `lng` ni `direccion`: se usan aquí dentro para medir la
 * distancia y no salen de este archivo.
 */
export const CAMPOS_CUIDADOR = {
  id: true,
  nombre: true,
  fotoUrl: true,
  zona: true,
  rol: true,
  paseosCompletados: true,
  calificacionSuma: true,
  calificacionConteo: true,
  lat: true,
  lng: true,
} as const;

type FilaCuidador = {
  id: string;
  nombre: string;
  fotoUrl: string | null;
  zona: string;
  rol: Rol;
  paseosCompletados: number | null;
  calificacionSuma: number;
  calificacionConteo: number;
  lat: number | null;
  lng: number | null;
};

export function serializarCuidador(c: FilaCuidador, metros: number | null) {
  return {
    id: c.id,
    nombre: c.nombre,
    primerNombre: primerNombre(c.nombre),
    fotoUrl: c.fotoUrl,
    zona: c.zona,
    paseosCompletados: c.paseosCompletados,
    metaEtiqueta: metaUsuario(c.nombre, c.rol, c.paseosCompletados),
    /**
     * La nota, que en el buscador es la mitad de la decisión.
     *
     * Aquí es donde más importa: el dueño está comparando desconocidos, y los
     * paseos completados solos no distinguen al que hace treinta bien del que
     * hace treinta mal.
     */
    calificacion: reputacionDe(c),
    // Nula cuando el dueño no guardó su ubicación: sin punto de referencia no
    // hay distancia que medir, y poner cero sería mentir.
    distanciaEtiqueta: metros === null ? null : distancia(metros),
  };
}

/** Los huecos de un cuidador concreto, para su pantalla de perfil. */
export async function huecosDeCuidador(
  cuidadorId: string,
  duracionMin: number,
  ahora = new Date(),
): Promise<DiaConHuecos[]> {
  const [horario, paseos] = await Promise.all([
    prisma.horarioCuidador.findMany({
      where: { cuidadorId },
      select: { cuidadorId: true, diaSemana: true, desdeMin: true, hastaMin: true },
    }),
    paseosComprometidos([cuidadorId], ahora),
  ]);

  return proyectar(horario, paseos, duracionMin, ahora);
}

/**
 * ¿Cabe este paseo en algún hueco libre de este cuidador?
 *
 * **Se calcula con la misma función que alimenta el buscador**, y eso es lo
 * importante: lo que el servidor acepta es exactamente lo que el buscador
 * ofreció, ni más ni menos. Con dos cálculos distintos aparecerían las dos
 * averías simétricas — pedir un hueco que se mostraba y que el servidor
 * rechaza, o colar uno que nunca se mostró.
 *
 * No sobra aunque la app sólo ofrezca huecos válidos. El servidor no puede
 * fiarse de que quien llama sea la app, y aun siéndolo hay una carrera real:
 * dos dueños abren la pantalla de Rubén a la vez, los dos ven las 10:00 libres
 * y los dos piden. El segundo tiene que rebotar aquí.
 */
export async function huecoDisponible(
  cuidadorId: string,
  fechaHora: Date,
  duracionMin: number,
  ahora = new Date(),
): Promise<boolean> {
  const dias = await huecosDeCuidador(cuidadorId, duracionMin, ahora);
  const dia = dias.find((d) => d.inicio.getTime() === inicioDelDia(fechaHora).getTime());
  if (!dia) return false;

  const desde = minutosDelDia(fechaHora);
  const hasta = desde + duracionMin;

  // Contenido por completo, no solapado: un paseo que empieza dentro del hueco
  // pero acaba fuera no cabe.
  return dia.huecos.some((h) => h.desdeMin <= desde && h.hastaMin >= hasta);
}

/**
 * Los paseos que comprometen a estos cuidadores dentro del horizonte.
 *
 * Se pide el rango entero de una vez y se reparte en memoria: con una consulta
 * por cuidador, un buscador que evalúa veinte candidatos haría veinte viajes a
 * la base para una pantalla.
 */
async function paseosComprometidos(
  cuidadorIds: readonly string[],
  ahora: Date,
): Promise<FilaPaseo[]> {
  if (cuidadorIds.length === 0) return [];

  const hasta = new Date(inicioDelDia(ahora).getTime() + DIAS_PROYECTADOS * DIA_MS);

  return prisma.solicitud.findMany({
    where: {
      cuidadorId: { in: [...cuidadorIds] },
      estado: { in: [...COMPROMETIDOS] },
      fechaHora: { gte: inicioDelDia(ahora), lt: hasta },
    },
    select: { cuidadorId: true, fechaHora: true, duracionMin: true },
  });
}

/** Un cuidador del buscador, con el día que se preguntó ya resuelto. */
export type CuidadorConHuecos = ReturnType<typeof serializarCuidador> & {
  huecos: DiaConHuecos['huecos'];
};

/**
 * Los cuidadores con algún hueco ese día dentro de esa franja.
 *
 * El candidato se acota en la base antes de calcular nada: sólo los cuidadores
 * que tengan **algún tramo declarado ese día de la semana que toque la franja**.
 * Eso deja fuera a casi todos con una consulta indexada, y la aritmética sólo
 * corre sobre los pocos que quedan.
 */
export async function buscarCuidadores(opciones: {
  fecha: Date;
  /** La hora a la que el dueño quiere empezar, en minutos del día. */
  horaMin: number;
  duracionMin: number;
  /** Desde dónde se mide la distancia. Nulo si el dueño no guardó ubicación. */
  origen: { lat: number; lng: number } | null;
  ahora?: Date;
}): Promise<CuidadorConHuecos[]> {
  const ahora = opciones.ahora ?? new Date();
  const diaSemana = diaSemanaDe(opciones.fecha);
  const diaBuscado = inicioDelDia(opciones.fecha).getTime();

  // Los candidatos se acotan en la base antes de calcular nada: sólo quienes
  // tengan un tramo declarado ese día de la semana que **contenga** la hora
  // pedida y deje sitio para el paseo más corto. Eso deja fuera a casi todos
  // con una consulta indexada; lo que queda pasa por la aritmética.
  const candidatos = await prisma.horarioCuidador.findMany({
    where: {
      diaSemana,
      desdeMin: { lte: opciones.horaMin },
      hastaMin: { gte: opciones.horaMin + opciones.duracionMin },
      cuidador: { rol: Rol.cuidador },
    },
    select: { cuidadorId: true },
    distinct: ['cuidadorId'],
  });

  const ids = candidatos.map((c) => c.cuidadorId);
  if (ids.length === 0) return [];

  const [cuidadores, horario, paseos] = await Promise.all([
    prisma.usuario.findMany({ where: { id: { in: ids } }, select: CAMPOS_CUIDADOR }),
    prisma.horarioCuidador.findMany({
      where: { cuidadorId: { in: ids } },
      select: { cuidadorId: true, diaSemana: true, desdeMin: true, hastaMin: true },
    }),
    paseosComprometidos(ids, ahora),
  ]);

  // Se acumula con los metros al lado y se serializa **después de ordenar**.
  // El número no viaja en la respuesta: en pantalla se redondea a 50 m y
  // mandarlo invitaría a que la app lo usara para algo, pero ordenar por una
  // etiqueta de texto —"2,0 km" contra "950 m"— es parsear de vuelta lo que uno
  // mismo acaba de formatear.
  const conDistancia: { fila: FilaCuidador; metros: number | null; huecos: Tramo[]; dia: DiaConHuecos }[] = [];

  for (const cuidador of cuidadores) {
    const dias = proyectar(
      horario.filter((h) => h.cuidadorId === cuidador.id),
      paseos.filter((p) => p.cuidadorId === cuidador.id),
      opciones.duracionMin,
      ahora,
    );

    const dia = dias.find((d) => d.inicio.getTime() === diaBuscado);
    if (!dia) continue;

    /**
     * El hueco que **contiene** la hora pedida, recortado a partir de ella.
     *
     * Antes se recortaba a una franja de seis horas y se devolvían todos los
     * trozos que cayeran dentro. Con una hora concreta la pregunta es otra y
     * más simple: "¿puedes empezar a las 10:00?". Así que se busca el bloque
     * que la contenga y se devuelve lo que queda **desde ahí** — que es
     * exactamente lo que el dueño necesita saber para elegir la duración.
     *
     * Como mucho hay uno: los huecos vienen unidos y disjuntos, así que una
     * hora cae en uno o en ninguno.
     */
    const desde = huecoDesdeLaHora(dia.huecos, opciones.horaMin, opciones.duracionMin);
    if (!desde) continue;

    // Va como lista de uno porque la respuesta sigue siendo una lista de
    // huecos: la pantalla pinta lo que reciba, y el día que haga falta ofrecer
    // más de uno —otra hora cercana, por ejemplo— no cambia el contrato.
    const desdeLaHora = [desde];

    conDistancia.push({
      fila: cuidador,
      metros:
        opciones.origen && cuidador.lat !== null && cuidador.lng !== null
          ? metrosEntre(opciones.origen, { lat: cuidador.lat, lng: cuidador.lng })
          : null,
      huecos: desdeLaHora,
      dia,
    });
  }

  /**
   * Primero los más cerca, y los que no se pueden medir al final.
   *
   * No se ordena por número de paseos aunque sea la única reputación que hay:
   * con pocos cuidadores en el Cercado eso congelaría el orden y los nuevos no
   * recibirían nunca un pedido. La distancia al menos cambia según quién
   * pregunte.
   */
  conDistancia.sort((a, b) => {
    if (a.metros === null) return b.metros === null ? 0 : 1;
    if (b.metros === null) return -1;
    return a.metros - b.metros;
  });

  return conDistancia.map((c) => ({
    ...serializarCuidador(c.fila, c.metros),
    huecos: c.huecos.map((t) => {
      const desde = instanteDe(c.dia.inicio, t.desdeMin);
      return {
        desdeMin: t.desdeMin,
        hastaMin: t.hastaMin,
        desde: desde.toISOString(),
        // "Desde las 10:00" y no "10:00 a 12:00": la hora de inicio ya la
        // eligió el dueño, así que repetírsela como si fuera un hallazgo
        // esconde el dato nuevo, que es hasta cuándo puede estirarse.
        rangoEtiqueta: `Desde las ${minutosAHora(t.desdeMin)}`,
        largoEtiqueta: largoEtiqueta(t.hastaMin - t.desdeMin),
      };
    }),
  }));
}

/**
 * Las calificaciones que ha recibido un cuidador, las más nuevas primero.
 *
 * Firmadas con el nombre del dueño que las escribió. El anonimato sería
 * ficticio con tan pocos paseos al mes —el cuidador deduce de qué servicio
 * viene cada una— y saber que se firma modera lo que se escribe.
 *
 * Se devuelven **sólo las que llevan comentario**: una lista de estrellas sin
 * texto no añade nada sobre el promedio, que ya va en la cabecera del perfil.
 */
export async function calificacionesDeCuidador(
  cuidadorId: string,
  limite = 10,
  ahora = new Date(),
) {
  const filas = await prisma.calificacion.findMany({
    where: { cuidadorId, comentario: { not: null } },
    orderBy: { creadoEn: 'desc' },
    take: limite,
    select: {
      id: true,
      estrellas: true,
      comentario: true,
      creadoEn: true,
      dueno: { select: { nombre: true } },
    },
  });

  return filas.map((c) => ({
    id: c.id,
    estrellas: c.estrellas,
    estrellasEtiqueta: estrellasDibujadas(c.estrellas),
    comentario: c.comentario,
    autorEtiqueta: primerNombre(c.dueno.nombre),
    cuandoEtiqueta: fechaHora(c.creadoEn, ahora),
  }));
}
