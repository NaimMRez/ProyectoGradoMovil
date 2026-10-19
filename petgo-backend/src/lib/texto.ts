/**
 * Etiquetas.
 *
 * **El backend devuelve los textos ya formateados** — `"Bs 45"`,
 * `"Rocco y Luna"`, `"a 600 m del punto de recogida"` — y la app sólo los
 * pinta. Todo lo que produce una cadena visible pasa por aquí.
 *
 * No es purismo arquitectónico. La pluralización en español y la coma decimal
 * boliviana aparecen en una docena de pantallas: si cada una las resolviera por
 * su cuenta, acabarían divergiendo, y arreglar "1 mascotas" obligaría a tocar
 * doce archivos del cliente y a publicar una versión nueva de la app.
 */

/**
 * La forma que concuerda con cuántos son, **sin el número delante**.
 *
 * Hermana de `plural`, que sí lo pone. Aquí el sujeto ya está escrito —suele
 * ser el nombre de la mascota— y lo único que falta es el verbo.
 *
 * Nace de un aviso que decía "Rocco ya **están** contigo": el plural estaba
 * clavado a mano porque en pruebas el paseo siempre llevaba dos perros. Es el
 * único texto del proyecto donde el nombre de la mascota hace de sujeto de un
 * verbo; en los demás va como complemento —"el paseo de Rocco", "prepara a
 * Rocco"— y ahí vale igual para uno que para varios.
 */
export function concuerda(n: number, singular: string, plural_: string): string {
  return n === 1 ? singular : plural_;
}

/** "1 mascota" · "3 mascotas". */
export function plural(n: number, singular: string, plural_: string): string {
  // Delega la concordancia en vez de repetir la condición: así la regla de
  // cuándo algo va en plural vive en un solo sitio.
  return `${n} ${concuerda(n, singular, plural_)}`;
}

/**
 * Los días de la semana, indexados por `Date.getUTCDay()` sobre un instante ya
 * pasado por `enBolivia`. 0 = domingo.
 *
 * La misma convención que el `DIAS` de `lib/fechas.ts` y que el `DIAS_CORTOS`
 * de la app, y a propósito: el horario del cuidador guarda el día como ese
 * número, y dos listas con orígenes distintos —una empezando en domingo y otra
 * en lunes— es un desfase de uno esperando a que alguien lo cometa.
 */
export const DIAS_LARGOS = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

/**
 * "Rocco" · "Rocco y Luna" · "Rocco, Luna y Kira".
 *
 * Una solicitud puede llevar varias mascotas, y el cliente pidió expresamente
 * que los nombres se muestren unidos por " y ".
 */
export function unirNombres(nombres: readonly string[]): string {
  if (nombres.length === 0) return '';
  if (nombres.length === 1) return nombres[0]!;
  return `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;
}

/** "Bs 45". */
export function bolivianos(monto: number): string {
  return `Bs ${monto}`;
}

/**
 * "45 min" · "1 h" · "1 h 30 min" · "3 h".
 *
 * Decía siempre los minutos en crudo, que servía mientras el paseo más largo
 * era de hora y media. Con tres horas en la barra, "180 min" obliga al lector
 * a dividir.
 */
export function duracion(minutos: number): string {
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `${resto} min`;
  if (resto === 0) return `${horas} h`;
  return `${horas} h ${resto} min`;
}

/**
 * "600 m" por debajo del kilómetro, "1,2 km" por encima.
 *
 * Coma decimal, que es la convención boliviana. Por debajo del kilómetro se
 * redondea a 50 m: dar "612 m" sugiere una precisión que ni el GPS del teléfono
 * ni el punto de recogida tienen.
 */
export function distancia(metros: number): string {
  if (metros < 1000) return `${Math.round(metros / 50) * 50} m`;
  return `${(metros / 1000).toFixed(1).replace('.', ',')} km`;
}

/** "a 600 m del punto de recogida". */
export function distanciaLarga(metros: number): string {
  return `a ${distancia(metros)} del punto de recogida`;
}

/** "#1042". */
export function codigoSolicitud(codigo: number): string {
  return `#${codigo}`;
}

/** El primer nombre, que es lo que usan los toasts: "Aceptaste a Diego". */
export function primerNombre(nombre: string): string {
  return nombre.trim().split(/\s+/)[0] ?? nombre;
}

/**
 * "Cuidador · 34 paseos" · "Cuidadora · 12 paseos" · "Dueña de mascota".
 *
 * El género sale del nombre y no del perfil porque PetGo no pregunta por él:
 * pedir un dato sólo para redactar una etiqueta sería pedirlo de más. La
 * heurística falla con nombres que no acaban en «a», y por eso sólo se aplica a
 * esta etiqueta y nunca a nada con consecuencias.
 */
