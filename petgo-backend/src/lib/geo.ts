/**
 * Geometría de la esfera, en el servidor.
 *
 * Aquí sólo vive lo que hace falta **sin** tocar la base de datos. Todo lo que
 * sea consultar por cercanía u ordenar por distancia se hace en SQL con
 * PostGIS: `ST_DWithin` y `ST_Distance` sobre `geography` usan el índice GiST,
 * y reimplementarlos en TypeScript significaría traerse las filas enteras a
 * memoria para descartar la mayoría.
 *
 * Lo que sí cabe en JavaScript es comparar **dos puntos que ya se tienen en la
 * mano**, que es justo lo que pide el filtro de temblor del GPS: el punto nuevo
 * contra el anterior, sin ir a buscar nada.
 */

/** Radio medio de la Tierra según IUGG, en metros. */
const RADIO_TIERRA_M = 6_371_008.8;

const aRadianes = (grados: number) => (grados * Math.PI) / 180;

export type Coordenada = { lat: number; lng: number };

/**
 * Distancia en metros entre dos puntos, por haversine.
 *
 * Trata la Tierra como una esfera, no como el elipsoide que es. El error que
 * eso introduce ronda el 0,3 %, o sea tres metros por kilómetro: irrelevante
 * para decidir si el GPS se movió de verdad o para resumir un paseo, y nada que
 * ver con los diez o veinte metros de incertidumbre que ya trae la propia
 * lectura del teléfono.
 *
 * Donde la precisión sí importa —el radio de búsqueda de solicitudes cercanas—
 * no se usa esto, se usa PostGIS sobre `geography`, que sí es elipsoidal.
 */
export function metrosEntre(a: Coordenada, b: Coordenada): number {
  const dLat = aRadianes(b.lat - a.lat);
  const dLng = aRadianes(b.lng - a.lng);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLng / 2) ** 2 * Math.cos(aRadianes(a.lat)) * Math.cos(aRadianes(b.lat));

  return 2 * RADIO_TIERRA_M * Math.asin(Math.sqrt(h));
}
