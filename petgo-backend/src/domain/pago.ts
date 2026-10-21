import { randomBytes, timingSafeEqual } from 'node:crypto';
import { EstadoServicio, MetodoPago, Rol, ViaPago } from '../generated/prisma/enums.js';
import { errorConflicto, errorProhibido } from '../lib/errores.js';
import { papelEn, type SolicitudParaReglas } from './status.js';

/**
 * El cobro del servicio. **Es una simulación, y este archivo es su autoridad.**
 *
 * El tutor pidió simular un cobro por QR dentro de la app. Lo que se simula es
 * el **cobro**, no el pago: PetGo genera un QR dinámico con el monto dentro y
 * registra que se pagó, pero ningún dinero se mueve.
 *
 * ── Por qué nadie puede confundirlo con un cobro real ───────────────────────
 *
 * La garantía es estructural y no un cartel en la pantalla: **el QR que se
 * genera no es un QR bancario**. Codifica un `petgo-sim://…` que no sigue el
 * estándar EMVCo ni el del BCB, así que una app de banco que lo escanee no
 * encuentra nada que hacer con él. Encima, cada fila de `payments` lleva
 * `simulado` y ningún camino del código escribe `false` — hay hasta un CHECK en
 * la base que lo impide.
 *
 * ── El modelo: el dinero va directo al cuidador ─────────────────────────────
 *
 * PetGo no custodia fondos de terceros. Es lo que hacen Yango e inDrive en
 * Bolivia —el chofer muestra su propio QR— y evita el problema de fondo: tener
 * dinero ajeno en tránsito es otro negocio, con otras obligaciones ante la
 * ASFI. Lo que PetGo hace es generar el QR con el monto correcto y guardar
 * constancia; quien recibe es el cuidador, en su propia cuenta.
 *
 * ── La frontera que importa: comprobado contra declarado ────────────────────
 *
 * Es el eje de todo esto. Con QR, el dueño tiene que **escanear** el código de
 * la pantalla del cuidador, y eso prueba que los dos estaban ahí — igual que el
 * código de cuatro dígitos del principio. Son las dos pruebas del servicio, una
 * en cada traspaso del perro.
 *
 * En efectivo no hay nada que comprobar: el dueño paga en mano y la app no lo
 * ve. Se registra igual, porque la alternativa es que la mitad de los servicios
 * no tengan rastro, pero se guarda como **declaración** y no se presenta como lo
 * mismo. `comprobado()` es la función que mantiene esa distinción en un solo
 * sitio.
 *
 * ── Lo que haría falta para integrarlo de verdad ────────────────────────────
 *
 * Tres vías, y ninguna es código:
 *
 * 1. **OpenBCB**, que el Banco Central lanzó en octubre de 2025: APIs para
 *    generar QR BCB Bolivia y recibir la notificación del pago, sin costo, para
 *    instituciones públicas y privadas, con integración prevista con fintechs
 *    por conexión directa. Base normativa: Ley N° 1670 y el Reglamento de
 *    Cuentas Transitorias de Liquidación.
 * 2. **Directo con un banco.** El BNB, por ejemplo, pide caja de ahorros o
 *    cuenta corriente activa, y da el QR digital autogestionado o físico en
 *    agencia.
 * 3. **Por un intermediario.** CUCU declara Bs 1.200 de integración, Bs 250 al
 *    mes y tarifa por cobro; Xmart dice estar integrado con BNB, BISA y Banco
 *    Económico. Son precios declarados por los proveedores.
 *
 * El QR BCB es **interoperable por mandato del BCB**: quien paga puede ser
 * cliente de cualquier entidad del sistema financiero. Eso es lo que hace
 * viable el modelo directo — no hace falta que dueño y cuidador compartan banco.
 *
 * Y lo que cambiaría en este código: `referenciaExterna` dejaría de ser nula,
 * el QR llevaría el payload del estándar en vez del `petgo-sim://`, y la
 * confirmación vendría de un webhook del proveedor en vez del escaneo del
 * dueño. El resto del modelo —cuándo se cobra, quién registra, qué bloquea el
 * cierre— se queda igual.
 */

/** La versión del formato del QR. Va dentro para que un lector viejo lo sepa. */
export const VERSION_QR = 1;

