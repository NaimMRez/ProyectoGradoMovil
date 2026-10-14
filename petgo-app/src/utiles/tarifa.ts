/**
 * Tarifa del paseo, del lado del cliente.
 *
 * **Es un espejo.** La autoridad es `petgo-backend/src/domain/tarifa.ts`: el
 * precio que se guarda lo calcula el servidor, y esto existe sólo para que el
 * número se mueva al instante mientras el dueño arrastra la barra de duración
 * o marca otra mascota. Con una petición por cada arrastre, la cifra iría a
 * saltos.
 *
 * Los parámetros **no están aquí**, llegan de `GET /api/tariff`. Ésa es la
 * diferencia que importa: si mañana el minuto sube a Bs 0,60, se cambia en el
 * servidor y todos los teléfonos lo ven sin publicar una versión nueva en la
 * tienda. Lo que vive aquí es sólo la aritmética.
 *
 * Las dos suites de pruebas clavan la misma tabla de casos, así que si una de
 * las dos implementaciones deriva, su propia suite lo dice. Es la red que este
 * proyecto necesita: tener la misma regla en dos sitios ya ha escondido tres
 * fallos.
 *
 * Sin imports a propósito — ni de React Native ni de nada — para que se pueda
 * probar con el borrado de tipos de Node, igual que `agenda.ts`.
 */

/** Los parámetros, tal como los manda el servidor. */
export type Tarifa = {
  baseBs: number;
  bsPorMinuto: number;
  /** Fracción de la duración que suma cada perro después del primero. */
  extraPorPerro: number;
  extraPorGrandeBs: number;
  /** A qué múltiplo se redondea el total. */
  redondeoBs: number;
};

/** Lo mínimo que hace falta saber de una mascota para tarifarla. */
export type MascotaParaTarifa = { tamano: string };

/**
 * Si esta mascota cuenta como grande.
 *
 * Compara contra la **etiqueta** y no contra el valor del enum, porque eso es
 * lo que la app tiene en la mano: el serializador del backend manda "Grande",
 * no `grande`. Se normaliza el acento y la caja para no depender de cómo venga
 * escrito.
 */
export function esGrande(mascota: MascotaParaTarifa): boolean {
  return mascota.tamano.trim().toLocaleLowerCase('es-BO').startsWith('grande');
}

/**
 * El precio de un paseo, en bolivianos. Espejo de `calcularPago`.
 *
 *     (base + minutos) · (1 + extra · perros adicionales) + extraGrande · grandes
 *
 * El orden importa: el recargo por perro extra multiplica la duración, y el de
 * tamaño se suma después. Si el tamaño entrara antes, un perro grande costaría
 * más por ir acompañado, que no tiene sentido.
 */
export function calcularPago(
  tarifa: Tarifa,
  duracionMin: number,
  mascotas: readonly MascotaParaTarifa[],
): number {
  if (mascotas.length === 0) return 0;

  const porDuracion = tarifa.baseBs + tarifa.bsPorMinuto * duracionMin;
  const porCompania = 1 + tarifa.extraPorPerro * (mascotas.length - 1);
  const grandes = mascotas.filter(esGrande).length;

  const bruto = porDuracion * porCompania + tarifa.extraPorGrandeBs * grandes;

  return Math.round(bruto / tarifa.redondeoBs) * tarifa.redondeoBs;
}

/** Una línea del desglose que se le muestra al dueño. */
export type LineaDesglose = { concepto: string; montoBs: number };

/**
 * El desglose, para que el precio se explique en vez de aparecer.
 *
 * El dueño perdió la decisión de cuánto pagar, así que lo mínimo es que entienda
 * de dónde sale la cifra. Sin esto, una tarifa fija se lee como un número
 * arbitrario — y un dueño que no entiende el precio sospecha de él.
 *
 * Los montos de las líneas se redondean para mostrarlos, así que **pueden no
 * sumar el total exacto**: el redondeo del total se hace una sola vez al final
 * y sobre la cifra sin redondear. Es el canje a cambio de no enseñar céntimos
 * en un precio que se paga en efectivo.
 */
export function desglosar(
  tarifa: Tarifa,
  duracionMin: number,
  mascotas: readonly MascotaParaTarifa[],
): LineaDesglose[] {
  if (mascotas.length === 0) return [];

  const porDuracion = tarifa.baseBs + tarifa.bsPorMinuto * duracionMin;
  const extras = mascotas.length - 1;
  const grandes = mascotas.filter(esGrande).length;

  const lineas: LineaDesglose[] = [
    { concepto: etiquetaDuracion(duracionMin), montoBs: Math.round(porDuracion) },
  ];

  if (extras > 0) {
    lineas.push({
      concepto: extras === 1 ? '1 perro más' : `${extras} perros más`,
      montoBs: Math.round(porDuracion * tarifa.extraPorPerro * extras),
    });
  }

  if (grandes > 0) {
    lineas.push({
      concepto: grandes === 1 ? '1 perro grande' : `${grandes} perros grandes`,
      montoBs: tarifa.extraPorGrandeBs * grandes,
    });
  }

  return lineas;
}

/** "30 min" · "1 h" · "1 h 30 min". Para la primera línea del desglose. */
function etiquetaDuracion(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return resto === 0 ? `${horas} h` : `${horas} h ${resto} min`;
}