export function metaUsuario(
  nombre: string,
  rol: 'dueno' | 'cuidador',
  paseosCompletados: number | null,
): string {
  const femenino = primerNombre(nombre).toLocaleLowerCase('es-BO').endsWith('a');

  if (rol === 'dueno') return femenino ? 'Dueña de mascota' : 'Dueño de mascota';

  const titulo = femenino ? 'Cuidadora' : 'Cuidador';
  return `${titulo} · ${plural(paseosCompletados ?? 0, 'paseo', 'paseos')}`;
}

/** Chip de rol del perfil. Éste no varía con el género: es el rol del sistema. */
export function rolEtiqueta(rol: 'dueno' | 'cuidador'): string {
  return rol === 'dueno' ? 'Dueño de mascota' : 'Cuidador / paseador';
}

/** "Border collie · 3 años". */
export function resumenMascota(raza: string, edad: string): string {
  return `${raza} · ${edad}`;
}

/**
 * Le pone la unidad a una edad o un peso que llegó como número suelto.
 *
 * El formulario pide el número y nada más — la etiqueta ya dice "(años)" y
 * "(kg)" —, pero lo que se guarda tiene que llevar la unidad: la lista de
 * mascotas pinta `raza · edad` tal cual, y "Beagle · 5" no dice nada.
 *
 * **Sólo toca los números.** Quien escriba "cachorro" o "6 meses" lo verá tal
 * como lo escribió: añadirle "años" detrás sería inventarse un dato. Y si ya
 * trae la unidad, no se duplica — los datos del seed ya vienen así.
 */
const SOLO_NUMERO = /^\d+(?:[.,]\d+)?$/;

export function conUnidad(valor: string, singular: string, plural_: string): string {
  const limpio = valor.trim();
  if (!SOLO_NUMERO.test(limpio)) return limpio;

  const cantidad = Number.parseFloat(limpio.replace(',', '.'));
  return `${limpio} ${cantidad === 1 ? singular : plural_}`;
}

/** "5" → "5 años". "1" → "1 año". "cachorro" → "cachorro". */
export const conUnidadEdad = (edad: string): string => conUnidad(edad, 'año', 'años');

/** "10" → "10 kg". El kilo no se pluraliza en la abreviatura. */
export const conUnidadPeso = (peso: string): string => conUnidad(peso, 'kg', 'kg');

const SEXO: Record<string, string> = { macho: 'Macho', hembra: 'Hembra' };
const TAMANO: Record<string, string> = {
  pequeno: 'Pequeño',
  mediano: 'Mediano',
  grande: 'Grande',
};
/** "QR" en mayúsculas: es una sigla, no una palabra. */
const METODO_PAGO: Record<string, string> = { efectivo: 'Efectivo', qr: 'QR' };

/** Los enums viajan en minúscula sin tildes; la app los pinta como vienen. */
export const etiquetaSexo = (sexo: string): string => SEXO[sexo] ?? sexo;
export const etiquetaTamano = (tamano: string): string => TAMANO[tamano] ?? tamano;

/**
 * El camino de vuelta: de la etiqueta al valor del enum.
 *
 * Hace falta porque el servidor **serializa la etiqueta** — manda `"Macho"`,
 * no `macho` — y la app, que no tiene por qué conocer los valores internos de
 * la base, devuelve lo mismo que recibió. Sin esta traducción el servidor no
 * acepta su propia salida: registrar una mascota fallaba con 400 en todos los
 * intentos, y contra el adaptador simulado no se veía porque allí la etiqueta
 * **es** el valor.
 *
 * Es el mismo criterio que ya rige los chips de filtro: la traducción entre lo
 * que el usuario ve y lo que la consulta necesita vive aquí, no en el cliente.
 *
 * Se acepta también el valor crudo, para que un cliente que ya mande `macho`
 * siga funcionando.
 */
const invertir = (mapa: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(mapa).flatMap(([valor, etiqueta]) => [
      [etiqueta.toLowerCase(), valor],
      [valor, valor],
    ]),
  );

const SEXO_INVERSO = invertir(SEXO);
const TAMANO_INVERSO = invertir(TAMANO);
const METODO_PAGO_INVERSO = invertir(METODO_PAGO);

/** `"Macho"` → `macho`. Lo que no reconoce lo deja pasar para que falle el enum. */
export const valorSexo = (entrada: unknown): unknown =>
  typeof entrada === 'string' ? (SEXO_INVERSO[entrada.toLowerCase()] ?? entrada) : entrada;

/** `"Pequeño"` → `pequeno`. */
export const valorTamano = (entrada: unknown): unknown =>
  typeof entrada === 'string' ? (TAMANO_INVERSO[entrada.toLowerCase()] ?? entrada) : entrada;

/** `"Efectivo"` → `efectivo`, `"QR"` → `qr`. */
export const valorMetodoPago = (entrada: unknown): unknown =>
  typeof entrada === 'string'
    ? (METODO_PAGO_INVERSO[entrada.toLowerCase()] ?? entrada)
    : entrada;

/** `efectivo` → `"Efectivo"`. */
export const etiquetaMetodoPago = (valor: string): string =>
  METODO_PAGO[valor] ?? valor;
