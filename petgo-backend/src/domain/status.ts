import { EstadoServicio, Rol } from '../generated/prisma/enums.js';
import { errorConflicto, errorProhibido } from '../lib/errores.js';

/**
 * Reglas de estado del servicio. **Ésta es la autoridad.**
 *
 * La app tiene un espejo de estas reglas en `src/api/estados.ts`, pero sólo
 * para decidir qué botones pinta. Quien autoriza una transición es este
 * archivo, y todo lo que pase por él tiene que pasar por aquí — incluida
 * cualquier herramienta interna que se añada después.
 *
 * **El estado sigue la custodia del perro, no el papeleo.** La custodia cambia
 * de manos exactamente dos veces —cuando el dueño entrega y cuando el cuidador
 * devuelve— y ésos son los dos únicos puntos donde hace falta el acuerdo de
 * los dos. Lo que pasa entre medias el cuidador lo informa solo, porque es
 * información y no custodia: nada se arriesga al decir "voy en camino".
 *
 * 1. `publicada → aceptada → enCamino → proceso → finalizada`.
 *    `cancelada` es terminal y alcanzable desde cualquier punto.
 * 1b. **Hay una segunda puerta de entrada: `propuesta → aceptada`.** El dueño
 *    le pide el paseo a un cuidador concreto, dentro de su horario declarado, y
 *    el cuidador responde. Las dos puertas desembocan en `aceptada` y de ahí
 *    todo lo demás es idéntico — el código, el recorrido, la devolución, el
 *    cierre del dueño. Lo único que cambia es quién toma la iniciativa.
 *    Si el cuidador dice que no, la solicitud va a `cancelada` y **no** se
 *    publica para otros: el dueño eligió a ése a propósito, y repartir su
 *    paseo entre desconocidos no es lo que pidió. Conserva el `cuidadorId`
 *    para que su detalle pueda ofrecer los otros huecos de ese mismo cuidador.
 * 2. El cuidador pasa de `aceptada` a `enCamino` él solo. Es el único avance
 *    unilateral que queda, y lo es porque sólo informa.
 * 3. **`→ proceso` no se alcanza con un botón: hace falta el código de cuatro
 *    dígitos del dueño.** Es el primer traspaso, y el código prueba que los
 *    dos estaban ahí — no sólo que los dos estaban de acuerdo.
 * 4. Desde `proceso` el cuidador **registra la devolución** —con una foto, y
 *    diciendo quién recibió al perro—, lo que **no** finaliza el servicio:
 *    activa `awaitingConfirmation` y deja el estado en `proceso`.
 * 5. **Sólo el dueño** cierra el servicio como `finalizada`, vía
 *    `POST /api/requests/:id/confirm`. Es el segundo traspaso.
 * 6. **Ambas partes** pueden cancelar en cualquier momento antes de un estado
 *    terminal.
 * 7. Mientras `awaitingConfirmation` esté activo, el cuidador no avanza más.
 * 8. Pasados `INTENTOS_ENTREGA_MAX` fallos, el código deja de servir y la
 *    entrega sólo la confirma el dueño desde su propio teléfono.
 * 9. El cuidador comparte su ubicación **sólo mientras el paseo está en curso**:
 *    desde que el código abre `proceso` hasta que marca el fin. Ni antes, que
 *    todavía no tiene al perro, ni después, que el paseo acabó.
 * 10. La devolución exige **foto**. El dueño puede no estar cuando el perro
 *    vuelve, así que el registro dice quién lo recibió: él, la persona que
 *    autorizó, u otra con su nombre.
 *
 * La bandera de la regla 4 existe precisamente para separar "el cuidador
 * terminó" de "el dueño cerró". Sin ella, `finalizada` querría decir dos cosas
 * distintas según quién la hubiera puesto.
 */

export const SECUENCIA = [
  EstadoServicio.publicada,
  EstadoServicio.aceptada,
  EstadoServicio.enCamino,
  EstadoServicio.proceso,
  EstadoServicio.finalizada,
] as const;

export const TERMINALES = [
  EstadoServicio.finalizada,
  EstadoServicio.cancelada,
  EstadoServicio.vencida,
] as const;

/**
 * Los estados en los que el perro sigue con su dueño.
 *
 * El traspaso se acepta desde cualquiera de los dos, y eso **no** coincide con
 * lo que ofrece la app: ahí la casilla del código no aparece hasta `enCamino`,
 * para que el cuidador no la vea esperando dos días antes del paseo. La
 * diferencia es deliberada y va en esta dirección a propósito — el servidor
 * aguanta más de lo que la app propone. Si el toque de "voy en camino" no llegó
 * (sin cobertura, por ejemplo), el cuidador no se queda tirado en la puerta.
 *
 * Lo que no puede pasar es lo contrario: que la app ofrezca algo que el
 * servidor rechace.
 */