/**
 * El esquema del QR simulado.
 *
 * `petgo-sim` y no `petgo`: el prefijo dice en la propia cadena que esto es una
 * simulación, así que aparece en cualquier sitio donde alguien inspeccione el
 * código —un lector genérico, una captura de pantalla, el documento del
 * proyecto— sin que haga falta explicarlo aparte.
 */
export const ESQUEMA_QR = 'petgo-sim';

/**
 * Cuántos bytes tiene el testigo del cobro.
 *
 * Dieciséis bytes son 128 bits, que es de sobra para algo que vive unos minutos
 * y se usa una vez. No es el código de cuatro dígitos del principio porque éste
 * no lo dicta nadie en voz alta: viaja dentro del QR, así que puede ser tan
 * largo como haga falta y no hay razón para dejarlo adivinable.
 */
const BYTES_NONCE = 16;

/** Un testigo nuevo para un cobro. */
export function nonceCobro(): string {
  return randomBytes(BYTES_NONCE).toString('hex');
}

/**
 * ¿Coincide el testigo que devolvió el escaneo con el que se emitió?
 *
 * Con `timingSafeEqual` y no con `===`. El premio de adivinarlo es registrar un
 * pago simulado que no existió, que es pequeño, pero comparar cadena a cadena
 * filtra por cuánto tarda en fallar — y en un trabajo que presenta el escaneo
 * como prueba, la prueba no debería tener una grieta conocida.
 */
