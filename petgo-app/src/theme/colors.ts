/**
 * Paleta de PetGo — menta, lima y gris.
 *
 * Regla: ningún componente escribe un hex suelto. Todo pasa por aquí.
 *
 * **Los tres colores de acento son rellenos claros, y eso decide la tinta.**
 * La menta admite 2,1:1 con texto blanco y 7,5:1 con texto oscuro; la lima,
 * 1,2:1 y 13,5:1. No es una preferencia estética: sobre estos verdes el texto
 * va oscuro o no se lee. De ahí sale `texto.sobreAccion`, que es lo que
 * llevan encima la menta y la lima, mientras `texto.sobrePrimario` (blanco) se
 * reserva para los verdes profundos de los degradados.
 *
 * El gris y el blanco hacen el trabajo estructural — fondo, tarjetas, paneles
 * — y los dos verdes sólo aparecen donde hay una acción. Un color de acento
 * que se usa como superficie deja de señalar nada.
 *
 * Cada par que se toca está verificado en `pruebas/contraste.mjs`.
 */

/** Verdes de marca. `primario` es el color de acción de toda la app. */
export const verde = {
  /** Relleno de acción. Lleva `texto.sobreAccion` encima, nunca blanco. */
  primario: '#4fc6a0',
  /**
   * Degradado del botón de publicar solicitud, y de nada más.
   *
   * Son dos valores literales y no referencias a `primario` a propósito: ese
   * token es el color de acción de toda la app — botones, chips, píldora de la
   * barra, marcador del mapa, burbujas del chat — y encadenar el degradado a él
   * significa que retocar este botón repinta esos seis sitios. Aquí la
   * independencia vale más que evitar la repetición.
   *
   * Los dos llevan `texto.sobreAccion` encima, con 7,8:1 y 6,9:1.
   */
  publicarInicio: '#36A984',
  publicarFin: '#82CCB4',
  /** Lima: la segunda acción — botones sutiles y tarjetas de oportunidad. */
  lima: '#d7f7ad',
  /** Presionado del relleno de acción. */
  hover: '#3cb48d',
  /** Inicio del degradado de héroe. Ya es oscuro: aquí el texto va blanco. */
  heroe: '#286350',
  /** Fin de los degradados de héroe y del CTA de publicación. */
  profundo: '#1b4336',
  /**
   * Verde como texto sobre superficies claras.
   *
   * No sigue a `primario`: la menta sobre blanco da 2,1:1 y es invisible como
   * texto. Estos dos se eligen por contraste, no por familia.
   */
  texto: '#15604b',
  enlace: '#1a6f57',
  splashInicio: '#286350',
  splashFin: '#0f2b23',
} as const;

/** Arena — superficies de reposo: estados vacíos y pantallas de acceso. */
export const arena = {
  fondo: '#f4f1e0',
  superficie: '#e7e4d4',
  borde: '#ded9c4',
  texto: '#63604f',
} as const;

/**
 * Superficies y fondos, de la más clara a la más profunda.
 *
 * **El fondo de la app es un beige cálido y las tarjetas son blancas**, y entre
 * los dos hay poco margen. Eso tiene una consecuencia que manda sobre el resto
 * de la familia: cualquier superficie que deba distinguirse de ambos no puede
 * vivir entre ellos, tiene que ir **por debajo del fondo**. Por eso los tintes
 * de apoyo son más oscuros que el fondo y no más claros, que es lo habitual
 * cuando el fondo es blanco.
 *
 * Y son cálidos, derivados del propio fondo: un gris neutro sobre un beige se
 * lee sucio, no como una superficie distinta.
 */
export const superficie = {
  /** Fondo general de la app. */
  app: '#F4F1E0',
  /** Tarjeta. Sin borde: lo que la dibuja es ser más clara que el fondo. */
  tarjeta: '#ffffff',
  /** Superficie de un elemento ya consumido (notificación leída). */
  apagada: '#e7e4d4',
  /** Gris de apoyo: campos, barra de escritura y burbujas ajenas. */
  hundida: '#e7e4d4',
  burbuja: '#eeead9',
  /** Más profundo que el gris: separadores de bloque. */
  lienzo: '#e0ddce',
  /** Tinte de selección: tarjeta de rol o de mascota elegida. */
  seleccion: '#d7eae1',
  /** Tinte de chips informativos. */
  pildora: '#d1ebe0',
  /** El panel gris que destaca dentro de una tarjeta: resúmenes y fichas. */
  aviso: '#e7e4d4',
  /** Tarjeta de interesados (dueño): la lima, diluida. */
  destacada: '#ddebca',
  /** Recuadro de estadística sobre fondo claro. */
  estadistica: '#e7e4d4',
} as const;

