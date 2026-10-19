import type { Entrega, EstadoServicio, Rol, Solicitud } from './tipos';

/**
 * Reglas de estado del servicio.
 *
 * Son del cliente y no se negocian. La autoridad es el backend
 * (`petgo-backend/src/domain/status.ts`): esto es un espejo, y existe sólo
 * para decidir **qué botones se pintan**. La app nunca debe permitir una
 * transición que el backend vaya a rechazar, pero tampoco es la que la
 * autoriza — si los dos discrepan, manda el servidor.
 *
 * El estado sigue **la custodia del perro**, no el papeleo: cambia de manos dos
 * veces, y ésos son los dos únicos puntos donde hacen falta los dos.
 *
 * 1. `publicada → aceptada → enCamino → proceso → finalizada`.
 *    `cancelada` es terminal y alcanzable desde cualquier punto.
 *    `vencida` también, y no la provoca nadie: la pone el barrido del servidor
 *    cuando llega la hora del paseo y la solicitud sigue publicada.
 * 1b. **Hay una segunda puerta: `propuesta → aceptada`.** El dueño le pide el
 *    paseo a un cuidador concreto, dentro de su horario, y el cuidador
 *    responde. Las dos puertas desembocan en `aceptada` y de ahí todo es
 *    idéntico. Si dice que no, la solicitud va a `cancelada` y **no** se
 *    publica para otros, porque el dueño eligió a ése a propósito.
 * 2. El cuidador pasa de `aceptada` a `enCamino` él solo. Es el único avance
 *    unilateral que queda, y lo es porque sólo informa.
 * 3. **`→ proceso` no se alcanza con un botón: hace falta el código de cuatro
 *    dígitos del dueño.** Es el primer traspaso.
 * 4. Desde `proceso` el cuidador marca el fin del paseo, lo que **no** finaliza
 *    el servicio: activa `awaitingConfirmation` y deja el estado en `proceso`.
 * 5. **Sólo el dueño** cierra el servicio como `finalizada`. Es el segundo.
 * 6. **Ambas partes** pueden cancelar antes de un estado terminal.
 * 7. Mientras `awaitingConfirmation` esté activo, el cuidador no avanza más.
 * 8. Agotados los intentos del código, la entrega sólo la confirma el dueño.
 *
 * La bandera de la regla 4 existe precisamente para separar "el cuidador
 * terminó" de "el dueño cerró". Sin ella la regla no se puede expresar.
 */

export const SECUENCIA: readonly EstadoServicio[] = [
  'publicada',
  'aceptada',
  'enCamino',
  'proceso',
  'finalizada',
];

export const ESTADOS_TERMINALES: readonly EstadoServicio[] = [
  'finalizada',
  'cancelada',
  'vencida',
];

export function esTerminal(estado: EstadoServicio): boolean {
  return ESTADOS_TERMINALES.includes(estado);
}

/** El siguiente estado de la secuencia, o `null` si no lo hay. */
export function siguienteEstado(estado: EstadoServicio): EstadoServicio | null {
  const i = SECUENCIA.indexOf(estado);
  if (i < 0 || i >= SECUENCIA.length - 1) return null;
  return SECUENCIA[i + 1];
}

/**
 * ¿Puede el cuidador avanzar el estado con un botón?
 *
 * **Sólo en `aceptada`, para decir que va en camino.** Es el único paso que
 * avanza con un toque, y lo es porque sólo informa: nada se arriesga al
 * anunciar que vas para allá.
 *
 * Los otros dos salieron de aquí porque los dos son traspasos del perro y los
 * dos piden prueba — entrar en `proceso` necesita el código del dueño, y
 * terminar necesita la foto del cuidador. Mientras fueron botones, el cuidador
 * declaraba por su cuenta que tenía el perro en la mano y que lo había
 * devuelto.
 */