export function coincideNonce(emitido: string | null, recibido: string): boolean {
  if (!emitido) return false;

  const a = Buffer.from(emitido, 'utf8');
  const b = Buffer.from(recibido.trim(), 'utf8');

  // `timingSafeEqual` exige la misma longitud, así que la diferencia de tamaño
  // se descarta antes. Eso sí filtra el largo, que no es secreto.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * El contenido del QR.
 *
 * Lleva el monto dentro, que es la razón de ser de un QR dinámico: nadie teclea
 * la cifra, así que nadie la teclea mal. Y lleva el id de la solicitud para que
 * el escaneo sepa qué se está pagando sin preguntárselo al usuario.
 */
export function cargaQr(opciones: {
  solicitudId: string;
  monto: number;
  nonce: string;
}): string {
  const params = new URLSearchParams({
    monto: String(opciones.monto),
    nonce: opciones.nonce,
    v: String(VERSION_QR),
  });

  return `${ESQUEMA_QR}://pago/${opciones.solicitudId}?${params.toString()}`;
}

/** Lo leído de un QR, o `null` si no es uno de los nuestros. */
export type QrLeido = { solicitudId: string; monto: number; nonce: string };

/**
 * Lee un QR escaneado.
 *
 * Devuelve `null` en vez de lanzar: la cámara va a leer códigos que no son de
 * PetGo —el de un producto, el de una factura— y eso no es un error del usuario
 * ni algo que merezca una pantalla roja. La app simplemente sigue escaneando.
 */
export function leerQr(texto: string): QrLeido | null {
  let url: URL;
  try {
    url = new URL(texto.trim());
  } catch {
    return null;
  }

  if (url.protocol !== `${ESQUEMA_QR}:`) return null;

  // `petgo-sim://pago/<id>` deja el host en "pago" y el id en el camino.
  if (url.hostname !== 'pago') return null;

  const solicitudId = url.pathname.replace(/^\//, '');
  const monto = Number(url.searchParams.get('monto'));
  const nonce = url.searchParams.get('nonce');

  if (!solicitudId || !nonce || !Number.isInteger(monto) || monto <= 0) return null;

  return { solicitudId, monto, nonce };
}

// ── Las reglas ──────────────────────────────────────────────────────────────

/**
 * ¿Prueba algo esta forma de registrar el pago?
 *
 * Sólo el escaneo. El botón es el respaldo de cuando no hay cámara, y el
 * efectivo es una declaración. La función existe para que esa distinción se
 * decida en un sitio: con un booleano guardado en la base podría contradecir a
 * la vía, y entonces habría dos respuestas a la misma pregunta.
 */
export function comprobado(via: ViaPago): boolean {
  return via === ViaPago.escaneo;
}

/** Lo mínimo que hace falta saber de una solicitud para cobrarla. */
export type SolicitudParaCobro = SolicitudParaReglas & {
  metodoPago: MetodoPago;
  pagoBs: number;
  cobroNonce: string | null;
  /** Si ya hay pago registrado. */
  pagado: boolean;
};

/**
 * La ventana en que se cobra: desde que el cuidador registra la devolución
 * hasta que el dueño cierra el servicio.
 *
 * No antes, y eso es deliberado. En efectivo se paga cuando el perro vuelve, no
 * cuando se acuerda el paseo, y la simulación no tiene por qué inventarse un
 * momento distinto sólo porque sea digital. Cobrar por adelantado sería otro
 * producto —con depósitos, cancelaciones y reembolsos— y no es el que se está
 * defendiendo.
 */
export function cobroAbierto(solicitud: SolicitudParaCobro): boolean {
  return (
    solicitud.estado === EstadoServicio.proceso &&
    solicitud.awaitingConfirmation &&
    !solicitud.pagado
  );
}

/**
 * El cuidador abre el cobro y se le genera el QR.
 *
 * Sólo él, porque es quien recibe el dinero, y sólo con método QR: en efectivo
 * no hay nada que mostrar.
 */
export function exigirPuedeCobrar(
  solicitud: SolicitudParaCobro,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.cuidador) {
    throw errorProhibido('Sólo el cuidador asignado puede cobrar este paseo');
  }

  if (solicitud.metodoPago !== MetodoPago.qr) {
    throw errorConflicto(
      'Este paseo se paga en efectivo, no hay QR que mostrar',
      'pagoEnEfectivo',
    );
  }

  if (solicitud.pagado) {
    throw errorConflicto('Este paseo ya está pagado', 'yaPagado');
  }

  if (!cobroAbierto(solicitud)) {
    throw errorConflicto(
      'Primero registra la devolución de la mascota, y después cobra',
      'faltaDevolucion',
    );
  }
}

/**
 * El dueño registra el pago.
 *
 * El `via` decide qué se exige. Con `escaneo` hace falta el testigo del QR, y
 * eso lo comprueba el servicio, que es quien lo tiene guardado. Con `efectivo`
 * no hace falta nada más que ser el dueño: está declarando algo que la app no
 * puede verificar, y así se guarda.
 */
export function exigirPuedePagar(
  solicitud: SolicitudParaCobro,
  usuarioId: string,
  via: ViaPago,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.dueno) {
    throw errorProhibido('Sólo el dueño paga el servicio');
  }

  if (solicitud.pagado) {
    throw errorConflicto('Este paseo ya está pagado', 'yaPagado');
  }

  if (!cobroAbierto(solicitud)) {
    throw errorConflicto(
      'Todavía no hay nada que pagar: falta que el cuidador registre la devolución',
      'faltaDevolucion',
    );
  }

  // La vía tiene que corresponder al método. Pagar en efectivo un paseo
  // acordado por QR —o al revés— dejaría un registro que contradice a la
  // solicitud, y es la clase de incoherencia que después nadie sabe leer.
  const esperada =
    solicitud.metodoPago === MetodoPago.efectivo ? ViaPago.efectivo : null;

  if (esperada !== null && via !== esperada) {
    throw errorConflicto('Este paseo se acordó en efectivo', 'pagoEnEfectivo');
  }

  if (solicitud.metodoPago === MetodoPago.qr && via === ViaPago.efectivo) {
    throw errorConflicto('Este paseo se acordó por QR', 'pagoPorQr');
  }
}

/**
 * ¿Falta pagar para poder cerrar el servicio?
 *
 * **Sólo cuando es por QR**, y la asimetría es el punto: la app puede exigir lo
 * que puede comprobar. Con QR el pago deja rastro —el escaneo o, a falta de
 * cámara, el botón— así que tiene sentido pedirlo antes del cierre. En efectivo
 * el dinero cambia de manos fuera de la app, y bloquear el cierre por algo que
 * no se puede verificar sólo conseguiría servicios abiertos para siempre.
 */
export function faltaPagarParaCerrar(solicitud: SolicitudParaCobro): boolean {
  return solicitud.metodoPago === MetodoPago.qr && !solicitud.pagado;
}

/** El mensaje de ese bloqueo, en un sitio para que diga siempre lo mismo. */
export function exigirPagadoParaCerrar(solicitud: SolicitudParaCobro): void {
  if (faltaPagarParaCerrar(solicitud)) {
    throw errorConflicto(
      'Antes de cerrar el servicio, paga el QR del cuidador',
      'faltaPagar',
    );
  }
}
