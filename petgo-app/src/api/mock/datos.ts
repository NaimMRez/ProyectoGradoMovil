import type { NombreIcono } from '../../components/Icono';
import type {
  Conversacion,
  EstadoServicio,
  Hito,
  Interesado,
  Mascota,
  Mensaje,
  Autorizado,
  MetodoPago,
  Notificacion,
  ReceptorDevolucion,
  Reputacion,
  Rol,
  Solicitud,
  Usuario,
  ViaPago,
} from '../tipos';
import { estrellasDibujadas, promedio, promedioEtiqueta } from '../../utiles/reputacion';
import {
  bolivianos,
  distancia,
  distanciaLarga,
  duracion as fmtDuracion,
  fechaHora,
  diaRelativo,
  plural,
  unirNombres,
} from './formato';

/**
 * Datos del seed.
 *
 * Son los mismos que sembrará `npm run db:seed` en el backend, con las mismas
 * cuentas y los mismos códigos de solicitud. La contraseña de todas es
 * `petgo1234`.
 *
 * La solicitud **#1042** queda en `proceso` con `awaitingConfirmation` activo:
 * es el caso que demuestra la regla de confirmación del cliente — el cuidador
 * ya marcó el fin del paseo y el servicio sigue abierto hasta que la dueña lo
 * cierre.
 */

// ── Usuarios ────────────────────────────────────────────────────────────────

/**
 * Las calificaciones acumuladas de cada cuidador: la suma y cuántas son.
 *
 * Es el espejo de las dos columnas desnormalizadas de `users`, y guarda lo
 * mismo que ellas —suma y conteo, no promedio— porque el promedio es lo que se
 * **deriva**: guardar el derivado obliga a recalcularlo a mano cada vez que
 * entra una nota.
 *
 * **Nace vacío y se rellena contando las calificaciones sembradas**, más abajo.
 * La primera versión traía los tres pares escritos a mano, con un comentario
 * que avisaba de que había que subirlos al añadir una calificación — y un
 * invariante que depende de que alguien se acuerde no es un invariante. Contarlo
 * es además lo que hace el seed del backend, que recuenta con un `groupBy` en
 * vez de escribir los números.
 */
export const REPUTACION: Record<string, { suma: number; conteo: number }> = {};

/**
 * La reputación redactada de un usuario. Espejo de `reputacionDe` del backend.
 *
 * Nula en los dueños: a ellos no se les califica, y un bloque con ceros diría
 * que tienen cero estrellas en vez de que la pregunta no les aplica.
 */
export function reputacion(usuarioId: string, rol: Rol): Reputacion | null {
  if (rol !== 'cuidador') return null;

  const { suma, conteo } = REPUTACION[usuarioId] ?? { suma: 0, conteo: 0 };
  const media = promedio(suma, conteo);
  const cuantas = plural(conteo, 'calificación', 'calificaciones');

  return {
    promedio: media,
    promedioEtiqueta: media === null ? null : promedioEtiqueta(media),
    conteo,
    conteoEtiqueta: cuantas,
    cortoEtiqueta: media === null ? 'Nuevo' : promedioEtiqueta(media),
    resumenEtiqueta:
      media !== null
        ? `${promedioEtiqueta(media)} · ${cuantas}`
        : conteo === 0
          ? 'Todavía sin calificaciones'
          : `${cuantas} · todavía pocas para una nota`,
  };
}

export const CAMILA: Usuario = {
  id: 'u-camila',
  nombre: 'Camila Vargas',
  primerNombre: 'Camila',
  correo: 'camila.v@gmail.com',
  telefono: '+591 712 44 903',
  rol: 'dueno',
  zona: 'Sarco, Cercado',
  fotoUrl: null,
  paseosCompletados: null,
  metaEtiqueta: 'Dueña de mascota',
  calificacion: null,
  rolEtiqueta: 'Dueño de mascota',
  ubicacion: { lat: -17.383, lng: -66.175, direccion: 'Av. América #1204, Sarco' },
};

export const DIEGO: Usuario = {
  id: 'u-diego',
  nombre: 'Diego Rojas',
  primerNombre: 'Diego',
  correo: 'diego.r@gmail.com',
  telefono: '+591 707 21 884',
  rol: 'cuidador',
  zona: 'Sarco, Cercado',
  fotoUrl: null,
  paseosCompletados: 34,
  metaEtiqueta: 'Cuidador · 34 paseos',
  calificacion: null,
  rolEtiqueta: 'Cuidador / paseador',
  ubicacion: { lat: -17.3845, lng: -66.1655, direccion: 'Calle Bolívar #340, Cercado' },
};

export const ANA: Usuario = {
  id: 'u-ana',
  nombre: 'Ana Peredo',
  primerNombre: 'Ana',
  correo: 'ana.p@gmail.com',
  telefono: '+591 764 90 112',
  rol: 'cuidador',
  zona: 'Queru Queru, Cercado',
  fotoUrl: null,
  paseosCompletados: 12,
  metaEtiqueta: 'Cuidadora · 12 paseos',
  calificacion: null,
  rolEtiqueta: 'Cuidador / paseador',
  ubicacion: { lat: -17.376, lng: -66.152, direccion: 'Av. Pando #210, Cala Cala' },
};

export const LUIS: Usuario = {
  id: 'u-luis',
  nombre: 'Luis Ovando',
  primerNombre: 'Luis',
  correo: 'luis.o@gmail.com',
  telefono: '+591 719 33 507',
  rol: 'cuidador',
  zona: 'Cala Cala, Cercado',
  fotoUrl: null,
  paseosCompletados: 21,
  metaEtiqueta: 'Cuidador · 21 paseos',
  calificacion: null,
  rolEtiqueta: 'Cuidador / paseador',
};

