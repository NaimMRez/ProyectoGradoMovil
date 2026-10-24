/**
 * La escala de la calificación, sin dependencias.
 *
 * Espejo de `petgo-backend/src/domain/reputacion.ts`, que es la autoridad.
 * Vive aquí por lo mismo que `utiles/horario.ts` y `utiles/tarifa.ts`: el
 * adaptador simulado tiene que producir **exactamente las mismas etiquetas**
 * que el servidor, y el componente de estrellas necesita saber cuántas son
 * antes de pintar ninguna.
 *
 * Nada de la app decide si un promedio se publica — eso viene decidido en la
 * respuesta. Lo que está aquí es la aritmética que el simulado necesita para
 * contestar igual que el servidor.
 */

/** De una a cinco. Lo mismo que fija el `CHECK` de la base. */
export const ESTRELLAS_MIN = 1;
export const ESTRELLAS_MAX = 5;

/** Cuántas hacen falta para publicar un promedio. Ver el porqué en el backend. */
export const CALIFICACIONES_MINIMAS = 3;

/** El largo máximo del comentario. El mismo que valida el esquema del servidor. */
export const COMENTARIO_MAX = 300;

/** El promedio, o `null` si todavía no hay bastantes. Redondea a un decimal. */
export function promedio(suma: number, conteo: number): number | null {
  if (conteo < CALIFICACIONES_MINIMAS) return null;
  return Math.round((suma / conteo) * 10) / 10;
}

/** "4,8". Coma decimal, que es la convención boliviana. */
export function promedioEtiqueta(valor: number): string {
  return valor.toFixed(1).replace('.', ',');
}

/** "★★★★☆". Siempre cinco caracteres, para que se lea como escala. */
export function estrellasDibujadas(estrellas: number): string {
  return '★'.repeat(estrellas) + '☆'.repeat(ESTRELLAS_MAX - estrellas);
}