export const ANTES_DEL_PASEO = [
  EstadoServicio.aceptada,
  EstadoServicio.enCamino,
] as const;

/**
 * Cuántos fallos aguanta el código antes de morir.
 *
 * Cuatro dígitos son diez mil combinaciones; cinco intentos dejan la
 * probabilidad de acertar a ciegas en el 0,05 %. Y a quien le acaban de dictar
 * el código, cinco le sobran: el tope molesta a un atacante y no a un cuidador
 * con los dedos fríos.
 */
export const INTENTOS_ENTREGA_MAX = 5;

/** Lo mínimo que hace falta saber de una solicitud para decidir. */
export type SolicitudParaReglas = {
  estado: EstadoServicio;
  awaitingConfirmation: boolean;
  duenoId: string;
  cuidadorId: string | null;
  intentosEntrega: number;
};

export function esTerminal(estado: EstadoServicio): boolean {
  return (TERMINALES as readonly EstadoServicio[]).includes(estado);
}

/** El siguiente de la secuencia, o `null` si no lo hay. */
export function siguienteEstado(estado: EstadoServicio): EstadoServicio | null {
  const i = (SECUENCIA as readonly EstadoServicio[]).indexOf(estado);
  if (i < 0 || i >= SECUENCIA.length - 1) return null;
  return SECUENCIA[i + 1]!;
}

/** El papel de este usuario en esta solicitud, o `null` si es un tercero. */
export function papelEn(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): Rol | null {
  if (solicitud.duenoId === usuarioId) return Rol.dueno;
  if (solicitud.cuidadorId === usuarioId) return Rol.cuidador;
  return null;
}

// ── El traspaso del perro ───────────────────────────────────────────────────

/** Hay un perro pendiente de entregar: ya hay cuidador y el paseo no empezó. */
export function entregaPendiente(solicitud: SolicitudParaReglas): boolean {
  return (
    solicitud.cuidadorId !== null &&
    (ANTES_DEL_PASEO as readonly EstadoServicio[]).includes(solicitud.estado)
  );
}

/** El código se gastó: ya no sirve para nada y hay que ir por el respaldo. */
export function codigoAgotado(solicitud: SolicitudParaReglas): boolean {
  return solicitud.intentosEntrega >= INTENTOS_ENTREGA_MAX;
}

/**
 * Regla 3: el cuidador asignado puede intentar el código.
 *
 * No comprueba el código —eso es cosa del servicio, que es quien lo tiene—,
 * sólo que tenga sentido intentarlo.
 */
export function exigirPuedeEntregar(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.cuidador) {
    throw errorProhibido('Sólo el cuidador asignado puede empezar el paseo');
  }

  if (solicitud.estado === EstadoServicio.proceso) {
    throw errorConflicto('El paseo ya está en marcha');
  }

  if (esTerminal(solicitud.estado)) {
    throw errorConflicto('Este servicio ya terminó');
  }

  if (!entregaPendiente(solicitud)) {
    throw errorConflicto('No puedes empezar este paseo ahora');
  }

  // Regla 8. El mensaje dice qué hacer, porque el cuidador está en la puerta
  // y lo único que le sirve es saber que ahora le toca al dueño.
  if (codigoAgotado(solicitud)) {
    throw errorConflicto(
      'El código quedó bloqueado por demasiados intentos. Pídele al dueño que confirme la entrega desde su teléfono.',
      'codigoAgotado',
    );
  }
}

/**
 * Regla 8: el respaldo del dueño, y **sólo** tras agotarse el código.
 *
 * Que esté cerrado detrás de los intentos fallidos es el punto. Si el dueño
 * pudiera confirmar la entrega desde el principio, el código sobraría: a la
 * semana los cuidadores pedirían "dale nomás" por el chat y la prueba de
 * presencia se habría convertido en un trámite más. Abierto sólo cuando el
 * código falla, es lo que salva la entrega sin batería, sin señal o con el
 * teléfono del dueño en casa.
 */
