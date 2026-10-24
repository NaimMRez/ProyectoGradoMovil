import { EstadoServicio, Rol } from '../generated/prisma/enums.js';
import { errorConflicto, errorProhibido } from '../lib/errores.js';
import { plural } from '../lib/texto.js';
import { papelEn, type SolicitudParaReglas } from './status.js';

/**
 * La reputación del cuidador. **Este archivo es la autoridad de la escala.**
 *
 * Hasta ahora la única reputación era el contador de paseos, y el esquema lo
 * decía con todas las letras: «no hay calificaciones». El tutor pidió que se
 * pudiera calificar a los cuidadores, así que ahora hay dos cosas, y conviven
 * porque responden a preguntas distintas: los paseos dicen cuánta experiencia
 * tiene y las estrellas qué tal lo hizo.
 *
 * ── Sólo el dueño califica, y sólo al cuidador ──────────────────────────────
 *
 * No hay nota de vuelta. El cuidador presta el servicio y el dueño lo evalúa;
 * una calificación simétrica abriría el problema de las represalias —quien
 * recibe una mala tiende a devolverla— y en un mercado del tamaño del Cercado
 * eso no se diluye en los promedios, se convierte en el promedio.
 *
 * ── El problema de los números pequeños ─────────────────────────────────────
 *
 * Es la decisión de diseño que más pesa aquí, y no es técnica. Con pocos
 * usuarios, **una sola calificación mala hunde a un cuidador** que lleva tres
 * paseos, y un promedio sobre dos opiniones no significa nada pero se lee como
 * si significara. Así que por debajo de `CALIFICACIONES_MINIMAS` no se publica
 * promedio: se dice que es nuevo y se dice cuántas tiene.
 *
 * No es esconder nada —el número de calificaciones sale igual—, es no darle
 * autoridad de nota a lo que todavía no la tiene. Lo mismo que hacen los
 * mercados pequeños con sus vendedores nuevos.
 *
 * ── Por qué no se puede corregir ────────────────────────────────────────────
 *
 * Una calificación se da una vez. Si se pudiera cambiar después de que el
 * cuidador la lea, se convertiría en una moneda de cambio —«súbeme la nota y
 * te hago descuento»— y eso es peor que una nota injusta. El índice único
 * sobre `solicitudId` lo garantiza en la base, no en una comprobación de aquí.
 */

/** La escala. De una a cinco estrellas, como la entiende cualquiera. */
export const ESTRELLAS_MIN = 1;
export const ESTRELLAS_MAX = 5;

/**
 * Cuántas hacen falta para publicar un promedio.
 *
 * Tres es el número más pequeño con el que una opinión aislada deja de decidir
 * el resultado: con dos, un 1 y un 5 dan un 3 que no describe a nadie. No es
 * una cifra con respaldo estadístico y no pretende serlo — con los volúmenes de
 * Cercado, cualquier umbral alto dejaría a todos los cuidadores sin nota.
 */
export const CALIFICACIONES_MINIMAS = 3;

/**
 * El largo máximo del comentario.
 *
 * Suficiente para contar qué pasó, corto para que no quepa un desahogo. El
 * límite es parte del diseño: PetGo recoge la **valoración de un servicio**, no
 * denuncias contra una persona, y un campo de mil caracteres invita a lo otro.
 */
export const COMENTARIO_MAX = 300;

/** Lo que las reglas de la calificación necesitan saber de un servicio. */
export type SolicitudParaCalificar = SolicitudParaReglas & {
  /** Si ya tiene una. La fila existe o no existe: no hay bandera que desincronizar. */
  calificada: boolean;
};

/**
 * El promedio, o `null` si todavía no hay bastantes.
 *
 * Redondea a un decimal: dar «4,83» sugiere una precisión que doce opiniones
 * no tienen.
 */
export function promedio(suma: number, conteo: number): number | null {
  if (conteo < CALIFICACIONES_MINIMAS) return null;
  return Math.round((suma / conteo) * 10) / 10;
}