/**
 * Escala de texto, de más a menos contraste.
 *
 * Calibrada contra el gris del fondo, que es la superficie más exigente en la
 * que aparece texto — no contra el blanco de las tarjetas, que es la más fácil.
 */
export const texto = {
  principal: '#15221a',
  tarjeta: '#18231b',
  fuerte: '#17251c',
  medio: '#202a24',
  secundario: '#525e56',
  terciario: '#5c6861',
  suave: '#5f6b64',
  tenue: '#636f68',
  atenuado: '#65706a',
  etiqueta: '#495349',
  inactivo: '#8f9891',
  /** Blanco. Sólo sobre los verdes profundos y los degradados. */
  sobrePrimario: '#ffffff',
  /**
   * Tinta sobre la menta y la lima.
   *
   * Existe porque esos dos verdes no admiten blanco. Es el token que evita
   * que un relleno de acción termine con texto ilegible encima.
   */
  sobreAccion: '#0e2e25',
  /** Texto secundario sobre degradado verde (héroe, CTA, splash). */
  sobreHeroe: '#9fe0cb',
} as const;

/**
 * Bordes y divisores, del más visible al más sutil.
 *
 * Grises neutros. Las tarjetas ya no llevan borde — las dibuja su relleno —,
 * así que esta familia sólo viste campos, divisores de fila y recuadros
 * discontinuos.
 */
export const borde = {
  tarjeta: '#e4e7e4',
  input: '#dce0dc',
  suave: '#e0e4e0',
  sutil: '#eaedea',
  divisor: '#edf0ed',
  divisorTenue: '#f1f3f1',
  aviso: '#e4e7e4',
  destacada: '#cfe6ad',
  discontinuo: '#aeb5ae',
} as const;

/**
 * Acceso — los colores de la pantalla de elección de rol, a sangre.
 *
 * Los dos verdes de acento ocupando media pantalla cada uno. La tinta va
 * oscura en ambos lados, por la misma razón que en los botones.
 */
export const acceso = {
  verde: verde.primario,
  crema: verde.lima,
  /** Texto y bordes sobre la menta. */
  sobreVerde: texto.sobreAccion,
  sobreVerdeSuave: 'rgba(14,46,37,0.66)',
  /** Texto sobre la lima. */
  sobreCrema: texto.sobreAccion,
  sobreCremaSuave: 'rgba(14,46,37,0.62)',
} as const;

/**
 * Las cuatro bandas de la portada, en orden de izquierda a derecha.
 *
 * Existen aquí y no sueltas en la pantalla por la regla del archivo, pero
 * también porque son una composición: lo que importa no es cada color sino que
 * los cuatro se distingan entre sí y del fondo. Dos son de la marca y dos no
 * pertenecen a ninguna otra parte de la app.
 *
 * El cian y la lima separan poco del beige del fondo en claridad — 1,02 y
 * 1,04 — pero se diferencian en tono, que es lo que esa cuenta no mide. Los
 * cuatro llevan un círculo blanco encima y todos lo dejan ver.
 */
export const portada = {
  banda1: '#bbfffd',
  banda2: verde.primario,
  banda3: verde.lima,
  banda4: '#ff9951',
} as const;

/** Colores de intención. */
export const intencion = {
  destructivo: '#a45953',
  destructivoTexto: '#a34945',
  destructivoBorde: '#eecfc9',
  destructivoFondo: '#fbdfd9',
  noLeidas: '#bd4334',
  puntoNoLeida: '#00884b',
} as const;

/**
 * Aviso ámbar: "el cuidador terminó, falta que el dueño confirme".
 *
 * Es el único cálido de una paleta fría, y ése es justamente su trabajo: el
 * aviso que exige una acción no puede parecerse a nada más de la pantalla.
 */