export function exigirPuedeConfirmarEntrega(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.dueno) {
    throw errorProhibido('Sólo el dueño puede confirmar la entrega');
  }

  if (solicitud.estado === EstadoServicio.proceso) {
    throw errorConflicto('El paseo ya está en marcha');
  }

  if (esTerminal(solicitud.estado)) {
    throw errorConflicto('Este servicio ya terminó');
  }

  if (!entregaPendiente(solicitud)) {
    throw errorConflicto('No hay ninguna entrega pendiente');
  }

  if (!codigoAgotado(solicitud)) {
    throw errorConflicto(
      'Dale tu código al cuidador para que empiece el paseo',
      'usaElCodigo',
    );
  }
}

// ── El recorrido del paseo ──────────────────────────────────────────────────

/**
 * El suelo del filtro de movimiento, en metros.
 *
 * Un teléfono quieto no devuelve siempre las mismas coordenadas: salta unos
 * metros a cada lectura. Sin filtro, un cuidador parado en un semáforo genera
 * una maraña de puntos que dibuja un garabato donde no hubo movimiento, y
 * guarda una fila por lectura para no decir nada.
 *
 * Es un **suelo** y no el umbral entero: el umbral de verdad lo pone cada
 * lectura con su propia precisión, en `umbralDeMovimiento`. Cinco metros es el
 * mínimo absoluto incluso con señal perfecta, porque por debajo de eso ningún
 * GPS de teléfono distingue un paso de su propio ruido.
 */
export const METROS_MINIMOS_ENTRE_PUNTOS = 5;

/**
 * Cuánto tiene que haberse movido **esta** lectura para que cuente.
 *
 * La regla en una frase: **un movimiento menor que la incertidumbre del propio
 * GPS no es un movimiento.** Si el teléfono dice "estoy aquí, con quince
 * metros de error", un desplazamiento de ocho metros respecto al punto anterior
 * cabe entero dentro de ese error y no prueba nada.
 *
 * Un umbral fijo tenía que elegir entre dos males: alto, y perdía movimiento
 * real cuando la señal era buena; bajo, y grababa ruido cuando era mala.
 * Atándolo a la precisión reportada, se aprieta solo donde la señal es sucia
 * —entre edificios, bajo árboles— y se suelta donde es limpia, que es cuando
 * conviene dibujar fino.
 *
 * Sin precisión reportada se usa el suelo: no se puede medir la duda, así que
 * se asume la mejor y se filtra lo mínimo.
 */
export function umbralDeMovimiento(precision: number | null | undefined): number {
  return Math.max(METROS_MINIMOS_ENTRE_PUNTOS, precision ?? 0);
}

/**
 * Regla 9: ¿tiene que estar compartiendo su ubicación el cuidador ahora mismo?
 *
 * `proceso` y la bandera a la vez, y la bandera es la parte que no se ve venir:
 * cuando el cuidador marca el fin del paseo el estado **sigue** en `proceso`
 * hasta que el dueño confirme, pero el paseo ya terminó. Seguir leyendo el GPS
 * a partir de ahí sería rastrear a alguien que ya devolvió el perro.
 */
export function compartiendoUbicacion(solicitud: SolicitudParaReglas): boolean {
  return (
    solicitud.estado === EstadoServicio.proceso && !solicitud.awaitingConfirmation
  );
}

/**
 * Regla 9: el recorrido lo ven las dos partes, y nadie más.
 *
 * Tiene su propia función en vez de reusar `exigirParticipante` por el mensaje:
 * aquél dice "no participas en esta conversación", que es lo correcto en el chat
 * y desconcertante cuando lo que pediste era un mapa.
 *
 * **El cuidador también lo ve, y es deliberado.** Cuando se comparte la
 * ubicación de alguien, esa persona tiene que poder ver exactamente qué se
 * compartió.
 */
export function exigirPuedeVerRecorrido(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) === null) {
    throw errorProhibido('No participas en este servicio');
  }
}

/** Regla 9: sólo el cuidador asignado, y sólo con el paseo en curso. */
export function exigirPuedeCompartirUbicacion(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.cuidador) {
    throw errorProhibido('Sólo el cuidador del paseo comparte su ubicación');
  }

  if (!compartiendoUbicacion(solicitud)) {
    throw errorConflicto(
      'Este paseo no está en curso',
      'paseoNoEnCurso',
    );
  }
}

/**
 * Quién puede ver el contacto de respaldo del dueño.
 *
 * El dueño, y el cuidador **asignado**. Nadie más: es el teléfono de un tercero
 * que no usa la app y que no eligió aparecer en ella, así que un cuidador que
 * sólo está mirando el mapa no tiene nada que hacer con él. Misma regla que
 * protege el teléfono del dueño antes de cerrar el trato.
 *
 * **El `cuidadorId` no sobra, y por poco.** La consulta de solicitudes cercanas
 * serializa solicitudes *publicadas* diciendo que quien mira es un cuidador —
 * porque lo es, el mapa es suyo. Con sólo el papel como condición, el contacto
 * de respaldo de cualquier dueño habría viajado a todos los teléfonos que
 * abrieran esa pestaña.
 */
