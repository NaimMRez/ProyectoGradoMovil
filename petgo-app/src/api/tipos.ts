import type { EstadoServicio, TipoNotificacion } from '../theme/colors';
import type { NombreIcono } from '../components/Icono';
import type { Punto } from '../utiles/geo';

export type { EstadoServicio, TipoNotificacion };

/**
 * Contrato con el backend.
 *
 * La regla que gobierna estos tipos: **el backend devuelve las etiquetas ya
 * formateadas**. `"Bs 45"`, `"Hoy · 17:30"`, `"Rocco y Luna"`, `"a 600 m del
 * punto de recogida"`. La app pinta, no formatea.
 *
 * No es purismo. Las fechas se calculan en zona horaria de Bolivia
 * (`America/La_Paz`, UTC-4 fijo), no en la del teléfono: si el cliente
 * construyera `"Hoy · 17:30"` a partir de un ISO, un usuario con el reloj mal
 * puesto o de viaje vería un día distinto al que el dueño escribió. Y la
 * pluralización en español ("1 mascota" / "2 mascotas", "1 solicitud" /
 * "3 solicitudes") acabaría duplicada en cada pantalla.
 *
 * Si hace falta una etiqueta nueva, se añade al serializador del backend, no
 * se construye aquí.
 */

export type Rol = 'dueno' | 'cuidador';

export type Usuario = {
  id: string;
  nombre: string;
  /** Primer nombre, para los toasts: "Aceptaste a Diego". */
  primerNombre: string;
  correo: string;
  telefono: string;
  rol: Rol;
  zona: string;
  fotoUrl: string | null;
  /** Sólo cuidadores: cuántos paseos cerró. Dice experiencia, no calidad. */
  paseosCompletados: number | null;
  /** "Cuidador · 34 paseos" · "Dueña de mascota". */
  metaEtiqueta: string;
  /** La nota del cuidador. Nula en los dueños, que no se califican. */
  calificacion: Reputacion | null;
  /** "Dueño de mascota" / "Cuidador / paseador", para el chip del perfil. */
  rolEtiqueta: string;
  /** Sólo viene en el propio usuario de la sesión. `null` si se saltó el paso. */
  ubicacion?: UbicacionGuardada | null;
  /** Sólo en el propio usuario. Quién puede recibir su mascota si él no está. */
  autorizado?: Autorizado | null;
};

/**
 * El mensaje con el que un cuidador se ofrece, ya escrito.
 *
 * Sale en una caja editable antes de enviarlo, al estilo de Marketplace: la
 * mayoría lo manda tal cual y quien quiera decir algo propio no tiene que
 * empezar de cero. El servidor tiene el mismo respaldo, porque un hilo que
 * nace vacío no le da al dueño nada que leer.
 */
export const MENSAJE_INTERES = 'Hola, me interesa este paseo. ¿Sigue disponible?';

/** Lo que viaja al editar el perfil. Sin rol ni contraseña: ver `auth.routes.ts`. */
export type DatosPerfil = {
  nombre: string;
  correo: string;
  telefono: string;
  zona: string;
  fotoUrl?: string | null;
  /** Omitirla deja la guardada como está; `null` la borra. */
  ubicacion?: UbicacionGuardada | null;
  /** Lo mismo: omitirlo deja el guardado como está; `null` lo borra. */
  autorizado?: Autorizado | null;
};

/** Lo que viaja al crear o editar una mascota. Sin `id` ni etiquetas. */
export type DatosMascota = {
  nombre: string;
  raza: string;
  edad: string;
  sexo: Sexo;
  tamano: Tamano;
  peso: string;
  notas: string;
  fotoUrl?: string | null;
};

/**
 * La ubicación guardada de uno mismo. **Nunca llega de otro usuario**: el
 * serializador público del backend no la incluye, para que un cuidador no
 * reciba el domicilio del dueño con sólo abrir una solicitud.
 */
export type UbicacionGuardada = { lat: number; lng: number; direccion: string };

/**
 * Quién puede recibir a la mascota si el dueño no está.
 *
 * **Nunca llega de un usuario cualquiera**: sólo lo ven el dueño y el cuidador
 * asignado. Es el teléfono de un tercero que no usa la app y que no eligió
 * aparecer en ella, así que un cuidador que mira el mapa recibe `null`.
 */
export type Autorizado = {
  nombre: string;
  /** "Mi mamá", "El portero del edificio". Puede venir vacía. */
  relacion: string;
  telefono: string;
};

