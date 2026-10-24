import {
  EstadoServicio,
  MetodoPago,
  ReceptorDevolucion,
  Rol,
  ViaPago,
} from '../../generated/prisma/enums.js';
import {
  codigoAgotado,
  entregaPendiente,
  puedeVerAutorizado,
} from '../../domain/status.js';
import { cobroAbierto, comprobado, faltaPagarParaCerrar } from '../../domain/pago.js';
import { estrellasDibujadas, puedeCalificar } from '../../domain/reputacion.js';
import { serializarUsuario } from '../auth/auth.routes.js';
import { diaRelativo, faltaPara, fechaHora, hora } from '../../lib/fechas.js';
import {
  bolivianos,
  codigoSolicitud,
  distancia,
  distanciaLarga,
  duracion,
  etiquetaMetodoPago,
  etiquetaSexo,
  etiquetaTamano,
  plural,
  resumenMascota,
  unirNombres,
} from '../../lib/texto.js';

/**
 * Serializadores de solicitud.
 *
 * **Aquí es donde el backend cumple su parte del trato con la app: devolver las
 * etiquetas ya formateadas.** Todo lo que la app pinta como texto sale de este
 * archivo. Si hace falta una etiqueta nueva en una pantalla, se añade aquí y no
 * se construye en el cliente — así el formato vive en un solo sitio y arreglarlo
 * no obliga a publicar una versión nueva de la app.
 */

// ── Etiquetas de estado ─────────────────────────────────────────────────────

export const ETIQUETA_ESTADO: Record<EstadoServicio, string> = {
  publicada: 'Publicada',
  // Neutral a propósito: la misma etiqueta la leen los dos lados. El dueño
  // espera la respuesta del cuidador y el cuidador sabe que le esperan, así
  // que "Esperando respuesta" es cierto para ambos. "Propuesta" sería jerga
  // del modelo, no algo que nadie diga.
  propuesta: 'Esperando respuesta',
  aceptada: 'Aceptada',
  enCamino: 'En camino',
  proceso: 'En proceso',
  finalizada: 'Finalizada',
  cancelada: 'Cancelada',
  vencida: 'Vencida',
};

/**
 * Cómo se lee cada vía de pago.
 *
 * El escaneo y el respaldo dicen lo mismo —"Pagado por QR"— porque para el
 * dueño y el cuidador es lo mismo: el pago se hizo por QR. La diferencia entre
 * los dos existe en `via` y sirve para el registro, no para la pantalla;
 * explicarle a nadie que esta vez se usó el camino sin cámara sería contarle
 * cómo está hecha la app en vez de qué pasó con su plata.
 *
 * El efectivo sí se distingue, y no por scrúpulo técnico: al cuidador le
 * importa saber si el dueño pagó por QR o le dijo que ya le pagó en mano.
 */
const ETIQUETA_VIA: Record<ViaPago, string> = {
  escaneo: 'Pagado por QR',
  boton: 'Pagado por QR',
  efectivo: 'Pagado en efectivo',
};

/** Lo que las reglas del cobro necesitan de una fila ya cargada. */
function paraCobro(fila: {
  estado: EstadoServicio;
  awaitingConfirmation: boolean;
  duenoId: string;
  cuidadorId: string | null;
  intentosEntrega: number;
  metodoPago: MetodoPago;
  pagoBs: number;
  pago: { id: string } | null;
}) {
  return {
    estado: fila.estado,
    awaitingConfirmation: fila.awaitingConfirmation,
    duenoId: fila.duenoId,
    cuidadorId: fila.cuidadorId,
    intentosEntrega: fila.intentosEntrega,
    metodoPago: fila.metodoPago,
    pagoBs: fila.pagoBs,
    // El serializador no necesita el testigo: sólo decide botones, y para eso
    // basta saber si hay cobro abierto. Pedirlo obligaría a traerlo en todas
    // las consultas que serializan una solicitud.
    cobroNonce: null,
    pagado: fila.pago !== null,
  };
}

/** Lo que las reglas de la calificación necesitan de una fila ya cargada. */
function paraCalificar(fila: {
  estado: EstadoServicio;
  awaitingConfirmation: boolean;
  duenoId: string;
  cuidadorId: string | null;
  intentosEntrega: number;
  calificacion: { id: string } | null;
}) {
  return {
    estado: fila.estado,
    awaitingConfirmation: fila.awaitingConfirmation,
    duenoId: fila.duenoId,
    cuidadorId: fila.cuidadorId,
    intentosEntrega: fila.intentosEntrega,
    calificada: fila.calificacion !== null,
  };
}