export const ambar = {
  fondo: '#f0d8a4',
  borde: '#e0a63f',
  icono: '#7a4100',
  titulo: '#4e3014',
  cuerpo: '#63482f',
  /** Paso actual del timeline de seguimiento. */
  actualFondo: '#fbd894',
  actualBorde: '#c98b2c',
  actualIcono: '#7d4200',
} as const;

/**
 * La calificación del cuidador: las estrellas y su fondo.
 *
 * **El dorado no es el ámbar de los avisos**, y la diferencia es de contraste,
 * no de gusto. El `ambar.borde` que dibuja el aviso de confirmación da 2,2:1
 * sobre blanco, y una estrella es un **componente de interfaz**: la WCAG 1.4.11
 * le pide 3:1, porque si no se distingue del fondo no comunica nada. Este tono
 * lo cumple sobre las dos superficies donde aparece —tarjeta blanca y fondo
 * beige— y sigue leyéndose como oro.
 *
 * La estrella vacía necesita lo mismo por el mismo motivo: es la que dice
 * cuántas faltan, así que tiene que verse. `texto.inactivo` se queda en 2,6:1
 * sobre el fondo de la app y por eso no se reutiliza aquí.
 */
export const calificacion = {
  /** Estrella llena o media. 3,9:1 sobre blanco y 3,5:1 sobre el fondo. */
  estrella: '#b07400',
  /** Estrella vacía: la que cuenta las que faltan. 3,5:1 y 3,1:1. */
  estrellaVacia: '#8d8975',
} as const;

/*
 * No hay fondo de chip para la nota, y se intentó: un recuadro dorado claro
 * detrás de las estrellas dejaba la estrella vacía en 2,9:1 contra él, que es
 * justo por debajo del mínimo. En vez de buscar un tercer tono que cuadrara con
 * los otros dos, la nota va suelta sobre la tarjeta — como el resto de las
 * líneas de metadatos de la app, que tampoco llevan recuadro.
 */

/** Toast: superficie oscura, el único elemento con inversión de contraste. */
export const toast = {
  fondo: '#17301f',
  texto: '#ffffff',
  icono: '#95d7a2',
} as const;

/** Estados del servicio. Las claves son los valores del enum del backend. */
export type EstadoServicio =
  | 'publicada'
  | 'propuesta'
  | 'aceptada'
  | 'enCamino'
  | 'proceso'
  | 'finalizada'
  | 'cancelada'
  | 'vencida';

export const estado: Record<EstadoServicio, { fondo: string; texto: string }> = {
  publicada: { fondo: '#d6f0ff', texto: '#16558c' },
  // Verde azulado apagado: está esperando una respuesta. No es el azul de
  // `publicada` —que ya está en manos de cualquiera— ni el verde de
  // `aceptada`, que es un sí. Es el color de algo pedido y pendiente.
  propuesta: { fondo: '#d8eff1', texto: '#115c63' },
  aceptada: { fondo: '#d2f6dd', texto: '#00572e' },
  enCamino: { fondo: '#eae7ff', texto: '#554589' },
  proceso: { fondo: '#ffeac2', texto: '#8c4a00' },
  finalizada: { fondo: '#eaeeeb', texto: '#535a55' },
  cancelada: { fondo: '#ffe2de', texto: '#a03f3c' },
  // Arena y tinta parda: terminó sin ocurrir. No es el rojo de cancelada —que
  // es una decisión— ni el gris de finalizada —que salió bien—; es el estado
  // de algo que se quedó esperando.
  vencida: { fondo: '#f0e9dc', texto: '#5f4d2c' },
};

/** Tipos de notificación: cuadro de icono de 38×38 en la bandeja. */
export type TipoNotificacion =
  | 'interes'
  | 'confirmar'
  | 'iniciado'
  | 'aceptado'
  | 'cancelada'
  | 'entrega'
  | 'propuesta'
  | 'rechazada'
  | 'pago'
  | 'calificacion';

export const notificacion: Record<
  TipoNotificacion,
  { fondo: string; icono: string }