/**
 * Cómo se paga el paseo. Sólo los dos medios que se usan en Bolivia.
 *
 * Sin tarjeta: para un paseo de Bs 40 entre dos vecinos, una pasarela con su
 * comisión por operación no tiene sentido. Y **el QR no se guarda en la app**:
 * al pagar están cara a cara, así que el cuidador muestra el de su banco.
 */
export type MetodoPago = 'efectivo' | 'qr';

/** Lo que se le ofrece al dueño al publicar, en el orden en que se le ofrece. */
export const OPCIONES_METODO_PAGO: { valor: MetodoPago; etiqueta: string }[] = [
  { valor: 'efectivo', etiqueta: 'Efectivo' },
  { valor: 'qr', etiqueta: 'QR' },
];

export type Sexo = 'Macho' | 'Hembra';
export type Tamano = 'Pequeño' | 'Mediano' | 'Grande';

export type Mascota = {
  id: string;
  duenoId: string;
  nombre: string;
  raza: string;
  edad: string;
  sexo: Sexo;
  tamano: Tamano;
  peso: string;
  notas: string;
  fotoUrl: string | null;
  /** "Border collie · 3 años". */
  resumenEtiqueta: string;
};

/**
 * El traspaso del perro, cuando hay uno pendiente.
 *
 * Nulo cuando no hay nada que entregar: antes de que el dueño elija cuidador, y
 * una vez que el paseo arrancó. Que el bloque exista **es** la señal de que la
 * app tiene que pintar la tarjeta del código; no hace falta deducirlo del
 * estado.
 */
export type Entrega = {
  /**
   * Los cuatro dígitos, **sólo si quien pregunta es el dueño**.
   *
   * Al cuidador le llega `null` y eso no es una omisión: es la mitad del
   * mecanismo. Un código que viajara a su teléfono no probaría que estuvo en
   * la puerta, y teclearlo no demostraría nada.
   */
  codigo: string | null;
  /** Cuántas veces se falló. Lo que sostiene el tope. */
  intentosFallidos: number;
  /** Se gastaron los intentos: el código ya no sirve. */
  agotado: boolean;
  /** El respaldo del dueño, que sólo se abre cuando el código muere. */
  puedeConfirmarDueno: boolean;
};

/**
 * El recorrido del paseo: por dónde fue el cuidador.
 *
 * Se graba sólo mientras el paseo está en curso y **se queda al terminar**,
 * como constancia de que el paseo se hizo. Un servicio que nunca llegó a
 * empezar tiene `puntos` vacío, que no es lo mismo que no tener recorrido: es
 * un recorrido de cero pasos.
 */
export type Recorrido = {
  /** En orden de lectura. Es lo que dibuja la línea. */
  puntos: Punto[];
  /** Dónde está ahora, o dónde acabó. `null` si nunca hubo lectura. */
  ultimo: Punto | null;
  metros: number;
  /** "1,2 km". */
  metrosEtiqueta: string;
  /** "Hace 2 min" · "Ahora". `null` si nunca hubo lectura. */
  ultimaSenalEtiqueta: string | null;
  /**
   * Si el cuidador *debería* estar emitiendo ahora mismo.
   *
   * Lo decide el servidor, no la app: es la misma regla que autoriza la
   * escritura. El cuidador la usa para saber si encender el GPS, y el dueño
   * para saber si un hueco en la línea es falta de señal o que el paseo acabó.
   */
  compartiendo: boolean;
};

/** Una lectura suelta del GPS, de camino al servidor. */
export type LecturaGps = {
  lat: number;
  lng: number;
  /** Radio de error en metros, si el teléfono lo dio. */
  precision?: number;
  /** Cuándo la leyó el teléfono. El servidor ordena el recorrido por esto. */
  medidoEn: Date;
};

/** Quién recibió al perro al devolverlo. */
export type ReceptorDevolucion = 'dueno' | 'autorizado' | 'otro';

/**
 * La devolución del perro: la prueba del final del servicio.
 *
 * Nula hasta que el cuidador la registra, y **se queda después de
 * `finalizada`**: es la constancia de que el paseo terminó y de a quién se le
 * entregó el perro. La ven las dos partes — el cuidador la necesita tanto como
 * el dueño, porque es lo que lo respalda si después alguien dice que el perro
 * no volvió.
 */