/**
 * Quién está mirando, deducido del papel.
 *
 * El serializador recibe el **papel** y no el id —es lo que ya se le pasaba—,
 * así que para preguntarle a la regla "¿puede este usuario calificar?" hay que
 * volver del papel al id. No es una vuelta ociosa: la regla pide un id porque
 * la usa también la ruta, donde el id es lo único que hay, y duplicarla en una
 * versión por papel sería dos sitios donde escribir la misma condición.
 *
 * Sin papel devuelve una cadena que no es de nadie, y entonces ningún permiso
 * sale cierto. Es el valor por defecto correcto: el que se olvide de pasar el
 * papel se queda sin botones, no con los del otro.
 */
function quienMira(fila: { duenoId: string; cuidadorId: string | null }, papel?: Rol | null) {
  if (papel === Rol.dueno) return fila.duenoId;
  if (papel === Rol.cuidador) return fila.cuidadorId ?? '';
  return '';
}

// ── Timeline ────────────────────────────────────────────────────────────────

/**
 * Los cinco pasos del seguimiento, con el icono que usa la app.
 *
 * **El primero depende de por qué puerta entró el servicio.** Son dos: el
 * dueño publica y los cuidadores se ofrecen, o el dueño le pide el paseo a uno
 * concreto y éste responde. Los cuatro pasos siguientes son los mismos, porque
 * las dos puertas desembocan en `aceptada` y de ahí el flujo es uno solo.
 *
 * Un timeline que empezara siempre en "Solicitud publicada" mentiría en la
 * mitad dirigida: esa solicitud no se publicó nunca, no la vio ningún otro
 * cuidador, y el dueño que la pidió sabe perfectamente que no hizo eso.
 */
const PASOS_SIGUIENTES = [
  { clave: EstadoServicio.aceptada, etiqueta: 'Solicitud aceptada', icono: 'how_to_reg' },
  { clave: EstadoServicio.enCamino, etiqueta: 'Cuidador en camino', icono: 'near_me' },
  { clave: EstadoServicio.proceso, etiqueta: 'Servicio en proceso', icono: 'directions_walk' },
  { clave: EstadoServicio.finalizada, etiqueta: 'Servicio finalizado', icono: 'flag' },
] as const;

const PRIMER_PASO = {
  mercado: {
    clave: EstadoServicio.publicada,
    etiqueta: 'Solicitud publicada',
    icono: 'campaign',
  },
  dirigida: {
    clave: EstadoServicio.propuesta,
    etiqueta: 'Paseo pedido al cuidador',
    icono: 'send',
  },
} as const;

function pasosDe(dirigida: boolean) {
  return [
    dirigida ? PRIMER_PASO.dirigida : PRIMER_PASO.mercado,
    ...PASOS_SIGUIENTES,
  ] as const;
}

export type Hito = {
  clave: string;
  etiqueta: string;
  icono: string;
  fase: 'completado' | 'actual' | 'pendiente';
  detalle: string;
};

type EventoFila = { estado: EstadoServicio; creadoEn: Date };