/** Dueños de las solicitudes que el cuidador ve en el mapa. */
export const MARIANA: Usuario = {
  id: 'u-mariana',
  nombre: 'Mariana Claros',
  primerNombre: 'Mariana',
  correo: 'mariana.c@gmail.com',
  telefono: '+591 700 55 218',
  rol: 'dueno',
  zona: 'Queru Queru, Cercado',
  fotoUrl: null,
  paseosCompletados: null,
  metaEtiqueta: 'Dueña de mascota',
  calificacion: null,
  rolEtiqueta: 'Dueño de mascota',
};

export const JAVIER: Usuario = {
  id: 'u-javier',
  nombre: 'Javier Terceros',
  primerNombre: 'Javier',
  correo: 'javier.t@gmail.com',
  telefono: '+591 776 12 340',
  rol: 'dueno',
  zona: 'Cala Cala, Cercado',
  fotoUrl: null,
  paseosCompletados: null,
  metaEtiqueta: 'Dueño de mascota',
  calificacion: null,
  rolEtiqueta: 'Dueño de mascota',
};

export const USUARIOS: Usuario[] = [CAMILA, DIEGO, ANA, LUIS, MARIANA, JAVIER];

/** Cuentas del seed, para la pantalla de acceso. Todas usan `petgo1234`. */
export const CREDENCIALES: Record<string, { clave: string; usuarioId: string }> = {
  'camila.v@gmail.com': { clave: 'petgo1234', usuarioId: CAMILA.id },
  'diego.r@gmail.com': { clave: 'petgo1234', usuarioId: DIEGO.id },
  'ana.p@gmail.com': { clave: 'petgo1234', usuarioId: ANA.id },
};

// ── Mascotas ────────────────────────────────────────────────────────────────

function mascota(
  id: string,
  duenoId: string,
  nombre: string,
  raza: string,
  edad: string,
  sexo: Mascota['sexo'],
  tamano: Mascota['tamano'],
  peso: string,
  notas: string,
): Mascota {
  return {
    id,
    duenoId,
    nombre,
    raza,
    edad,
    sexo,
    tamano,
    peso,
    notas,
    fotoUrl: null,
    resumenEtiqueta: `${raza} · ${edad}`,
  };
}

export const MASCOTAS: Mascota[] = [
  mascota('m-rocco', CAMILA.id, 'Rocco', 'Border collie', '3 años', 'Macho', 'Mediano', '18 kg',
    'Jala al inicio del paseo, mejor con arnés. Timbre 2B.'),
  mascota('m-luna', CAMILA.id, 'Luna', 'Mestiza', '5 años', 'Hembra', 'Pequeño', '9 kg',
    'Tranquila. No tolera otros perros grandes.'),
  mascota('m-momo', CAMILA.id, 'Momo', 'Schnauzer', '2 años', 'Macho', 'Pequeño', '7 kg',
    'Muy activo, necesita ruta larga.'),
  mascota('m-kira', MARIANA.id, 'Kira', 'Labrador', '4 años', 'Hembra', 'Grande', '27 kg', ''),
  mascota('m-toby', JAVIER.id, 'Toby', 'Golden retriever', '6 años', 'Macho', 'Grande', '31 kg', ''),
  mascota('m-nala', JAVIER.id, 'Nala', 'Golden retriever', '6 años', 'Hembra', 'Grande', '28 kg', ''),
  mascota('m-bruno', MARIANA.id, 'Bruno', 'Bóxer', '3 años', 'Macho', 'Grande', '29 kg', ''),
];

export function mascotasPorId(ids: readonly string[]): Mascota[] {
  return ids
    .map((id) => MASCOTAS.find((m) => m.id === id))
    .filter((m): m is Mascota => Boolean(m));
}

// ── Solicitudes ─────────────────────────────────────────────────────────────

/** Registro crudo, tal como estaría en la tabla `requests`. */
export type SolicitudCruda = {
  id: string;
  codigo: string;
  duenoId: string;
  cuidadorId: string | null;
  mascotaIds: string[];
  fechaHora: Date;
  duracionMin: number;
  pagoBs: number;
  direccion: string;
  zona: string;
  lat: number;
  lng: number;
  notas: string;
  estado: EstadoServicio;
  /** Si falta, efectivo: es lo que la app prometía antes de que hubiera opción. */
  metodoPago?: MetodoPago;
  /** El autorizado de **este** paseo. Nulo usa el del perfil del dueño. */
  autorizado?: Autorizado;
  /** La devolución, cuando el cuidador ya la registró. */
  devolucion?: {
    fotoUrl: string | null;
    receptor: ReceptorDevolucion;
    nombreReceptor: string | null;
    comentario: string | null;
    cuandoEtiqueta: string;
  };
  awaitingConfirmation: boolean;
  /** El testigo del cobro por QR abierto. Muere al pagarse. */
  cobroNonce?: string | null;
  /** El pago, cuando el dueño ya lo registró. */
  pago?: { via: ViaPago; pagadoEn: Date };
  /** La calificación, cuando el dueño ya la dio. Una por servicio. */
  calificacion?: { estrellas: number; comentario: string | null; creadoEn: Date };
  /**
   * Código de entrega: los cuatro dígitos que el dueño le dicta al cuidador.
   *
   * Nulo mientras no haya nada que entregar. Lo pone el adaptador al aceptar,
   * igual que el servidor.
   */
  codigoEntrega?: string | null;
  intentosEntrega?: number;
  /** Lecturas del GPS del cuidador durante el paseo, en orden de lectura. */
  recorrido?: { lat: number; lng: number; medidoEn: Date }[];
  /** Metros hasta el cuidador. Lo calcula PostGIS; aquí viene precocinado. */
  metros?: number;
  /** Horas registradas de cada transición, para el timeline. */
  horas?: Partial<Record<EstadoServicio, string>>;
};

/**
 * Un recorrido verosímil: una vuelta a la manzana. Espejo del generador del
 * seed, para que la línea se pueda ver sin backend y sin salir a caminar.
 */