export function cuidadorPuedeAvanzar(solicitud: Solicitud): boolean {
  if (esTerminal(solicitud.estado)) return false;
  if (solicitud.awaitingConfirmation) return false;
  if (!solicitud.cuidadorId) return false;
  // Y tampoco en `propuesta`, aunque ahí haya cuidador: desde una propuesta no
  // se avanza, se responde. Lo cubre `cuidadorDebeResponder`.
  return solicitud.estado === 'aceptada';
}

/**
 * Al cuidador le toca responder un pedido directo.
 *
 * Es la única acción que tiene en `propuesta`, y son dos salidas —aceptar o
 * decir que no puede— así que la pantalla pinta dos botones y no uno.
 *
 * No se mezcla con `cuidadorPuedeAvanzar`: aquello es un botón que mueve el
 * estado un paso, y esto es una decisión con dos destinos distintos. Tratarlas
 * igual obligaría a que "avanzar" significara dos cosas según el estado, que es
 * exactamente lo que hacía el flujo viejo antes de sacarle el código y la
 * devolución.
 */
export function cuidadorDebeResponder(solicitud: Solicitud): boolean {
  return solicitud.estado === 'propuesta' && Boolean(solicitud.cuidadorId);
}

/** El dueño pidió y está esperando. No tiene nada que hacer más que esperar. */
export function duenoEsperaRespuesta(solicitud: Solicitud): boolean {
  return solicitud.estado === 'propuesta';
}

/**
 * Este pedido se rechazó, y por eso la solicitud está cancelada.
 *
 * Se distingue de una cancelación normal por el historial: una propuesta que
 * acabó cancelada pasó por el hito `propuesta` y nunca llegó a `aceptada`. El
 * estado solo no sirve —`cancelada` es `cancelada`— y mirar el `cuidadorId`
 * tampoco, porque un servicio ya aceptado y cancelado después también lo
 * conserva.
 *
 * Importa porque es la única cancelación que deja al dueño con algo que hacer:
 * el detalle le ofrece los otros huecos de ese mismo cuidador, o buscar otro.
 * Sin esto, "cancelada" sería un callejón sin salida.
 */
export function fueRechazada(solicitud: Solicitud): boolean {
  if (solicitud.estado !== 'cancelada') return false;

  const pidio = solicitud.hitos.some(
    (h) => h.clave === 'propuesta' && h.fase !== 'pendiente',
  );
  const acepto = solicitud.hitos.some(
    (h) => h.clave === 'aceptada' && h.fase !== 'pendiente',
  );

  return pidio && !acepto;
}

/**
 * Al cuidador le toca registrar la devolución.
 *
 * El paseo está en marcha y todavía no la registró. Es el espejo de
 * `cuidadorDebeEntregar`: los dos extremos del paseo piden prueba, y éste es el
 * de salida.
 */
export function cuidadorDebeDevolver(solicitud: Solicitud): boolean {
  return (
    solicitud.estado === 'proceso' &&
    !solicitud.awaitingConfirmation &&
    Boolean(solicitud.cuidadorId)
  );
}

/**
 * El cuidador tiene que teclear el código para empezar el paseo.
 *
 * Mira el bloque `entrega` **y** el estado, y hacen falta los dos. El bloque,
 * porque es el servidor quien decide si hay algo que entregar: en el hilo de un
 * cuidador descartado no viene aunque la solicitud esté aceptada. Y el estado,
 * porque la casilla no aparece hasta `enCamino`.
 *
 * Esa espera es deliberada. En `aceptada` el paseo puede ser para dentro de dos
 * días, y una casilla de código esperando desde entonces sugiere que hay algo
 * que hacer cuando no lo hay. Pidiéndola sólo al ir en camino, los dos pasos se
 * leen en orden: aviso que salgo, llego, me dan el código, empieza el paseo.
 *
 * **El servidor sí acepta el código desde `aceptada`**, y la diferencia es a
 * propósito: si el toque de "voy en camino" no llegó —sin cobertura, por
 * ejemplo—, el cuidador no se queda tirado en la puerta. La app ofrece el camino
 * normal; el servidor aguanta el raro.
 */