function construirHitos(
  estado: EstadoServicio,
  awaitingConfirmation: boolean,
  faltaEntregar: boolean,
  eventos: readonly EventoFila[],
  ahora: Date,
): Hito[] {
  // El primer registro de cada estado: si alguien reabriera un paso, la hora que
  // interesa mostrar sigue siendo la de la primera vez.
  const horas = new Map<EstadoServicio, Date>();
  for (const evento of eventos) {
    if (!horas.has(evento.estado)) horas.set(evento.estado, evento.creadoEn);
  }

  // Por qué puerta entró, deducido del historial y no de una columna nueva: el
  // evento `propuesta` sigue ahí después de aceptarse, así que el timeline de
  // un servicio dirigido se sigue leyendo como dirigido hasta el final. El
  // estado actual no serviría — a los cinco minutos ya es `aceptada`, igual
  // que uno del mercado abierto.
  const dirigida = eventos.some((e) => e.estado === EstadoServicio.propuesta);
  const pasos = pasosDe(dirigida);
  const orden = pasos.map((p) => p.clave) as readonly EstadoServicio[];

  const cancelada = estado === EstadoServicio.cancelada;
  const indiceActual = cancelada ? -1 : orden.indexOf(estado);

  return pasos.map((paso, i) => {
    const cuando = horas.get(paso.clave);

    let fase: Hito['fase'];
    if (cancelada) {
      // En un servicio cancelado no hay paso "actual": lo alcanzado quedó
      // alcanzado y lo demás ya no va a pasar.
      fase = cuando ? 'completado' : 'pendiente';
    } else if (i < indiceActual) {
      fase = 'completado';
    } else if (i === indiceActual) {
      fase = 'actual';
    } else {
      fase = 'pendiente';
    }

    // Los dos pasos que dependen del otro dicen a qué esperan, en vez de un
    // "Pendiente" que no distingue "todavía no toca" de "te toca a ti".
    const detalle =
      paso.clave === EstadoServicio.proceso && faltaEntregar
        ? 'Falta el código del dueño'
        : paso.clave === EstadoServicio.finalizada && awaitingConfirmation
          ? 'Esperando confirmación del dueño'
          : cuando
            ? fechaHora(cuando, ahora)
            : 'Pendiente';

    return {
      clave: paso.clave,
      etiqueta: paso.etiqueta,
      icono: paso.icono,
      fase,
      detalle,
    };
  });
}

// ── Mascota ─────────────────────────────────────────────────────────────────

type MascotaFila = {
  id: string;
  duenoId: string;
  nombre: string;
  raza: string;
  edad: string;
  sexo: string;
  tamano: string;
  peso: string;
  notas: string;
  fotoUrl: string | null;
};

export function serializarMascota(m: MascotaFila) {
  return {
    id: m.id,
    duenoId: m.duenoId,
    nombre: m.nombre,
    raza: m.raza,
    edad: m.edad,
    sexo: etiquetaSexo(m.sexo),
    tamano: etiquetaTamano(m.tamano),
    peso: m.peso,
    notas: m.notas,
    fotoUrl: m.fotoUrl,
    resumenEtiqueta: resumenMascota(m.raza, m.edad),
  };
}

// ── Solicitud ───────────────────────────────────────────────────────────────

export type SolicitudFila = {
  id: string;
  codigo: number;
  estado: EstadoServicio;
  awaitingConfirmation: boolean;
  codigoEntrega: string | null;
  intentosEntrega: number;
  duenoId: string;
  cuidadorId: string | null;
  fechaHora: Date;
  duracionMin: number;
  pagoBs: number;
  metodoPago: MetodoPago;
  /**
   * El pago, cuando ya se registró. Nulo mientras no haya ninguno.
   *
   * Es la relación `Pago?`, no una bandera: así "¿está pagado?" tiene una sola
   * respuesta posible, la de si existe la fila.
   */
  pago: { id: string; via: ViaPago; pagadoEn: Date } | null;
  /**
   * La calificación, cuando el dueño ya la dio. Nula mientras no la haya.
   *
   * Igual que `pago`, es la relación y no una bandera: "¿está calificada?"
   * tiene una sola respuesta posible, la de si existe la fila.
   */
  calificacion: {
    id: string;
    estrellas: number;
    comentario: string | null;
    creadoEn: Date;
  } | null;
  autorizadoNombre: string | null;
  autorizadoTelefono: string | null;
  autorizadoRelacion: string | null;
  devolucionFotoUrl: string | null;
  devolucionReceptor: ReceptorDevolucion | null;
  devolucionNombreReceptor: string | null;
  devolucionComentario: string | null;
  devolucionEn: Date | null;
  direccion: string;
  zona: string;
  lat: number;
  lng: number;
  notas: string;
  mascotas: { mascota: MascotaFila }[];
  dueno?: Parameters<typeof serializarUsuario>[0] & {
    autorizadoNombre?: string | null;
    autorizadoTelefono?: string | null;
    autorizadoRelacion?: string | null;
  };
  cuidador?: Parameters<typeof serializarUsuario>[0] | null;
  eventos?: EventoFila[];
  _count?: { intereses: number };
};