/** "4,8". Coma decimal, que es la convención boliviana. */
export function promedioEtiqueta(valor: number): string {
  return valor.toFixed(1).replace('.', ',');
}

/** "12 calificaciones" · "1 calificación". */
export function conteoEtiqueta(conteo: number): string {
  return plural(conteo, 'calificación', 'calificaciones');
}

/**
 * La reputación de un cuidador, redactada.
 *
 * Devuelve `null` para los dueños: a ellos no se les califica, y un bloque con
 * ceros en su perfil diría que tienen cero estrellas en vez de que la pregunta
 * no aplica.
 */
export function reputacionDe(usuario: {
  rol: Rol;
  calificacionSuma: number;
  calificacionConteo: number;
}) {
  if (usuario.rol !== Rol.cuidador) return null;

  const conteo = usuario.calificacionConteo;
  const media = promedio(usuario.calificacionSuma, conteo);

  return {
    /** Nulo por debajo del umbral. La app no tiene que saber cuál es. */
    promedio: media,
    /** "4,8", o nulo. Es lo que se pinta al lado de la estrella. */
    promedioEtiqueta: media === null ? null : promedioEtiqueta(media),
    conteo,
    conteoEtiqueta: conteoEtiqueta(conteo),

    /**
     * Lo que va en una lista, donde sólo cabe una palabra.
     *
     * "Nuevo" es la convención de los mercados para quien todavía no tiene
     * historial, y se entiende sin explicación. La explicación va en
     * `resumenEtiqueta`, que es la del perfil, donde sí hay sitio.
     */
    cortoEtiqueta: media === null ? 'Nuevo' : promedioEtiqueta(media),

    /** La línea del perfil, que sí dice por qué todavía no hay nota. */
    resumenEtiqueta:
      media !== null
        ? `${promedioEtiqueta(media)} · ${conteoEtiqueta(conteo)}`
        : conteo === 0
          ? 'Todavía sin calificaciones'
          : `${conteoEtiqueta(conteo)} · todavía pocas para una nota`,
  };
}

export type Reputacion = NonNullable<ReturnType<typeof reputacionDe>>;

/**
 * ¿Le toca al dueño calificar este servicio?
 *
 * Sólo con el servicio **cerrado**: calificar un paseo a medias sería calificar
 * algo que todavía puede salir mal. Y sólo si hay cuidador — una solicitud que
 * se canceló sin que nadie la tomara no tiene a quién calificar.
 */
export function puedeCalificar(
  solicitud: SolicitudParaCalificar,
  usuarioId: string,
): boolean {
  return (
    papelEn(solicitud, usuarioId) === Rol.dueno &&
    solicitud.estado === EstadoServicio.finalizada &&
    solicitud.cuidadorId !== null &&
    !solicitud.calificada
  );
}

/** Lo mismo, pero diciendo qué falta. Es lo que usa la ruta. */
export function exigirPuedeCalificar(
  solicitud: SolicitudParaCalificar,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.dueno) {
    throw errorProhibido('Sólo el dueño del paseo puede calificar al cuidador');
  }

  if (solicitud.estado !== EstadoServicio.finalizada) {
    throw errorConflicto(
      'Primero cierra el servicio, y después califica al cuidador',
      'faltaCerrar',
    );
  }

  if (solicitud.cuidadorId === null) {
    throw errorConflicto('Este paseo no tuvo cuidador', 'sinCuidador');
  }

  // El índice único también lo impediría, pero con un error de base en vez de
  // uno que diga lo que pasó.
  if (solicitud.calificada) {
    throw errorConflicto(
      'Ya calificaste este paseo. Las calificaciones no se cambian.',
      'yaCalificada',
    );
  }
}

/**
 * Cuántas estrellas pintadas, para el aviso al cuidador.
 *
 * "★★★★☆" y no "4 de 5": el aviso llega entre otros y se lee de un vistazo.
 */
export function estrellasDibujadas(estrellas: number): string {
  return '★'.repeat(estrellas) + '☆'.repeat(ESTRELLAS_MAX - estrellas);
}
