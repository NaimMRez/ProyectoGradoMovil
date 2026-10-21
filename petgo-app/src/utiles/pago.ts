/**
 * Lectura del QR del cobro, sin dependencias.
 *
 * Espejo de `leerQr` en `petgo-backend/src/domain/pago.ts`, que es la autoridad.
 * Vive aquí por lo mismo que `utiles/tarifa.ts` y `utiles/horario.ts`: la
 * pantalla del escaneo tiene que decidir **en el momento** si el código que
 * acaba de leer la cámara es de PetGo, y para eso no puede preguntarle al
 * servidor — la cámara dispara varias veces por segundo.
 *
 * La igualdad con el backend la fija la suite de los dos lados con la misma
 * tabla de casos.
 */

/** El esquema del QR. Dice en la propia cadena de qué app es. */
export const ESQUEMA_QR = 'petgo-sim';

/** Lo leído de un QR de PetGo. */
export type QrLeido = { solicitudId: string; monto: number; nonce: string };

/**
 * Lee un código escaneado.
 *
 * Devuelve `null` en vez de lanzar, y eso es la mitad del diseño de la
 * pantalla: la cámara va a leer el código de barras de un producto, el QR de
 * una factura o el de otra app. Nada de eso es un error del usuario ni merece
 * un mensaje, así que la pantalla sigue escaneando como si no hubiera pasado.
 */
export function leerQr(texto: string): QrLeido | null {
  let url: URL;
  try {
    url = new URL(texto.trim());
  } catch {
    return null;
  }

  if (url.protocol !== `${ESQUEMA_QR}:`) return null;

  // `petgo-sim://pago/<id>` deja "pago" como host y el id en el camino.
  if (url.hostname !== 'pago') return null;

  const solicitudId = url.pathname.replace(/^\//, '');
  const monto = Number(url.searchParams.get('monto'));
  const nonce = url.searchParams.get('nonce');

  if (!solicitudId || !nonce || !Number.isInteger(monto) || monto <= 0) return null;

  return { solicitudId, monto, nonce };
}