export type Devolucion = {
  /** Ruta en el servidor. Se resuelve con `urlDeArchivo` antes de pintarla. */
  fotoUrl: string | null;
  receptor: ReceptorDevolucion;
  /** "Te lo entregó a ti" · "Se lo entregó a Rosa, la vecina". */
  receptorEtiqueta: string;
  nombreReceptor: string | null;
  comentario: string | null;
  /** "Hoy · 18:12". */
  cuandoEtiqueta: string;
};

/** Lo que el cuidador manda al devolver al perro. */
export type DatosDevolucion = {
  fotoRuta: string;
  receptor: ReceptorDevolucion;
  nombreReceptor?: string;
  comentario?: string;
};

/** Una entrada del timeline de seguimiento. */
export type Hito = {
  clave: string;
  etiqueta: string;
  icono: NombreIcono;
  fase: 'completado' | 'actual' | 'pendiente';
  /** "17:32" · "Pendiente" · "Esperando confirmación del dueño". */
  detalle: string;
};

export type Solicitud = {
  id: string;
  /** "#1042". */
  codigo: string;
  estado: EstadoServicio;
  /** "En proceso". */
  estadoEtiqueta: string;
  /** Si quien pide ya se ofreció. Siempre `false` para el dueño. */
  yaMeOfreci: boolean;
  /** El hilo del que pide, si se ofreció. Es por donde entra a su chat. */
  miInteresId: string | null;
  /** El hilo con el cuidador asignado. Por donde entran los dos al chat. */
  hiloId: string | null;
  /** Quién publica el paseo. Lo resuelve el servidor, no la app. */
  dueno: Usuario | null;
  /** Quién lo hará, si ya está asignado. */
  cuidador: Usuario | null;
  /**
   * El cuidador marcó el fin del paseo y falta que el dueño cierre el
   * servicio. Mientras esté activa, el cuidador no puede avanzar más.
   */
  awaitingConfirmation: boolean;
  /** El primer traspaso del perro, o `null` si no hay ninguno pendiente. */
  entrega: Entrega | null;
  /** El segundo: la devolución, o `null` si todavía no se registró. */
  devolucion: Devolucion | null;
  /** El cobro del servicio: qué se debe, si se pagó y a quién le toca. */
  cobro: Cobro;
  /** La calificación de este paseo: si toca darla, y la que ya se dio. */
  calificacion: CalificacionServicio;
  /**
   * Quién puede recibir a la mascota en este paseo. Resuelto por el servidor:
   * el de la solicitud si lleva uno, el del perfil del dueño si no.
   *
   * `null` también cuando quien mira no tiene derecho a verlo.
   */
  autorizado: Autorizado | null;

  duenoId: string;
  cuidadorId: string | null;

  /** Una solicitud lleva varias mascotas: tabla puente `request_pets`. */
  mascotas: Mascota[];
  /** "Rocco y Luna" — unidos por " y ". */
  mascotasEtiqueta: string;
  /** "2 mascotas" / "1 mascota". */
  mascotasConteoEtiqueta: string;

  direccion: string;
  zona: string;
  lat: number;
  lng: number;

  /** "Hoy · 17:30". */
  fechaEtiqueta: string;
  /** "Empieza en 40 min". Nulo a más de un día vista, o si ya pasó. */
  urgenciaEtiqueta: string | null;
  /** "Hoy" — versión corta para tarjetas densas. */
  fechaCortaEtiqueta: string;
  /** "45 min" · "1 h" · "1 h 30 min" · "3 h". */
  duracionEtiqueta: string;
  duracionMin: number;
  /** "Bs 45". `pagoBs` sólo se usa para filtrar; no se pinta nunca. */
  pagoEtiqueta: string;
  pagoBs: number;
  metodoPago: MetodoPago;
  /** "Efectivo" · "QR". La redacta el servidor, como todas. */
  metodoPagoEtiqueta: string;

  notas: string;
  fotoUrl: string | null;

  /** "2 mascotas · Sarco" con varias, "Border collie · Sarco" con una. */
  heroeMetaEtiqueta: string;

  /** Sólo presentes en el feed del cuidador (consulta geoespacial). */
  distanciaEtiqueta?: string;
  /** "a 600 m del punto de recogida". */
  distanciaLargaEtiqueta?: string;

  interesadosConteo: number;
  /** "3 cuidadores interesados" / "1 cuidador interesado". */
  interesadosEtiqueta: string;

  hitos: Hito[];
};