function recorridoDeManzana(
  lat: number,
  lng: number,
  puntos: number,
  finHaceMin: number,
): { lat: number; lng: number; medidoEn: Date }[] {
  const PASO = 0.000_2;
  const SEGUNDOS = 90;
  const porLado = Math.max(1, Math.floor(puntos / 4));
  const tramos = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ] as const;

  const crudos: { lat: number; lng: number }[] = [];
  let actual = { lat, lng };
  for (const [dLat, dLng] of tramos) {
    for (let k = 0; k < porLado; k += 1) {
      actual = { lat: actual.lat + dLat * PASO, lng: actual.lng + dLng * PASO };
      crudos.push({ ...actual });
    }
  }

  const total = crudos.length;
  return crudos.map((p, i) => ({
    ...p,
    medidoEn: new Date(Date.now() - (finHaceMin * 60 + (total - 1 - i) * SEGUNDOS) * 1000),
  }));
}

/** Hoy a una hora concreta, en el reloj local del dispositivo. */
function hoyA(hh: number, mm: number, diasDespues = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + diasDespues);
  d.setHours(hh, mm, 0, 0);
  return d;
}

export const SOLICITUDES_CRUDAS: SolicitudCruda[] = [
  {
    id: 's-1042',
    codigo: '#1042',
    duenoId: CAMILA.id,
    cuidadorId: DIEGO.id,
    mascotaIds: ['m-rocco', 'm-luna'],
    fechaHora: hoyA(17, 30),
    duracionMin: 60,
    pagoBs: 45,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: 'Rocco jala al inicio; llevar bolsas. Timbre 2B.',
    // El caso que demuestra la regla: Diego ya marcó el fin del paseo y el
    // servicio sigue en `proceso` hasta que Camila lo cierre.
    estado: 'proceso',
    awaitingConfirmation: true,
    metros: 600,
    horas: {
      publicada: 'Hoy · 09:14',
      aceptada: 'Hoy · 11:02',
      enCamino: 'Hoy · 16:40',
      proceso: 'Hoy · 17:32',
    },
    // Diego ya marcó el fin, así que el recorrido está cerrado: es el caso que
    // demuestra que la línea se queda cuando el paseo termina.
    recorrido: recorridoDeManzana(-17.383, -66.175, 24, 4),
  },
  {
    id: 's-1041',
    codigo: '#1041',
    duenoId: CAMILA.id,
    cuidadorId: ANA.id,
    mascotaIds: ['m-momo'],
    fechaHora: hoyA(8, 0, 1),
    duracionMin: 45,
    pagoBs: 35,
    direccion: 'Calle Bolívar #340',
    zona: 'Centro',
    lat: -17.3935,
    lng: -66.157,
    notas: 'Momo necesita ruta larga; sale por la puerta principal.',
    estado: 'aceptada',
    // Ya hay cuidador y el perro sigue en casa, así que hay código. Fijo y no
    // aleatorio: en el adaptador se demuestra la pantalla, y un código que
    // cambia en cada recarga no se puede teclear dos veces.
    codigoEntrega: '4821',
    awaitingConfirmation: false,
    metros: 1400,
    horas: { publicada: 'Ayer · 18:20', aceptada: 'Ayer · 19:04' },
  },
  {
    id: 's-1040',
    codigo: '#1040',
    duenoId: CAMILA.id,
    cuidadorId: null,
    mascotaIds: ['m-rocco'],
    fechaHora: hoyA(18, 0, 2),
    duracionMin: 60,
    pagoBs: 40,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: 'Paseo del lunes. Arnés propio, por favor.',
    estado: 'publicada',
    awaitingConfirmation: false,
    metros: 600,
    horas: { publicada: 'Hace 5 min' },
  },
  {
    id: 's-1039',
    codigo: '#1039',
    duenoId: CAMILA.id,
    cuidadorId: DIEGO.id,
    mascotaIds: ['m-luna'],
    fechaHora: hoyA(10, 0, -3),
    duracionMin: 30,
    pagoBs: 25,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: '',
    estado: 'finalizada',
    awaitingConfirmation: false,
    metros: 600,
    horas: {
      publicada: 'Jue · 08:10',
      aceptada: 'Jue · 08:44',
      enCamino: 'Jue · 09:30',
      proceso: 'Jue · 10:02',
      finalizada: 'Jue · 10:36',
    },
    // Un paseo de hace días con su recorrido: el historial demuestra que la
    // línea no se borra al cerrar el servicio.
    recorrido: recorridoDeManzana(-17.383, -66.175, 16, 4_356),
  },
  /**
   * ── Paseos cerrados y calificados ────────────────────────────────────────
   *
   * Los mismos que siembra `prisma/seed.ts`, y con las mismas cuentas: tres de
   * Diego y uno de Ana, elegidos para que la demostración muestre los tres
   * estados de la reputación a la vez. La #1039 queda **sin calificar** a
   * propósito: es la tarjeta que Camila encuentra lista al entrar.
   *
   * La suma y el conteo de `REPUTACION` tienen que concordar con estas filas.
   * Es el mismo invariante que la base, y aquí se cumple a mano porque el
   * simulado no tiene transacciones — si se añade una calificación más, hay
   * que subir el contador de arriba.
   */
  {
    id: 's-1035',
    codigo: '#1035',
    duenoId: MARIANA.id,
    cuidadorId: DIEGO.id,
    mascotaIds: ['m-kira'],
    fechaHora: hoyA(10, 0, -8),
    duracionMin: 60,
    pagoBs: 45,
    direccion: 'Calle Antezana #455',
    zona: 'Queru Queru',
    lat: -17.3765,
    lng: -66.1502,
    notas: '',
    estado: 'finalizada',
    awaitingConfirmation: false,
    calificacion: {
      estrellas: 5,
      comentario: 'Puntual y me mandó fotos. Kira volvió cansadísima, que es lo que quería.',
      creadoEn: hoyA(12, 0, -8),
    },
  },
  {
    id: 's-1034',
    codigo: '#1034',
    duenoId: JAVIER.id,
    cuidadorId: DIEGO.id,
    mascotaIds: ['m-toby'],
    fechaHora: hoyA(10, 0, -12),
    duracionMin: 45,
    pagoBs: 35,
    direccion: 'Av. Pando #210',
    zona: 'Cala Cala',
    lat: -17.3702,
    lng: -66.1588,
    notas: '',
    estado: 'finalizada',
    awaitingConfirmation: false,
    calificacion: {
      estrellas: 4,
      comentario: 'Todo bien, aunque llegó quince minutos tarde.',
      creadoEn: hoyA(12, 0, -12),
    },
  },
  {
    id: 's-1033',
    codigo: '#1033',
    duenoId: MARIANA.id,
    cuidadorId: DIEGO.id,
    mascotaIds: ['m-bruno'],
    fechaHora: hoyA(10, 0, -17),
    duracionMin: 30,
    pagoBs: 30,
    direccion: 'Calle Antezana #455',
    zona: 'Queru Queru',
    lat: -17.3765,
    lng: -66.1502,
    notas: '',
    estado: 'finalizada',
    awaitingConfirmation: false,
    // Sin comentario: la mayoría pone estrellas y nada más. Cuenta para el
    // promedio pero no aparece en la lista de comentarios del perfil, y el
    // simulado tiene que saber pintar ese caso igual que el servidor.
    calificacion: { estrellas: 5, comentario: null, creadoEn: hoyA(12, 0, -17) },
  },
  {
    id: 's-1032',
    codigo: '#1032',
    duenoId: JAVIER.id,
    cuidadorId: ANA.id,
    mascotaIds: ['m-nala'],
    fechaHora: hoyA(10, 0, -10),
    duracionMin: 60,
    pagoBs: 45,
    direccion: 'Av. Pando #210',
    zona: 'Cala Cala',
    lat: -17.3702,
    lng: -66.1588,
    notas: '',
    estado: 'finalizada',
    awaitingConfirmation: false,
    calificacion: {
      estrellas: 4,
      comentario: 'Muy atenta con Nala, que es miedosa. Repetiría.',
      creadoEn: hoyA(12, 0, -10),
    },
  },
  {
    id: 's-1038',
    codigo: '#1038',
    duenoId: CAMILA.id,
    cuidadorId: null,
    mascotaIds: ['m-luna'],
    fechaHora: hoyA(9, 0, -6),
    duracionMin: 45,
    pagoBs: 30,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: '',
    estado: 'cancelada',
    awaitingConfirmation: false,
    metros: 600,
    horas: { publicada: 'Dom · 07:40', cancelada: 'Dom · 08:12' },
  },

  // ── Solicitudes publicadas que ve el cuidador en el mapa ──────────────────
  {
    id: 's-1044',
    codigo: '#1044',
    duenoId: CAMILA.id,
    cuidadorId: null,
    mascotaIds: ['m-rocco', 'm-luna'],
    fechaHora: hoyA(16, 0, 1),
    duracionMin: 60,
    pagoBs: 45,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: 'Los dos juntos. Rocco jala al inicio.',
    estado: 'publicada',
    awaitingConfirmation: false,
    metros: 1200,
    horas: { publicada: 'Hace 20 min' },
  },
  {
    id: 's-1045',
    codigo: '#1045',
    duenoId: MARIANA.id,
    cuidadorId: null,
    mascotaIds: ['m-kira'],
    fechaHora: hoyA(7, 30, 1),
    duracionMin: 30,
    pagoBs: 25,
    direccion: 'Calle Ladislao Cabrera #78',
    zona: 'Queru Queru',
    lat: -17.376,
    lng: -66.149,
    notas: 'Kira es fuerte pero obediente.',
    estado: 'publicada',
    awaitingConfirmation: false,
    metros: 800,
    horas: { publicada: 'Hace 1 h' },
  },
  {
    id: 's-1046',
    codigo: '#1046',
    duenoId: CAMILA.id,
    cuidadorId: null,
    mascotaIds: ['m-momo'],
    fechaHora: hoyA(19, 0),
    duracionMin: 45,
    pagoBs: 30,
    direccion: 'Calle Bolívar #340',
    zona: 'Centro',
    lat: -17.3935,
    lng: -66.157,
    notas: '',
    estado: 'publicada',
    awaitingConfirmation: false,
    metros: 2400,
    horas: { publicada: 'Hace 2 h' },
  },
  {
    id: 's-1047',
    codigo: '#1047',
    duenoId: JAVIER.id,
    cuidadorId: null,
    mascotaIds: ['m-toby', 'm-nala'],
    fechaHora: hoyA(17, 0, 1),
    duracionMin: 90,
    pagoBs: 70,
    direccion: 'Av. América Este #2210',
    zona: 'Cala Cala',
    lat: -17.369,
    lng: -66.16,
    notas: 'Los dos son grandes; se llevan bien entre ellos.',
    estado: 'publicada',
    awaitingConfirmation: false,
    metros: 3100,
    horas: { publicada: 'Hace 3 h' },
  },
  {
    id: 's-1048',
    codigo: '#1048',
    duenoId: MARIANA.id,
    cuidadorId: null,
    mascotaIds: ['m-bruno'],
    fechaHora: hoyA(9, 0, 2),
    duracionMin: 60,
    pagoBs: 40,
    direccion: 'Calle Muyurina #145',
    zona: 'Muyurina',
    lat: -17.382,
    lng: -66.14,
    notas: '',
    estado: 'publicada',
    awaitingConfirmation: false,
    metros: 1900,
    horas: { publicada: 'Ayer · 21:15' },
  },
];