> = {
  interes: { fondo: '#d6f0ff', icono: '#16558c' },
  confirmar: { fondo: '#ffeac2', icono: '#8c4a00' },
  iniciado: { fondo: '#d2f6dd', icono: '#005129' },
  aceptado: { fondo: '#d2f6dd', icono: '#005129' },
  cancelada: { fondo: '#ffe7e4', icono: '#a03f3c' },
  // Lila, el mismo de `enCamino`: las dos notificaciones de este tipo —el
  // código y el aviso de que se bloqueó— pasan mientras el cuidador va para
  // allá, y conviene que se reconozcan como la misma cosa.
  entrega: { fondo: '#eae7ff', icono: '#4a3b7d' },
  // El mismo verde azulado del estado `propuesta`, para que el aviso y la
  // etiqueta de la solicitud se reconozcan como la misma cosa.
  propuesta: { fondo: '#d8eff1', icono: '#0f5057' },
  // Y el rojo de `cancelada`, sin inventar un tono propio: para el dueño el
  // resultado es exactamente ése —este paseo no va a ocurrir—, y darle un color
  // distinto sugeriría un estado distinto que no existe.
  rechazada: { fondo: '#ffe7e4', icono: '#a03f3c' },
  // El pago cobrado: verde, como todo lo que salió bien. Es el mismo par que
  // `aceptado` e `iniciado` a propósito — son los tres avisos de que algo del
  // servicio avanzó como tenía que avanzar.
  pago: { fondo: '#d2f6dd', icono: '#005129' },
  // La calificación recibida: ámbar, el cálido de la paleta, que es el color
  // con el que ya se dibuja una estrella en toda la app. No va en verde con
  // los otros tres avisos de "algo avanzó" porque esto no es un paso del
  // servicio: el paseo ya terminó, y lo que llega es una opinión.
  calificacion: { fondo: '#f7e7c0', icono: '#7a4100' },
};

/**
 * Barra de tabs: oscura y flotante sobre el contenido.
 *
 * Es la única superficie oscura permanente de la app. Sobre un fondo blanco,
 * una barra clara pegada al borde inferior desaparece.
 *
 * El tab activo se expande en una píldora de menta con icono y etiqueta; los
 * inactivos quedan en círculos blancos con sólo el icono. Los círculos son de
 * ancho fijo y la píldora se queda con lo que sobra, así que el reparto del
 * ancho es determinista: no hay dos estados en los que la barra mida distinto.
 */
export const tabs = {
  fondo: '#16261c',
  /**
   * Tinta sobre la píldora de menta.
   *
   * **Blanco es una excepción consciente al mínimo de contraste** (2,1:1 sobre
   * `#4fc6a0`, frente al 4,5:1 exigido). Es una decisión de diseño tomada a
   * sabiendas y queda anotada como excepción en `pruebas/contraste.mjs`, no
   * escondida. `texto.sobreAccion` daría 6,9:1 si algún día se revierte.
   */
  activo: '#ffffff',
  /** Icono del tab inactivo: va sobre el círculo blanco, así que es oscuro. */
  inactivo: '#16261c',
  /** Círculo de los tabs inactivos. */
  inactivoFondo: '#ffffff',
  pildora: verde.primario,
  borde: 'transparent',
} as const;

/** Elementos que flotan sobre el mapa o dentro de sheets. */
export const chrome = {
  sobreMapa: 'rgba(255,255,255,0.96)',
  backdrop: 'rgba(24,26,18,0.44)',
  asa: borde.input,
  cerrar: '#f2eee6',
  /** Superficies translúcidas dentro del héroe verde. */
  sobreHeroe: 'rgba(255,255,255,0.14)',
  sobreHeroeFuerte: 'rgba(255,255,255,0.20)',
} as const;

/** Estados vacíos y placeholders de foto. */
export const vacio = {
  fondo: '#e7e4d4',
  borde: '#e6e9e6',
  icono: '#8a938c',
  titulo: '#232b26',
  /** Fondo de un hueco de foto sin imagen todavía. */
  fotoFondo: '#e6f4ec',
  fotoBorde: '#dde3de',
  fotoTexto: '#55605a',
} as const;

export const colores = {
  verde,
  portada,
  acceso,
  arena,
  superficie,
  texto,
  borde,
  intencion,
  ambar,
  calificacion,
  toast,
  estado,
  notificacion,
  tabs,
  chrome,
  vacio,
} as const;

export default colores;