export type Interesado = {
  id: string;
  cuidador: Usuario;
  mensaje: string;
  /** "a 600 m del punto de recogida". */
  distanciaEtiqueta: string;
};

export type Notificacion = {
  id: string;
  tipo: TipoNotificacion;
  titulo: string;
  cuerpo: string;
  /** "Hace 5 min" · "Ayer · 19:04" · "Dom · 08:12". */
  horaEtiqueta: string;
  leida: boolean;
  solicitudId: string | null;
  /** De qué interesado habla, cuando habla de uno. Da los botones del bloque. */
  interesId?: string | null;
  /** "Ver interesados" · "Confirmar". Ausente si el tipo no lleva acción. */
  accionEtiqueta?: string;
};

export type Mensaje = {
  id: string;
  /** El hilo al que pertenece, que es el interés. */
  interesId: string;
  autorId: string;
  texto: string;
  /** "17:35" · "Ahora". */
  horaEtiqueta: string;
};

/**
 * Una conversación **es una solicitud con cuidador asignado más sus mensajes**.
 * No hay tabla `conversations`: el hilo se ancla a la solicitud, no a un par de
 * usuarios. Dos personas que coinciden en dos paseos tienen dos hilos, y la
 * cabecera del chat siempre muestra de qué solicitud se está hablando.
 */
export type Conversacion = {
  /**
   * El id del **interés**, no el de la solicitud.
   *
   * Un hilo es un cuidador interesado en un paseo. Si tres se ofrecen a la
   * misma solicitud hay tres conversaciones, cada una con su id.
   */
  id: string;
  contraparte: Usuario;
  solicitud: Pick<
    Solicitud,
    | 'id'
    | 'codigo'
    | 'estado'
    | 'estadoEtiqueta'
    | 'mascotasEtiqueta'
    | 'fechaEtiqueta'
    | 'duracionEtiqueta'
    | 'pagoEtiqueta'
    | 'fotoUrl'
  >;
  /** Último mensaje, truncado por la app con elipsis. */
  ultimoMensaje: string;
  /** "17:35" · "Ayer". */
  horaEtiqueta: string;
  noLeidos: number;
  /** "Solicitud #1042 · Rocco y Luna". */
  vinculoEtiqueta: string;
  /** Si el hilo admite mensajes nuevos. Lo decide el servidor. */
  puedeEscribir: boolean;
  /** Por qué no, cuando no. Nulo si se puede escribir. */
  motivoCerrado: string | null;
  /** Si quien mira puede cerrar el trato desde aquí. Sólo el dueño, y sólo
   *  mientras la solicitud siga publicada y libre. */
  puedeAceptar: boolean;
  /**
   * El traspaso, para la tarjeta fija del chat.
   *
   * Sólo viene en **el hilo del cuidador elegido**. Si tres se ofrecieron hay
   * tres hilos, y los dos descartados no tienen ningún perro que recibir.
   */
  entrega: Entrega | null;
};

/** Filtros del cuidador. Viajan al backend; no se aplican en el cliente. */
export type Filtros = {
  /** "1 km" | "3 km" | "5 km" | "10 km" → metros en el backend. */
  distancia: string;
  /** "Cualquiera" | "Bs 30+" | "Bs 40+" | "Bs 60+". */
  pago: string;
  /** "Todas" | "Hasta 1 h" | "1 a 2 h" | "Más de 2 h". */
  duracion: string;
  /** "Cualquiera" | "Hoy" | "Esta semana". */
  fecha: string;
  /** "Cualquiera" | "1" | "2 o más". */
  mascotas: string;
};

export const FILTROS_POR_DEFECTO: Filtros = {
  distancia: '5 km',
  pago: 'Cualquiera',
  duracion: 'Todas',
  fecha: 'Cualquiera',
  mascotas: 'Cualquiera',
};

export const OPCIONES_FILTRO = {
  distancia: ['1 km', '3 km', '5 km', '10 km'],
  pago: ['Cualquiera', 'Bs 30+', 'Bs 40+', 'Bs 60+'],
  duracion: ['Todas', 'Hasta 1 h', '1 a 2 h', 'Más de 2 h'],
  fecha: ['Cualquiera', 'Hoy', 'Esta semana'],
  mascotas: ['Cualquiera', '1', '2 o más'],
} as const;

/** Chips de la lista de solicitudes. "Todas" no filtra. */
export const FILTROS_ESTADO = [
  'Todas',
  'Publicada',
  'Aceptada',
  'En proceso',
  'Finalizada',
  'Vencida',
] as const;