export function puedeVerAutorizado(
  papel: Rol | null | undefined,
  cuidadorId: string | null,
): boolean {
  if (papel === Rol.dueno) return true;
  return papel === Rol.cuidador && cuidadorId !== null;
}

// ── La devolución del perro ─────────────────────────────────────────────────

/**
 * Regla 10: el cuidador registra la devolución.
 *
 * Es el segundo traspaso, y simétrico del primero: la entrega la prueba el
 * código del dueño y la devolución la prueba una foto del cuidador. Lo que
 * cambia es quién aporta la prueba, porque cambia quién tiene algo que
 * demostrar — al empezar, que el perro salió de casa; al terminar, que volvió.
 *
 * No finaliza el servicio: activa `awaitingConfirmation` y deja el estado en
 * `proceso`. Cerrarlo sigue siendo cosa del dueño, y que su confirmación sea
 * asíncrona es justo lo que hace que su ausencia no bloquee nada — confirma
 * cuando llegue a casa y vea la foto.
 */
export function exigirPuedeDevolver(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.cuidador) {
    throw errorProhibido('Sólo el cuidador del paseo registra la devolución');
  }

  if (esTerminal(solicitud.estado)) {
    throw errorConflicto('Este servicio ya terminó');
  }

  if (solicitud.estado !== EstadoServicio.proceso) {
    throw errorConflicto('El paseo todavía no ha empezado');
  }

  if (solicitud.awaitingConfirmation) {
    throw errorConflicto(
      'Ya registraste la devolución. Falta que el dueño confirme.',
    );
  }
}

// ── El avance del cuidador ──────────────────────────────────────────────────

/**
 * Qué va a pasar si el cuidador pulsa su botón de avanzar.
 *
 * Ya sólo hay una posibilidad: `aceptada → enCamino`. Los otros dos pasos
 * salieron de aquí porque los dos son traspasos del perro y los dos piden
 * prueba — el código para empezar, la foto para terminar.
 */
export type AccionCuidador = { tipo: 'avanzar'; siguiente: EstadoServicio };

/**
 * Resuelve la acción del cuidador, o lanza el error que corresponda.
 *
 * Lanza en vez de devolver `null` porque cada motivo de rechazo tiene su propio
 * mensaje, y el cliente los muestra tal cual: "El servicio ya está finalizado"
 * no es lo mismo que "Estás esperando la confirmación del dueño".
 */
export function resolverAccionCuidador(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): AccionCuidador {
  if (papelEn(solicitud, usuarioId) !== Rol.cuidador) {
    throw errorProhibido('Sólo el cuidador asignado puede actualizar el estado');
  }

  if (solicitud.estado === EstadoServicio.finalizada) {
    throw errorConflicto('El servicio ya está finalizado');
  }

  if (solicitud.estado === EstadoServicio.cancelada) {
    throw errorConflicto('El servicio está cancelado');
  }

  // Regla 7: la bandera bloquea al cuidador hasta que el dueño cierre.
  if (solicitud.awaitingConfirmation) {
    throw errorConflicto(
      'Ya marcaste el paseo como terminado. Falta que el dueño lo confirme.',
    );
  }

  // Regla 4: desde `proceso` el final se registra con foto, así que tampoco hay
  // botón aquí. Era lo que quedaba del final viejo — un toque y listo, sin
  // constancia de que el perro hubiera vuelto ni de a quién.
  if (solicitud.estado === EstadoServicio.proceso) {
    throw errorConflicto(
      'Para terminar el paseo tienes que registrar la devolución con una foto',
      'faltaDevolucion',
    );
  }

  // Regla 1b: desde `propuesta` no se avanza, se responde. `SECUENCIA` no
  // incluye ese estado —es una entrada paralela, no un paso intermedio— así
  // que sin este caso el cuidador recibiría el "no puedes avanzar" genérico de
  // más abajo, que no le dice qué hacer.
  if (solicitud.estado === EstadoServicio.propuesta) {
    throw errorConflicto(
      'Este paseo te lo pidieron a ti: acéptalo o dile al dueño que no puedes',
      'faltaResponder',
    );
  }

  // Regla 3: el paso a `proceso` es el traspaso del perro, y ése no lo da un
  // botón. Antes sí, y era el agujero del flujo: el cuidador declaraba por su
  // cuenta que tenía el perro en la mano.
  if (solicitud.estado === EstadoServicio.enCamino) {
    throw errorConflicto(
      'Para empezar el paseo necesitas el código de cuatro dígitos del dueño',
      'faltaCodigo',
    );
  }

  const siguiente = siguienteEstado(solicitud.estado);

  // Regla 5: el cuidador nunca llega a `finalizada`. Si la secuencia lo llevara
  // ahí, es que algo se coló antes.
  if (!siguiente || siguiente === EstadoServicio.finalizada) {
    throw errorConflicto('No puedes avanzar este servicio ahora');
  }

  return { tipo: 'avanzar', siguiente };
}

