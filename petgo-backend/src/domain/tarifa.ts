import { Tamano } from '../generated/prisma/enums.js';

/**
 * Tarifa del paseo. **Ésta es la autoridad.**
 *
 * El precio dejó de ser una oferta del dueño y pasó a ser una tarifa del
 * sistema: el dueño ya no escribe cuánto paga, lo calcula esto a partir de la
 * duración, cuántos perros van y de qué tamaño son.
 *
 * El cambio no es sólo de interfaz. Mientras el monto venía del cliente, nada
 * impedía publicar un paseo de un boliviano llamando a la API directamente; y
 * dos paseos idénticos podían valer la mitad uno que otro según lo que el dueño
 * se animara a ofrecer, que es justo lo que un cuidador no puede planificar.
 *
 * La app tiene un espejo de esta aritmética en `src/utiles/tarifa.ts`, para
 * poder mover el número mientras se arrastra la barra de duración sin pedirle
 * nada al servidor. Como con `domain/status.ts`, **manda este archivo**: lo que
 * se guarda en la base lo calcula aquí, y lo de la app es una vista previa. Las
 * dos suites de pruebas clavan la misma tabla de casos, así que si una de las
 * dos deriva, su propia suite lo dice.
 *
 * De dónde salen los números, para poder defenderlos:
 *
 * - La escala la ancla el propio proyecto, que ya trabajaba con Bs 25 por media
 *   hora y Bs 40 por una. Coincide con el único precio publicado que se
 *   encontró para Cercado — unos USD 5 la hora en PetBacker, que al cambio son
 *   unos Bs 35.
 * - Cobrar por tamaño es práctica local, no invención: PeluDog, en Cochabamba,
 *   cobra el hospedaje a Bs 70, 80 y 119 según perro pequeño, mediano o grande.
 * - No hay recargo por horario ni por fin de semana. Se consideraron y se
 *   descartaron: complicaban la tarifa sin un argumento que se entienda sin
 *   explicarlo.
 */

/** Lo que cuesta abrir el servicio, antes de contar un solo minuto. */
export const BASE_BS = 10;

/** Medio boliviano por minuto: Bs 30 la hora de paseo. */
export const BS_POR_MINUTO = 0.5;

/**
 * Lo que suma cada perro después del primero, como fracción de la duración.
 *
 * Un segundo perro en la misma ruta no dobla el trabajo: es la misma hora y el
 * mismo camino, con una correa más que manejar. Por eso es un 30 % y no un
 * 100 %, y por eso va sobre la tarifa de duración — llevar dos perros tres
 * horas cuesta más esfuerzo extra que llevarlos media.
 */
export const EXTRA_POR_PERRO = 0.3;

/**
 * Lo que suma cada perro grande, en bolivianos.
 *
 * Plano y no porcentual a propósito: la dificultad de un perro grande es
 * fuerza, no tiempo. Un gran danés no se vuelve el doble de difícil porque el
 * paseo dure el doble — tira igual el primer minuto que el último.
 */
export const EXTRA_POR_GRANDE_BS = 5;

/**
 * A qué múltiplo se redondea el total.
 *
 * Cinco, porque esto se paga en efectivo y en mano: las monedas bolivianas son
 * de 1, 2 y 5, y un precio de Bs 52 obliga a los dos a buscar cambio.
 */
export const REDONDEO_BS = 5;

/** Lo mínimo que hace falta saber de una mascota para tarifarla. */
export type MascotaParaTarifa = { tamano: Tamano };

/**
 * El precio de un paseo, en bolivianos.
 *
 * Tres términos y un redondeo:
 *
 *     (base + minutos) · (1 + 0,3 · perros extra) + 5 · perros grandes
 *
 * El orden importa: el recargo por perro extra multiplica la duración, y el de
 * tamaño se suma después. Si el tamaño entrara antes, un perro grande costaría
 * más por ir acompañado, que no tiene sentido.
 */
export function calcularPago(
  duracionMin: number,
  mascotas: readonly MascotaParaTarifa[],
): number {
  // Sin mascotas no hay paseo. Devolver 0 en vez de reventar deja que el
  // validador del esquema sea quien lo rechace, con su mensaje.
  if (mascotas.length === 0) return 0;

  const porDuracion = BASE_BS + BS_POR_MINUTO * duracionMin;
  const porCompania = 1 + EXTRA_POR_PERRO * (mascotas.length - 1);
  const grandes = mascotas.filter((m) => m.tamano === Tamano.grande).length;

  const bruto = porDuracion * porCompania + EXTRA_POR_GRANDE_BS * grandes;

  return Math.round(bruto / REDONDEO_BS) * REDONDEO_BS;
}

/**
 * La tarifa, tal como se la manda la app.
 *
 * Van los parámetros y no una tabla de precios ya calculada, por lo mismo que
 * los chips de filtro se traducen en el servidor: **cambiar la tarifa no debe
 * obligar a publicar una versión nueva de la app en la tienda.** Si mañana el
 * minuto sube a Bs 0,60, se cambia aquí y todos los teléfonos lo ven.
 */
export function serializarTarifa() {
  return {
    baseBs: BASE_BS,
    bsPorMinuto: BS_POR_MINUTO,
    extraPorPerro: EXTRA_POR_PERRO,
    extraPorGrandeBs: EXTRA_POR_GRANDE_BS,
    redondeoBs: REDONDEO_BS,
  };
}

export type TarifaSerializada = ReturnType<typeof serializarTarifa>;