// ── El cobro del servicio ───────────────────────────────────────────────────

/** Cómo se registró un pago. */
export const VIAS_PAGO = ['escaneo', 'boton', 'efectivo'] as const;
export type ViaPago = (typeof VIAS_PAGO)[number];

/**
 * El cobro de un servicio, tal como lo manda el servidor.
 *
 * Los dos permisos vienen decididos: la app pinta el botón que recibe, igual
 * que con el resto. La regla de cuándo se puede cobrar vive en el servidor, así
 * que cambiarla no obliga a publicar una versión nueva en la tienda.
 */
export type Cobro = {
  metodo: MetodoPago;
  /** "Bs 50". */
  montoEtiqueta: string;
  pagado: boolean;
  /**
   * Si lo registrado **prueba** el pago o sólo lo declara. Nulo sin pago.
   *
   * El escaneo prueba que los dos estaban ahí. El respaldo sin cámara y el
   * efectivo no, y por eso se guardan distinto aunque al usuario se le muestre
   * lo mismo: la diferencia es del registro.
   */
  comprobado: boolean | null;
  /** "Pagado por QR" · "Pagado en efectivo". Nulo sin pago. */
  viaEtiqueta: string | null;
  /** "Hoy · 18:42". Nulo sin pago. */
  pagadoEnEtiqueta: string | null;
  /** Al cuidador le toca mostrar su QR. */
  puedeCobrar: boolean;
  /** Al dueño le toca pagar. */
  puedePagar: boolean;
  /** Si el cierre del servicio está esperando este pago. */
  bloqueaCierre: boolean;
};

/** Lo que devuelve abrir el cobro: el contenido del QR y el monto. */
export type CargaCobro = {
  /** Lo que se dibuja como QR. */
  carga: string;
  monto: number;
  montoEtiqueta: string;
};

// ── La calificación del cuidador ────────────────────────────────────────────

/** La escala, para el componente de estrellas. Espejo de `domain/reputacion.ts`. */
export const ESTRELLAS_MAX = 5;

/**
 * La reputación de un cuidador, ya redactada por el servidor.
 *
 * **`promedio` viene nulo por debajo del umbral**, y la app no sabe cuál es ni
 * tiene que saberlo: con pocos usuarios, un promedio sobre dos opiniones no
 * significa nada pero se lee como si significara, así que el servidor decide
 * cuándo publicarlo. Lo que la app hace es pintar lo que reciba.
 */
export type Reputacion = {
  /** Nulo mientras no haya bastantes calificaciones para que signifique algo. */
  promedio: number | null;
  /** "4,8", o nulo. */
  promedioEtiqueta: string | null;
  conteo: number;
  /** "12 calificaciones". */
  conteoEtiqueta: string;
  /** "4,8" · "Nuevo". Lo que cabe en una tarjeta de lista. */
  cortoEtiqueta: string;
  /** "4,8 · 12 calificaciones" · "3 calificaciones · todavía pocas para una nota". */
  resumenEtiqueta: string;
};

/** La calificación de un servicio, tal como la manda el servidor. */
export type CalificacionServicio = {
  /** Si al que mira le toca calificar. Lo decide el servidor. */
  puedeCalificar: boolean;
  dada: boolean;
  estrellas: number | null;
  /** "★★★★☆". Nulo sin calificación. */
  estrellasEtiqueta: string | null;
  comentario: string | null;
  /** "Hoy · 18:42". Nulo sin calificación. */
  cuandoEtiqueta: string | null;
};

/** Un comentario del perfil del cuidador, firmado por quien lo escribió. */
export type ComentarioCalificacion = {
  id: string;
  estrellas: number;
  estrellasEtiqueta: string;
  comentario: string | null;
  /** "Camila". Las calificaciones van firmadas. */
  autorEtiqueta: string;
  /** "Mar 14 · 11:20". */
  cuandoEtiqueta: string;
};

// ── El horario del cuidador y la reserva dirigida ───────────────────────────

/** Un tramo del horario, con sus horas ya redactadas por el servidor. */
export type TramoHorario = {
  desdeMin: number;
  hastaMin: number;
  /** "08:00". */
  desdeEtiqueta: string;
  /** "12:00". */
  hastaEtiqueta: string;
  /** "08:00 a 12:00". */
  rangoEtiqueta: string;
};