/**
 * Regla 5: comprueba que este usuario puede cerrar el servicio.
 *
 * `POST /api/requests/:id/confirm` es **el único camino a `finalizada`** y sólo
 * el dueño puede recorrerlo.
 */
export function exigirPuedeConfirmar(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.dueno) {
    throw errorProhibido('Sólo el dueño puede confirmar la finalización');
  }

  if (solicitud.estado === EstadoServicio.finalizada) {
    throw errorConflicto('El servicio ya está finalizado');
  }

  if (solicitud.estado === EstadoServicio.cancelada) {
    throw errorConflicto('El servicio está cancelado');
  }

  if (!solicitud.awaitingConfirmation) {
    throw errorConflicto('El cuidador todavía no marcó el fin del paseo');
  }
}

/** Regla 6: ambas partes cancelan, hasta que el estado sea terminal. */
export function exigirPuedeCancelar(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) === null) {
    throw errorProhibido('No participas en este servicio');
  }

  if (solicitud.estado === EstadoServicio.finalizada) {
    throw errorConflicto('El servicio ya está finalizado');
  }

  if (solicitud.estado === EstadoServicio.cancelada) {
    throw errorConflicto('El servicio ya estaba cancelado');
  }
}

/**
 * Regla 1b: el cuidador al que le pidieron el paseo responde.
 *
 * Sólo él, y sólo mientras la propuesta siga en pie. Que no pueda responder una
 * ajena es lo que impide que un cuidador se cuele en el paseo que otro tenía
 * pedido, y el 403 lo dice así en vez de con un 404: él sabe que esa solicitud
 * existe, porque le llegó el aviso o le pasaron el enlace.
 */
export function exigirPuedeResponderPropuesta(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.cuidador) {
    throw errorProhibido('Sólo el cuidador al que le pidieron el paseo puede responder');
  }

  if (solicitud.estado === EstadoServicio.cancelada) {
    throw errorConflicto('Este pedido ya se canceló');
  }

  if (solicitud.estado === EstadoServicio.vencida) {
    throw errorConflicto('Este pedido venció sin respuesta');
  }

  if (solicitud.estado !== EstadoServicio.propuesta) {
    throw errorConflicto('Ya respondiste a este pedido', 'yaRespondida');
  }
}

/** Un cuidador se ofrece sólo a una solicitud publicada, libre y ajena. */
export function exigirPuedeManifestarInteres(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (solicitud.duenoId === usuarioId) {
    throw errorProhibido('No puedes ofrecerte a tu propia solicitud');
  }

  if (solicitud.estado !== EstadoServicio.publicada || solicitud.cuidadorId) {
    throw errorConflicto('Esta solicitud ya tiene cuidador', 'yaTomada');
  }
}

/** El dueño elige entre los interesados sólo mientras siga publicada. */
export function exigirPuedeAceptarInteresado(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): void {
  if (papelEn(solicitud, usuarioId) !== Rol.dueno) {
    throw errorProhibido('Sólo el dueño puede elegir al cuidador');
  }

  if (solicitud.estado !== EstadoServicio.publicada || solicitud.cuidadorId) {
    throw errorConflicto('Esta solicitud ya tiene cuidador', 'yaTomada');
  }
}

/**
 * Hay hilo de chat en cuanto hay cuidador asignado: la conversación se ancla a
 * la solicitud, no a un par de usuarios.
 */
export function tieneConversacion(solicitud: SolicitudParaReglas): boolean {
  return solicitud.cuidadorId !== null;
}

/** Sólo las dos partes de un servicio leen y escriben en su hilo. */
export function exigirParticipante(
  solicitud: SolicitudParaReglas,
  usuarioId: string,
): Rol {
  const papel = papelEn(solicitud, usuarioId);
  if (papel === null) throw errorProhibido('No participas en esta conversación');
  return papel;
}