export function cuidadorDebeEntregar(
  entrega: Entrega | null,
  estado: EstadoServicio,
): boolean {
  return entrega !== null && !entrega.agotado && estado === 'enCamino';
}

/**
 * Si la tarjeta del traspaso tiene algo que decirle a quien la mira.
 *
 * La necesitan las dos pantallas **antes** de pintar el marco: una tarjeta o
 * una barra vacías ocupan sitio y no dicen nada, y en el chat una franja en
 * blanco encima del compositor se lee como un fallo.
 *
 * Los tres casos, en orden de precedencia:
 *
 * - Bloqueado: les toca a los dos. El cuidador tiene que saber que ya no sirve
 *   teclear, y el dueño que ahora depende de él.
 * - El dueño: desde que acepta. Tenerlo a mano antes de que el cuidador llegue
 *   es justamente de lo que sirve.
 * - El cuidador: sólo al ir en camino.
 *
 * Devuelve un predicado de tipo y no un booleano: donde se comprueba, lo que
 * viene después ya puede tratar el bloque como presente sin repetir el `?`.
 */
export function hayQueMostrarEntrega(
  entrega: Entrega | null,
  esDueno: boolean,
  estado: EstadoServicio,
): entrega is Entrega {
  if (!entrega) return false;
  if (entrega.agotado) return true;
  if (esDueno) return true;
  return cuidadorDebeEntregar(entrega, estado);
}

/** Al dueño le toca dictar el código, mientras le quede vida. */
export function duenoDictaCodigo(entrega: Entrega | null): boolean {
  return entrega !== null && entrega.codigo !== null && !entrega.agotado;
}

/** Sólo el dueño cierra, y sólo cuando el cuidador ya marcó el fin. */
export function duenoPuedeConfirmar(solicitud: Solicitud): boolean {
  return solicitud.awaitingConfirmation && !esTerminal(solicitud.estado);
}

/**
 * ¿Llegó a empezar el paseo? Es la condición para que exista recorrido.
 *
 * Se mira el hito y no el estado porque el estado no basta: un servicio
 * `cancelada` puede tener recorrido —se canceló a mitad del paseo— y otro
 * también `cancelada` no tenerlo nunca. El hito guarda si se pasó por ahí, que
 * es justo la pregunta.
 */
export function elPaseoEmpezo(solicitud: Solicitud): boolean {
  return solicitud.hitos.some((h) => h.clave === 'proceso' && h.fase !== 'pendiente');
}

/** Ambas partes, en cualquier momento antes de un estado terminal. */
export function puedeCancelar(solicitud: Solicitud): boolean {
  return !esTerminal(solicitud.estado);
}

/**
 * El cuidador se ofrece sólo a lo que sigue publicado, no es suyo y no ha
 * ofrecido ya.
 *
 * Lo último lo decide el servidor y viaja en la solicitud, no se deduce aquí:
 * la app no tiene la lista de intereses, y aunque la tuviera, al reabrir la
 * pantalla el botón volvería a aparecer activo.
 */
export function puedeManifestarInteres(solicitud: Solicitud, usuarioId: string): boolean {
  return (
    solicitud.estado === 'publicada' &&
    !solicitud.cuidadorId &&
    solicitud.duenoId !== usuarioId &&
    !solicitud.yaMeOfreci
  );
}

/** El dueño elige entre los interesados sólo mientras siga publicada. */
export function puedeElegirCuidador(solicitud: Solicitud, rol: Rol): boolean {
  return rol === 'dueno' && solicitud.estado === 'publicada';
}

/**
 * Hay hilo de chat en cuanto hay cuidador asignado: la conversación se ancla a
 * la solicitud, no a un par de usuarios.
 */
export function tieneConversacion(solicitud: Solicitud): boolean {
  return Boolean(solicitud.cuidadorId);
}