/** Un día de la semana declarada. Los siete vienen siempre, vacíos o no. */
export type DiaHorario = {
  /** 0 = domingo … 6 = sábado. */
  diaSemana: number;
  /** "Martes". */
  etiqueta: string;
  tramos: TramoHorario[];
  /** "Sin horario" · "4 h disponibles". */
  resumenEtiqueta: string;
};

/** La semana entera del cuidador. */
export type SemanaHorario = {
  dias: DiaHorario[];
  /** Si declaró algo. En falso, no aparece en el buscador. */
  configurado: boolean;
  /** "28 h a la semana" · "Todavía no configuraste tu horario". */
  totalEtiqueta: string;
};

/**
 * Un bloque libre de verdad: lo que declaró menos lo que ya tiene comprometido.
 *
 * Se ofrece **entero**, no partido en porciones de la duración pedida: el dueño
 * ve "09:00 a 12:00, 3 h libres" y elige a qué hora empieza dentro de él.
 */
export type Hueco = {
  desdeMin: number;
  hastaMin: number;
  /** El instante real en que empieza, en ISO. Es lo que se manda al pedir. */
  desde: string;
  /** "Desde las 10:00" en el buscador; "09:00 a 12:00" en el perfil. */
  rangoEtiqueta: string;
  /** "2 h libres". */
  largoEtiqueta: string;
};

/** Un día del horizonte con lo que le queda libre. */
export type DiaConHuecos = {
  diaSemana: number;
  /** "Hoy" · "Mañana" · "Mar 21". */
  fechaEtiqueta: string;
  huecos: Hueco[];
};

/**
 * Un cuidador del directorio.
 *
 * **Sin correo ni teléfono**, y no por olvido: el contacto aparece cuando hay
 * un servicio acordado, no cuando el dueño está mirando candidatos.
 */
export type CuidadorPublico = {
  id: string;
  nombre: string;
  primerNombre: string;
  fotoUrl: string | null;
  zona: string;
  paseosCompletados: number | null;
  /** "Cuidador · 34 paseos". */
  metaEtiqueta: string;
  /**
   * Su nota. Aquí es donde más pesa: el dueño está comparando desconocidos, y
   * los paseos completados no distinguen al que hace treinta bien del que hace
   * treinta mal.
   */
  calificacion: Reputacion | null;
  /** "500 m". Nula si el dueño no guardó su ubicación. */
  distanciaEtiqueta: string | null;
};

/** Un resultado del buscador: el cuidador y sus huecos de ese día. */
export type CuidadorConHuecos = CuidadorPublico & { huecos: Hueco[] };

/** La respuesta del buscador. */
export type Busqueda = {
  cuidadores: CuidadorConHuecos[];
  /** "Martes a las 10:00". */
  busquedaEtiqueta: string;
  /** Qué decir cuando no hay nadie. */
  vacioEtiqueta: string;
};

/** El perfil de un cuidador con su semana y sus huecos. */
export type PerfilCuidador = {
  cuidador: CuidadorPublico;
  /** Lo que declara trabajar, para saber cuándo volver. */
  semana: { diaSemana: number; etiqueta: string; tramos: TramoHorario[] }[];
  /** Lo que le queda libre de verdad en los próximos siete días. */
  dias: DiaConHuecos[];
  /** Lo que han escrito de él. Sólo las que llevan comentario. */
  calificaciones: ComentarioCalificacion[];
  calificacionesVacioEtiqueta: string;
  configurado: boolean;
  vacioEtiqueta: string;
};

/** Respuesta de cualquier mutación que además deba mostrar un aviso. */
export type Resultado<T> = {
  datos: T;
  /** Texto del toast, ya redactado por el backend. */
  toast?: string;
};

/** Error de la API con la forma que la app sabe pintar. */
export class ErrorApi extends Error {
  constructor(
    message: string,
    readonly clave:
      | 'red'
      | 'ubicacion'
      | 'yaTomada'
      | 'servidor'
      | 'noEncontrada'
      // El hueco se ocupó entre que el dueño lo vio y lo pidió. Lleva a volver
      // a cargar los huecos de ese cuidador, no a reintentar lo mismo.
      | 'huecoOcupado'
      // Ya se calificó ese paseo. Lleva a volver a cargar el detalle, no a
      // reintentar: las calificaciones no se cambian.
      | 'yaCalificada',
    readonly estado?: number,
  ) {
    super(message);
    this.name = 'ErrorApi';
  }
}