export type OpcionesSolicitud = {
  /**
   * Distancia en metros desde el punto del cuidador. Viene de `ST_Distance` en
   * la misma consulta que filtra por radio — nunca se recalcula aquí.
   */
  metros?: number | null;
  ahora?: Date;
  /**
   * Si quien pide ya se ofreció a esta solicitud.
   *
   * Lo decide la consulta, no el serializador: sólo quien construyó la query
   * sabe para qué cuidador se está leyendo. Donde no se sepa va `false`, que
   * es lo correcto para el dueño — él no se ofrece a lo suyo.
   */
  yaMeOfreci?: boolean;
  /** El hilo del que pide, si se ofreció. Es por donde entra a su chat. */
  miInteresId?: string | null;
  /**
   * El hilo con el cuidador asignado, si lo hay.
   *
   * Lo usan las dos partes para entrar al chat del servicio en marcha. Antes
   * ese chat se abría con el id de la solicitud, que era lo mismo mientras el
   * hilo colgaba de ella; ahora cuelga del interés y hay que decir cuál.
   */
  hiloId?: string | null;
  /**
   * El papel de quien está mirando, cuando se sabe.
   *
   * Existe por una sola razón: **el código de entrega sólo puede viajar al
   * dueño.** Un código que el servidor le manda al cuidador no prueba nada —
   * sería como mandarle la respuesta con el examen. Sin este dato el código no
   * sale, que es el valor por defecto correcto: el que se olvide de pasarlo se
   * queda sin código, no con una fuga.
   */
  papel?: Rol | null;
};

/**
 * Quién puede recibir a la mascota: la solicitud primero, el perfil después.
 *
 * Nulo en la solicitud quiere decir "usa el del perfil", no "nadie". Si
 * significara lo segundo, el dueño tendría que repetir el mismo contacto en
 * cada paseo que publica, y el del perfil no serviría para nada.
 *
 * El nombre es lo que decide que haya contacto: sin nombre no se puede buscar a
 * nadie, aunque haya teléfono guardado.
 */
export function resolverAutorizado(fila: SolicitudFila) {
  const propio = fila.autorizadoNombre
    ? {
        nombre: fila.autorizadoNombre,
        telefono: fila.autorizadoTelefono ?? '',
        relacion: fila.autorizadoRelacion ?? '',
      }
    : null;

  if (propio) return propio;

  const delDueno = fila.dueno?.autorizadoNombre;
  return delDueno
    ? {
        nombre: delDueno,
        telefono: fila.dueno?.autorizadoTelefono ?? '',
        relacion: fila.dueno?.autorizadoRelacion ?? '',
      }
    : null;
}