/**
 * El recuento de la reputación, a partir de las calificaciones sembradas.
 *
 * Es el equivalente del `groupBy` con el que `prisma/seed.ts` cierra la
 * siembra, y está aquí por el mismo motivo: así los contadores **no pueden**
 * contradecir a las filas. Añadir una calificación más arriba cambia la nota
 * sola, sin tocar ningún número a mano.
 *
 * Los tres casos están montados a propósito, porque son el argumento del
 * umbral: Diego llega al mínimo de tres y sale con nota, Ana se queda en una y
 * sale como nueva —el caso que explica por qué hay umbral— y Luis no tiene
 * ninguna. Son los mismos que siembra el backend.
 */
for (const sol of SOLICITUDES_CRUDAS) {
  if (!sol.calificacion || !sol.cuidadorId) continue;
  const previo = REPUTACION[sol.cuidadorId] ?? { suma: 0, conteo: 0 };
  REPUTACION[sol.cuidadorId] = {
    suma: previo.suma + sol.calificacion.estrellas,
    conteo: previo.conteo + 1,
  };
}

// Y el bloque redactado de cada cuidador, compuesto una vez con los contadores
// ya completos. El adaptador lo vuelve a componer cuando entra una nota nueva,
// que es el espejo de que allá el serializador lo recalcula en cada lectura.
for (const u of USUARIOS) {
  u.calificacion = reputacion(u.id, u.rol);
}

