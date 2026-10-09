import { randomInt } from 'node:crypto';

/**
 * El código de entrega.
 *
 * Cuatro dígitos que el dueño le dicta al cuidador cuando le pasa la correa, y
 * sin los cuales el paseo no empieza. **Prueba que los dos estaban ahí**, que
 * es más de lo que prueba una confirmación doble: a un botón se le puede dar
 * desde el otro lado de la ciudad.
 */

const DIGITOS = 4;
const TOPE = 10 ** DIGITOS;

/**
 * Un código nuevo, con ceros a la izquierda si hacen falta.
 *
 * Va con `randomInt` de `node:crypto` y no con `Math.random`: éste último es
 * predecible a partir de unas pocas salidas, y aunque aquí el premio sea
 * pequeño —empezar un paseo antes de tiempo—, un generador adivinable
 * convertiría la prueba de presencia en adorno. `randomInt` además reparte
 * uniforme, sin el sesgo que deja el resto de una división.
 *
 * Los cuatro dígitos se mantienen siempre, "0042" incluido: un código que a
 * veces tiene tres cifras y a veces cuatro se dicta mal por teléfono.
 */
export function codigoEntrega(): string {
  return String(randomInt(0, TOPE)).padStart(DIGITOS, '0');
}

/**
 * ¿Coincide lo que teclearon con el código guardado?
 *
 * Normaliza antes de comparar porque un teclado numérico deja pasar espacios
 * al pegar, y "4821 " es el código correcto escrito por alguien con prisa, no
 * un intento fallido. Sin código guardado nada coincide — así un servicio sin
 * entrega pendiente no se puede arrancar con una cadena vacía.
 */
export function coincideCodigo(guardado: string | null, tecleado: string): boolean {
  if (!guardado) return false;
  return guardado === tecleado.trim();
}