export function serializarSolicitud(fila: SolicitudFila, opciones: OpcionesSolicitud = {}) {
  const ahora = opciones.ahora ?? new Date();
  const mascotas = fila.mascotas.map((puente) => serializarMascota(puente.mascota));
  const interesados = fila._count?.intereses ?? 0;
  const metros = opciones.metros;

  return {
    id: fila.id,
    codigo: codigoSolicitud(fila.codigo),
    estado: fila.estado,
    estadoEtiqueta: ETIQUETA_ESTADO[fila.estado],
    /**
     * Cuánto falta, o `null` si falta más de un día o ya pasó.
     *
     * Se calcula al serializar y no en la app porque es la misma decisión que
     * el resto de etiquetas: el servidor redacta, el cliente pinta.
     */
    urgenciaEtiqueta: faltaPara(fila.fechaHora, ahora),
    yaMeOfreci: opciones.yaMeOfreci ?? false,
    miInteresId: opciones.miInteresId ?? null,
    hiloId: opciones.hiloId ?? null,
    awaitingConfirmation: fila.awaitingConfirmation,

    /**
     * El traspaso del perro, o `null` si no hay ninguno pendiente.
     *
     * Va como bloque y no como cuatro campos sueltos porque los cuatro sólo
     * tienen sentido juntos: que exista el bloque ya dice que hay algo que
     * entregar, y es lo que decide si la app pinta la tarjeta.
     */
    entrega: entregaPendiente(fila)
      ? {
          // Sólo al dueño. Ésta es la mitad del mecanismo: si el cuidador
          // recibiera el código, teclearlo no probaría que estuvo en la puerta.
          codigo: opciones.papel === Rol.dueno ? fila.codigoEntrega : null,
          intentosFallidos: fila.intentosEntrega,
          agotado: codigoAgotado(fila),
          /**
           * El respaldo del dueño, cerrado hasta que el código se agote.
           *
           * Si estuviera abierto desde el principio el código sobraría: a la
           * semana los cuidadores pedirían "dale nomás" por el chat y la
           * prueba de presencia sería un trámite. Abierto sólo tras los
           * fallos, es lo que salva la entrega sin batería o sin señal.
           */
          puedeConfirmarDueno:
            opciones.papel === Rol.dueno && codigoAgotado(fila),
        }
      : null,

    duenoId: fila.duenoId,
    /**
     * Las dos partes, ya serializadas.
     *
     * El cuidador necesita ver quién publica el paseo antes de ofrecerse, y el
     * dueño a quién le asignó el suyo. Van aquí y no se resuelven en la app:
     * sólo el servidor conoce a todos los usuarios.
     */
    dueno: fila.dueno ? serializarUsuario(fila.dueno) : null,
    cuidador: fila.cuidador ? serializarUsuario(fila.cuidador) : null,
    cuidadorId: fila.cuidadorId,

    mascotas,
    mascotasEtiqueta: unirNombres(mascotas.map((m) => m.nombre)),
    mascotasConteoEtiqueta: plural(mascotas.length, 'mascota', 'mascotas'),

    direccion: fila.direccion,
    zona: fila.zona,
    lat: fila.lat,
    lng: fila.lng,

    fechaEtiqueta: fechaHora(fila.fechaHora, ahora),
    fechaCortaEtiqueta: diaRelativo(fila.fechaHora, ahora),
    duracionEtiqueta: duracion(fila.duracionMin),
    duracionMin: fila.duracionMin,
    pagoEtiqueta: bolivianos(fila.pagoBs),
    pagoBs: fila.pagoBs,
    metodoPago: fila.metodoPago,

    /**
     * Quién puede recibir a la mascota si el dueño no está.
     *
     * Lo ven **el dueño y el cuidador asignado**, y nadie más. Es el teléfono de
     * un tercero que no usa la app y que no eligió aparecer en ella, así que un
     * cuidador que sólo está mirando el mapa no tiene nada que hacer con él.
     *
     * El `cuidadorId != null` no sobra: `cercanas` serializa solicitudes
     * **publicadas** pasando `papel: cuidador`, porque quien consulta el mapa es
     * un cuidador. Sin esa condición, el contacto de respaldo de cualquier dueño
     * viajaría a todos los teléfonos que abrieran la pestaña Mapa.
     */
    autorizado: puedeVerAutorizado(opciones.papel, fila.cuidadorId)
      ? resolverAutorizado(fila)
      : null,
    /** "Efectivo" · "QR". */
    metodoPagoEtiqueta: etiquetaMetodoPago(fila.metodoPago),

    /**
     * El cobro del servicio.
     *
     * Va como bloque y no como campos sueltos por lo mismo que `entrega`: sólo
     * tienen sentido juntos, y que exista ya dice que hay algo que cobrar o
     * algo cobrado.
     *
     * **Nada de aquí dice que el cobro sea simulado**, y es deliberado. En este
     * modelo PetGo no mueve dinero ni cuando la integración es real: el dueño
     * paga desde su banco y la app guarda constancia. Así que "Pagado" significa
     * lo mismo aquí que en producción, y el alcance del proyecto se explica en
     * su documento, no en la pantalla de alguien que acaba de pagar un paseo.
     *
     * Los dos booleanos de permiso se deciden aquí y no en la app, igual que
     * todo lo demás: la app pinta el botón que recibe. Así la regla de cuándo
     * se puede cobrar vive en un sitio, y cambiarla no obliga a publicar una
     * versión nueva en la tienda.
     */
    cobro: {
      metodo: fila.metodoPago,
      montoEtiqueta: bolivianos(fila.pagoBs),

      pagado: fila.pago !== null,

      /**
       * Si lo que hay registrado **prueba** el pago o sólo lo declara.
       *
       * Nulo mientras no haya pago. Es la frontera que sostiene todo esto: el
       * escaneo prueba que los dos estaban ahí, el botón es el respaldo de
       * cuando no hay cámara, y el efectivo es palabra del dueño.
       */
      comprobado: fila.pago ? comprobado(fila.pago.via) : null,

      /** "Pagado por QR" · "Pagado con el respaldo" · "Declarado en efectivo". */
      viaEtiqueta: fila.pago ? ETIQUETA_VIA[fila.pago.via] : null,

      pagadoEnEtiqueta: fila.pago ? fechaHora(fila.pago.pagadoEn, ahora) : null,

      /** Al cuidador le toca mostrar su QR. */
      puedeCobrar:
        opciones.papel === Rol.cuidador && cobroAbierto(paraCobro(fila)) &&
        fila.metodoPago === MetodoPago.qr,

      /** Al dueño le toca pagar. */
      puedePagar: opciones.papel === Rol.dueno && cobroAbierto(paraCobro(fila)),

      /** Si el cierre del servicio está esperando este pago. */
      bloqueaCierre: faltaPagarParaCerrar(paraCobro(fila)),
    },

    /**
     * La calificación del cuidador: la nota de este paseo.
     *
     * Va como bloque por lo mismo que `cobro` y `entrega`, y **se queda después
     * de cerrado**: es lo que impide volver a pedírsela al dueño y lo que le
     * deja al cuidador leer lo que opinaron de su trabajo.
     *
     * `puedeCalificar` lo decide el servidor, igual que el resto de permisos:
     * la app pinta la tarjeta que recibe. La regla de cuándo se puede calificar
     * vive en `domain/reputacion.ts` y cambiarla no obliga a publicar una
     * versión nueva en la tienda.
     */
    calificacion: {
      puedeCalificar: puedeCalificar(paraCalificar(fila), quienMira(fila, opciones.papel)),

      dada: fila.calificacion !== null,
      estrellas: fila.calificacion?.estrellas ?? null,
      /** "★★★★☆". Nulo sin calificación. */
      estrellasEtiqueta:
        fila.calificacion ? estrellasDibujadas(fila.calificacion.estrellas) : null,
      comentario: fila.calificacion?.comentario ?? null,
      cuandoEtiqueta:
        fila.calificacion ? fechaHora(fila.calificacion.creadoEn, ahora) : null,
    },

    notas: fila.notas,
    fotoUrl: mascotas[0]?.fotoUrl ?? null,

    // Con varias mascotas el recuento dice más que la raza de una sola de ellas.
    heroeMetaEtiqueta:
      mascotas.length > 1
        ? `${plural(mascotas.length, 'mascota', 'mascotas')} · ${fila.zona}`
        : `${mascotas[0]?.raza ?? 'Mascota'} · ${fila.zona}`,

    ...(metros != null
      ? {
          distanciaEtiqueta: distancia(metros),
          distanciaLargaEtiqueta: distanciaLarga(metros),
        }
      : {}),

    interesadosConteo: interesados,
    interesadosEtiqueta: plural(
      interesados,
      'cuidador interesado',
      'cuidadores interesados',
    ),

    /**
     * La devolución, o `null` si todavía no se registró.
     *
     * La ven **las dos partes**, y se queda después de `finalizada`: es la
     * constancia de que el paseo terminó y de a quién se le entregó el perro.
     * Borrarla al cerrar el servicio sería tirar justo la prueba, y el cuidador
     * la necesita tanto como el dueño — es lo que lo respalda si después
     * alguien dice que el perro no volvió.
     */
    devolucion:
      fila.devolucionReceptor && fila.devolucionEn
        ? {
            fotoUrl: fila.devolucionFotoUrl,
            receptor: fila.devolucionReceptor,
            /** "Te lo entregó a ti" · "Se lo entregó a María". */
            receptorEtiqueta:
              fila.devolucionReceptor === ReceptorDevolucion.dueno
                ? 'Te lo entregó a ti'
                : `Se lo entregó a ${fila.devolucionNombreReceptor ?? 'otra persona'}`,
            nombreReceptor: fila.devolucionNombreReceptor,
            comentario: fila.devolucionComentario,
            /** "Hoy · 18:12". */
            cuandoEtiqueta: fechaHora(fila.devolucionEn, ahora),
          }
        : null,

    hitos: construirHitos(
      fila.estado,
      fila.awaitingConfirmation,
      entregaPendiente(fila),
      fila.eventos ?? [],
      ahora,
    ),
  };
}

export type SolicitudSerializada = ReturnType<typeof serializarSolicitud>;

/** La hora suelta, para los sitios donde la app sólo muestra "17:35". */
export { hora };