// ── Serialización ───────────────────────────────────────────────────────────

const ETIQUETA_ESTADO: Record<EstadoServicio, string> = {
  publicada: 'Publicada',
  // Igual que en el backend: neutral, porque la misma etiqueta la leen los dos
  // lados. El dueño espera y el cuidador sabe que le esperan.
  propuesta: 'Esperando respuesta',
  aceptada: 'Aceptada',
  enCamino: 'En camino',
  proceso: 'En proceso',
  finalizada: 'Finalizada',
  cancelada: 'Cancelada',
  vencida: 'Vencida',
};

type Paso = { clave: EstadoServicio; etiqueta: string; icono: NombreIcono };

const PASOS_SIGUIENTES: Paso[] = [
  { clave: 'aceptada', etiqueta: 'Solicitud aceptada', icono: 'how_to_reg' },
  { clave: 'enCamino', etiqueta: 'Cuidador en camino', icono: 'near_me' },
  { clave: 'proceso', etiqueta: 'Servicio en proceso', icono: 'directions_walk' },
  { clave: 'finalizada', etiqueta: 'Servicio finalizado', icono: 'flag' },
];

/**
 * El primer paso depende de por qué puerta entró el servicio. Espejo exacto de
 * `requests.serializer.ts` del backend: un timeline que empezara siempre en
 * "Solicitud publicada" mentiría en la mitad dirigida, donde esa solicitud no
 * se publicó nunca ni la vio ningún otro cuidador.
 */
/**
 * Cómo se lee cada vía de pago. Espejo de `requests.serializer.ts`.
 *
 * El escaneo y el respaldo sin cámara dicen lo mismo, porque para las dos
 * partes es lo mismo: se pagó por QR. La diferencia vive en `via` y sirve para
 * el registro, no para la pantalla.
 */
const ETIQUETA_VIA: Record<ViaPago, string> = {
  escaneo: 'Pagado por QR',
  boton: 'Pagado por QR',
  efectivo: 'Pagado en efectivo',
};

const PRIMER_PASO: Record<'mercado' | 'dirigida', Paso> = {
  mercado: { clave: 'publicada', etiqueta: 'Solicitud publicada', icono: 'campaign' },
  dirigida: { clave: 'propuesta', etiqueta: 'Paseo pedido al cuidador', icono: 'send' },
};

const pasosDe = (dirigida: boolean): Paso[] => [
  dirigida ? PRIMER_PASO.dirigida : PRIMER_PASO.mercado,
  ...PASOS_SIGUIENTES,
];

/**
 * Espejo de `cobroAbierto` del backend: se cobra al devolver el perro.
 *
 * No antes. En efectivo se paga cuando el perro vuelve, y la app no se inventa
 * un momento distinto sólo porque sea digital.
 */
export function cobroAbiertoMock(cruda: SolicitudCruda): boolean {
  return (
    cruda.estado === 'proceso' && cruda.awaitingConfirmation && cruda.pago === undefined
  );
}

/** Espejo de `entregaPendiente` del backend. */
export function entregaPendienteMock(cruda: SolicitudCruda): boolean {
  return (
    cruda.cuidadorId !== null &&
    (cruda.estado === 'aceptada' || cruda.estado === 'enCamino')
  );
}

/** Espejo de `INTENTOS_ENTREGA_MAX` y `codigoAgotado`. */
export const INTENTOS_ENTREGA_MAX = 5;

export function codigoAgotadoMock(cruda: SolicitudCruda): boolean {
  return (cruda.intentosEntrega ?? 0) >= INTENTOS_ENTREGA_MAX;
}

function construirHitos(cruda: SolicitudCruda): Hito[] {
  const cancelada = cruda.estado === 'cancelada';

  // Por qué puerta entró, deducido de las horas registradas y no del estado
  // actual: a los cinco minutos de aceptarse una propuesta ya es `aceptada`,
  // igual que una del mercado abierto, pero su timeline sigue siendo dirigido.
  const dirigida = cruda.horas?.propuesta !== undefined;
  const pasos = pasosDe(dirigida);
  const orden = pasos.map((p) => p.clave);
  const indiceActual = cancelada ? -1 : orden.indexOf(cruda.estado);

  return pasos.map((paso, i) => {
    const hora = cruda.horas?.[paso.clave];

    let fase: Hito['fase'];
    if (cancelada) fase = hora ? 'completado' : 'pendiente';
    else if (i < indiceActual) fase = 'completado';
    else if (i === indiceActual) fase = 'actual';
    else fase = 'pendiente';

    // Los dos pasos que dependen del otro dicen a qué esperan, en vez de un
    // "Pendiente" que no distingue "todavía no toca" de "te toca a ti".
    const detalle =
      paso.clave === 'proceso' && entregaPendienteMock(cruda)
        ? 'Falta el código del dueño'
        : paso.clave === 'finalizada' && cruda.awaitingConfirmation
          ? 'Esperando confirmación del dueño'
          : (hora ?? 'Pendiente');

    return { clave: paso.clave, etiqueta: paso.etiqueta, icono: paso.icono, fase, detalle };
  });
}

/**
 * Cuánto falta, en palabras. Espejo de `faltaPara` del backend.
 *
 * Nulo a más de un día vista —la fecha lo dice mejor que un "en 53 h"— y en el
 * pasado, donde no hay nada que anunciar.
 */
function faltaPara(fecha: Date, ahora = new Date()): string | null {
  const minutos = Math.floor((fecha.getTime() - ahora.getTime()) / 60_000);
  if (minutos < 0) return null;
  if (minutos < 1) return 'Empieza ahora';
  if (minutos < 60) return `Empieza en ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  return horas < 24 ? `Empieza en ${horas} h` : null;
}

export function serializarSolicitud(
  cruda: SolicitudCruda,
  opciones: {
    conDistancia?: boolean;
    interesados?: number;
    /**
     * Distancia real calculada desde la posición del cuidador. Reemplaza el
     * valor precocinado del seed. En el backend la produce `ST_Distance` en la
     * misma consulta que filtra por radio.
     */
    metros?: number;
    /** Si quien pide ya se ofreció. Lo sabe el adaptador, no el seed. */
    yaMeOfreci?: boolean;
    /** El hilo de quien pide, si se ofreció. */
    miInteresId?: string | null;
    /** El hilo con el cuidador asignado. */
    hiloId?: string | null;
    /**
     * El papel de quien mira. Decide si el código de entrega viaja.
     *
     * Sin él no viaja, que es el valor por defecto correcto: aquí el adaptador
     * tiene que ser **igual de estricto** que el servidor. Ser más permisivo es
     * lo que ya ha escondido tres fallos en este archivo.
     */
    papel?: Rol | null;
  } = {},
): Solicitud {
  const mascotas = mascotasPorId(cruda.mascotaIds);
  const nombres = mascotas.map((m) => m.nombre);
  const mascotasEtiqueta = unirNombres(nombres);
  const interesadosConteo = opciones.interesados ?? 0;
  const metros = opciones.metros ?? cruda.metros;

  return {
    id: cruda.id,
    codigo: cruda.codigo,
    estado: cruda.estado,
    estadoEtiqueta: ETIQUETA_ESTADO[cruda.estado],
    urgenciaEtiqueta: faltaPara(cruda.fechaHora),
    yaMeOfreci: opciones.yaMeOfreci ?? false,
    miInteresId: opciones.miInteresId ?? null,
    hiloId: opciones.hiloId ?? null,
    dueno: USUARIOS.find((u) => u.id === cruda.duenoId) ?? null,
    cuidador: cruda.cuidadorId
      ? (USUARIOS.find((u) => u.id === cruda.cuidadorId) ?? null)
      : null,
    awaitingConfirmation: cruda.awaitingConfirmation,
    entrega: entregaPendienteMock(cruda)
      ? {
          // Sólo al dueño, igual que en el backend.
          codigo: opciones.papel === 'dueno' ? (cruda.codigoEntrega ?? null) : null,
          intentosFallidos: cruda.intentosEntrega ?? 0,
          agotado: codigoAgotadoMock(cruda),
          puedeConfirmarDueno:
            opciones.papel === 'dueno' && codigoAgotadoMock(cruda),
        }
      : null,
    duenoId: cruda.duenoId,
    cuidadorId: cruda.cuidadorId,
    mascotas,
    mascotasEtiqueta,
    mascotasConteoEtiqueta: plural(mascotas.length, 'mascota', 'mascotas'),
    direccion: cruda.direccion,
    zona: cruda.zona,
    lat: cruda.lat,
    lng: cruda.lng,
    fechaEtiqueta: fechaHora(cruda.fechaHora),
    fechaCortaEtiqueta: diaRelativo(cruda.fechaHora),
    duracionEtiqueta: fmtDuracion(cruda.duracionMin),
    duracionMin: cruda.duracionMin,
    pagoEtiqueta: bolivianos(cruda.pagoBs),
    metodoPago: cruda.metodoPago ?? 'efectivo',
    /**
     * Espejo de la resolución del servidor: la solicitud primero, el perfil
     * después. Y de su verja — en el adaptador, quien mira es siempre el dueño
     * o el cuidador asignado, así que el papel llega por `opciones.papel`.
     */
    autorizado:
      opciones.papel === 'dueno' ||
      (opciones.papel === 'cuidador' && cruda.cuidadorId !== null)
        ? (cruda.autorizado ??
          USUARIOS.find((u) => u.id === cruda.duenoId)?.autorizado ??
          null)
        : null,
    devolucion: cruda.devolucion
      ? {
          ...cruda.devolucion,
          receptorEtiqueta:
            cruda.devolucion.receptor === 'dueno'
              ? 'Te lo entregó a ti'
              : `Se lo entregó a ${cruda.devolucion.nombreReceptor ?? 'otra persona'}`,
        }
      : null,
    metodoPagoEtiqueta: (cruda.metodoPago ?? 'efectivo') === 'qr' ? 'QR' : 'Efectivo',
    pagoBs: cruda.pagoBs,
    notas: cruda.notas,
    fotoUrl: mascotas[0]?.fotoUrl ?? null,
    heroeMetaEtiqueta:
      mascotas.length > 1
        ? `${plural(mascotas.length, 'mascota', 'mascotas')} · ${cruda.zona}`
        : `${mascotas[0]?.raza ?? 'Mascota'} · ${cruda.zona}`,
    distanciaEtiqueta:
      opciones.conDistancia && metros != null ? distancia(metros) : undefined,
    distanciaLargaEtiqueta:
      opciones.conDistancia && metros != null ? distanciaLarga(metros) : undefined,
    interesadosConteo,
    interesadosEtiqueta: plural(interesadosConteo, 'cuidador interesado', 'cuidadores interesados'),
    hitos: construirHitos(cruda),

    /**
     * El cobro del servicio. Espejo del bloque que manda el backend.
     *
     * **Nada de aquí dice que sea simulado**, igual que allá: en este modelo
     * PetGo no mueve dinero ni con la integración real —el dueño paga desde su
     * banco y la app guarda constancia— así que "Pagado" significa lo mismo en
     * las dos. El alcance del proyecto se explica en su documento.
     */
    cobro: {
      metodo: cruda.metodoPago ?? 'efectivo',
      montoEtiqueta: `Bs ${cruda.pagoBs}`,
      pagado: cruda.pago !== undefined,
      comprobado: cruda.pago ? cruda.pago.via === 'escaneo' : null,
      viaEtiqueta: cruda.pago ? ETIQUETA_VIA[cruda.pago.via] : null,
      pagadoEnEtiqueta: cruda.pago ? fechaHora(cruda.pago.pagadoEn) : null,
      puedeCobrar:
        opciones.papel === 'cuidador' &&
        cobroAbiertoMock(cruda) &&
        (cruda.metodoPago ?? 'efectivo') === 'qr',
      puedePagar: opciones.papel === 'dueno' && cobroAbiertoMock(cruda),
      bloqueaCierre:
        (cruda.metodoPago ?? 'efectivo') === 'qr' && cruda.pago === undefined,
    },

    /**
     * La calificación del paseo. Espejo del bloque que manda el backend.
     *
     * `puedeCalificar` lo decide el serializador y no la pantalla, igual que
     * allá: sólo el dueño, sólo con el servicio cerrado, y sólo si no la dio
     * ya. La app pinta la tarjeta que recibe.
     */
    calificacion: {
      puedeCalificar:
        opciones.papel === 'dueno' &&
        cruda.estado === 'finalizada' &&
        cruda.cuidadorId !== null &&
        cruda.calificacion === undefined,
      dada: cruda.calificacion !== undefined,
      estrellas: cruda.calificacion?.estrellas ?? null,
      estrellasEtiqueta: cruda.calificacion
        ? estrellasDibujadas(cruda.calificacion.estrellas)
        : null,
      comentario: cruda.calificacion?.comentario ?? null,
      cuandoEtiqueta: cruda.calificacion
        ? fechaHora(cruda.calificacion.creadoEn)
        : null,
    },
  };
}

// ── Intereses ───────────────────────────────────────────────────────────────

export type InteresCrudo = {
  id: string;
  solicitudId: string;
  cuidadorId: string;
  mensaje: string;
  metros: number;
};

/** Un tramo de la semana declarada por un cuidador. */
export type HorarioCrudo = { cuidadorId: string; diaSemana: number; desdeMin: number; hastaMin: number };

/**
 * Las semanas declaradas, con tres formas distintas a propósito.
 *
 * Son las mismas que siembra `prisma/seed.ts`, y las tres distintas porque lo
 * que hay que poder ver es el cálculo y no el caso bonito:
 *
 * - **Diego** parte el día: mañana y tarde con el almuerzo en medio.
 * - **Ana** hace jornadas largas de un tirón, de martes a sábado.
 * - **Luis** sólo fines de semana, para ver que un cuidador desaparece del
 *   buscador los días que no declaró.
 *
 * 0 = domingo, la convención de `Date.getDay()`.
 */
export const HORARIOS_CRUDOS: HorarioCrudo[] = [
  ...[1, 2, 3, 4, 5].flatMap((diaSemana) => [
    { cuidadorId: DIEGO.id, diaSemana, desdeMin: 8 * 60, hastaMin: 12 * 60 },
    { cuidadorId: DIEGO.id, diaSemana, desdeMin: 14 * 60, hastaMin: 18 * 60 },
  ]),
  ...[2, 3, 4, 5, 6].map((diaSemana) => ({
    cuidadorId: ANA.id,
    diaSemana,
    desdeMin: 9 * 60,
    hastaMin: 19 * 60,
  })),
  ...[6, 0].map((diaSemana) => ({
    cuidadorId: LUIS.id,
    diaSemana,
    desdeMin: 7 * 60,
    hastaMin: 13 * 60,
  })),
];

export const INTERESES_CRUDOS: InteresCrudo[] = [
  {
    id: 'i-1',
    solicitudId: 's-1040',
    cuidadorId: DIEGO.id,
    mensaje:
      'Puedo pasar 10 minutos antes. Tengo experiencia con pastores alemanes y arnés propio.',
    metros: 600,
  },
  {
    id: 'i-2',
    solicitudId: 's-1040',
    cuidadorId: ANA.id,
    mensaje: 'Estoy libre esa tarde y hago la ruta del parque Mariscal.',
    metros: 1400,
  },
  {
    id: 'i-3',
    solicitudId: 's-1040',
    cuidadorId: LUIS.id,
    mensaje: 'Disponible toda la semana. Puedo llevar a las dos mascotas juntas.',
    metros: 2100,
  },
  // Las dos con cuidador asignado necesitan su interés: aquí a alguien se le
  // asigna un paseo **porque** se ofreció, y sin la fila su conversación no
  // tendría hilo del que colgar.
  {
    id: 'i-1042',
    solicitudId: 's-1042',
    cuidadorId: DIEGO.id,
    mensaje: 'Hola Camila, me ofrezco para el paseo de Rocco y Luna.',
    metros: 600,
  },
  {
    id: 'i-1041',
    solicitudId: 's-1041',
    cuidadorId: ANA.id,
    mensaje: 'Puedo hacerlo mañana a primera hora.',
    metros: 1400,
  },
];

export function serializarInteres(crudo: InteresCrudo): Interesado {
  const cuidador = USUARIOS.find((u) => u.id === crudo.cuidadorId)!;
  return {
    id: crudo.id,
    cuidador,
    mensaje: crudo.mensaje,
    distanciaEtiqueta: distanciaLarga(crudo.metros),
  };
}

// ── Notificaciones ──────────────────────────────────────────────────────────

export const NOTIFICACIONES: Notificacion[] = [
  {
    id: 'n-1',
    tipo: 'interes',
    titulo: 'Diego Rojas está interesado en tu solicitud',
    cuerpo: 'Solicitud #1040 · Rocco · paseo del lunes a las 18:00.',
    horaEtiqueta: 'Hace 5 min',
    leida: false,
    solicitudId: 's-1040',
    accionEtiqueta: 'Ver interesados',
  },
  {
    id: 'n-2',
    tipo: 'confirmar',
    titulo: 'Confirma que el paseo terminó',
    cuerpo:
      'Diego marcó como finalizado el paseo de Rocco y Luna. Confirma para cerrar el servicio.',
    horaEtiqueta: 'Hace 12 min',
    leida: false,
    solicitudId: 's-1042',
    accionEtiqueta: 'Confirmar',
  },
  {
    id: 'n-3',
    tipo: 'iniciado',
    titulo: 'Diego marcó el paseo como iniciado',
    cuerpo: 'Solicitud #1042 · Rocco y Luna salieron a las 17:32.',
    horaEtiqueta: 'Hace 40 min',
    leida: false,
    solicitudId: 's-1042',
  },
  {
    id: 'n-4',
    tipo: 'aceptado',
    titulo: 'Ana Peredo aceptó el paseo de Momo',
    cuerpo: 'Solicitud #1041 · mañana a las 08:00 en Calle Bolívar #340.',
    horaEtiqueta: 'Ayer · 19:04',
    leida: true,
    solicitudId: 's-1041',
  },
  {
    id: 'n-5',
    tipo: 'cancelada',
    titulo: 'Solicitud #1038 cancelada',
    cuerpo: 'Cancelaste el paseo de Luna del domingo por la mañana.',
    horaEtiqueta: 'Dom · 08:12',
    leida: true,
    solicitudId: 's-1038',
  },
];

// ── Mensajes ────────────────────────────────────────────────────────────────

export const MENSAJES: Mensaje[] = [
  {
    id: 'msg-1',
    interesId: 'i-1042',
    autorId: DIEGO.id,
    texto: 'Hola Camila, confirmo el paseo de hoy a las 17:30.',
    horaEtiqueta: '16:58',
  },
  {
    id: 'msg-2',
    interesId: 'i-1042',
    autorId: CAMILA.id,
    texto: 'Gracias Diego. Rocco jala al inicio, mejor con arnés.',
    horaEtiqueta: '17:02',
  },
  {
    id: 'msg-3',
    interesId: 'i-1042',
    autorId: DIEGO.id,
    texto: 'Entendido, llevo arnés de repuesto por si acaso.',
    horaEtiqueta: '17:04',
  },
  {
    id: 'msg-4',
    interesId: 'i-1042',
    autorId: CAMILA.id,
    texto: 'Perfecto. El timbre es el 2B.',
    horaEtiqueta: '17:10',
  },
  {
    id: 'msg-5',
    interesId: 'i-1042',
    autorId: DIEGO.id,
    texto: 'Ya salimos, todo tranquilo por la avenida.',
    horaEtiqueta: '17:35',
  },
  {
    id: 'msg-6',
    interesId: 'i-1041',
    autorId: ANA.id,
    texto: 'Perfecto, mañana 08:00 en la puerta.',
    horaEtiqueta: 'Ayer',
  },
];

export function serializarConversacion(
  interesId: string,
  solicitud: Solicitud,
  contraparte: Usuario,
  mensajes: Mensaje[],
  opciones: {
    puedeEscribir: boolean;
    motivoCerrado: string | null;
    puedeAceptar: boolean;
    /**
     * El traspaso, para la tarjeta fija del chat.
     *
     * Lo resuelve el adaptador y no esta función, porque hace falta saber si
     * este hilo es el **del cuidador elegido**: si tres se ofrecieron hay tres
     * hilos y la solicitud tiene cuidador en los tres, así que mirar sólo el
     * estado les sacaría la tarjeta también a los descartados.
     */
    entrega: Conversacion['entrega'];
  },
): Conversacion {
  const ultimo = mensajes[mensajes.length - 1];
  return {
    // El id del hilo es el del interés, no el de la solicitud.
    id: interesId,
    contraparte,
    solicitud: {
      id: solicitud.id,
      codigo: solicitud.codigo,
      estado: solicitud.estado,
      estadoEtiqueta: solicitud.estadoEtiqueta,
      mascotasEtiqueta: solicitud.mascotasEtiqueta,
      fechaEtiqueta: solicitud.fechaEtiqueta,
      duracionEtiqueta: solicitud.duracionEtiqueta,
      pagoEtiqueta: solicitud.pagoEtiqueta,
      fotoUrl: solicitud.fotoUrl,
    },
    ultimoMensaje: ultimo?.texto ?? '',
    horaEtiqueta: ultimo?.horaEtiqueta ?? '',
    noLeidos: 0,
    vinculoEtiqueta: `Solicitud ${solicitud.codigo} · ${solicitud.mascotasEtiqueta}`,
    ...opciones,
  };
}

/** Centro del Cercado de Cochabamba. Todos los mapas arrancan aquí. */
export const CENTRO_CERCADO = { latitude: -17.386, longitude: -66.158 } as const;
