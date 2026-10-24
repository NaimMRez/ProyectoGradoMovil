import {
  cuidadorDebeDevolver,
  cuidadorPuedeAvanzar,
  duenoPuedeConfirmar,
  esTerminal,
  puedeCancelar,
  siguienteEstado,
} from '../estados';
import {
  ErrorApi,
  type Busqueda,
  type CargaCobro,
  type Conversacion,
  type ComentarioCalificacion,
  type CuidadorPublico,
  type DatosMascota,
  type DiaConHuecos,
  MENSAJE_INTERES,
  type DatosPerfil,
  type EstadoServicio,
  type Filtros,
  type Hueco,
  type Interesado,
  type Mascota,
  type Mensaje,
  type Autorizado,
  type DatosDevolucion,
  type MetodoPago,
  type LecturaGps,
  type Notificacion,
  type PerfilCuidador,
  type Recorrido,
  type Rol,
  type SemanaHorario,
  type Sexo,
  type Solicitud,
  type Tamano,
  type TramoHorario,
  type Usuario,
  type ViaPago,
} from '../tipos';
import {
  CREDENCIALES,
  HORARIOS_CRUDOS,
  INTERESES_CRUDOS,
  MASCOTAS,
  MENSAJES,
  NOTIFICACIONES,
  SOLICITUDES_CRUDAS,
  USUARIOS,
  mascotasPorId,
  REPUTACION,
  reputacion,
  INTENTOS_ENTREGA_MAX,
  codigoAgotadoMock,
  cobroAbiertoMock,
  entregaPendienteMock,
  serializarConversacion,
  serializarInteres,
  serializarSolicitud,
  type HorarioCrudo,
  type InteresCrudo,
  type SolicitudCruda,
} from './datos';
import {
  concuerda,
  diaRelativo,
  DIAS_LARGOS,
  distancia,
  fechaHora,
  haceCuanto,
  hora,
  pagoMinimo,
  plural,
  radioEnMetros,
} from './formato';
import { dentroDelTramo, tramoDuracion } from '../../utiles/agenda';
import {
  conMargen,
  diaSemanaDe,
  huecoDesdeLaHora,
  huecosQueCaben,
  inicioDeDia,
  instanteDe,
  largoEnHoras,
  minutosAHora,
  minutosDelDia,
  MINUTOS_POR_DIA,
  normalizarDia,
  recortar,
  restar,
  tramoDelPaseo,
  type Tramo,
} from '../../utiles/horario';
import { distanciaEnMetros, origenDeBusqueda, type Punto } from '../../utiles/geo';
import {
  ESTRELLAS_MAX,
  ESTRELLAS_MIN,
  estrellasDibujadas,
} from '../../utiles/reputacion';
import { calcularPago, type Tarifa } from '../../utiles/tarifa';
import { emitirLocal } from '../tiempoReal';

/**
 * Adaptador mock.
 *
 * Implementa el mismo contrato que el backend real contra un almacén en
 * memoria: mismos nombres de operación, mismas etiquetas ya formateadas,
 * mismas reglas de estado y los mismos errores. Cambiar `USAR_MOCK` en
 * `api/client.ts` apunta la app al servidor sin tocar ninguna pantalla.
 *
 * Existe por una razón práctica: las 18 pantallas quedan navegables y
 * defendibles desde el primer día, sin depender de que Postgres esté levantado
 * — y los estados vacíos y de error se pueden provocar a voluntad, que es
 * justo lo que no se puede hacer contra datos reales.
 */

// ── Almacén en memoria ──────────────────────────────────────────────────────

type Almacen = {
  mascotas: Mascota[];
  solicitudes: SolicitudCruda[];
  intereses: InteresCrudo[];
  notificaciones: Notificacion[];
  mensajes: Mensaje[];
  horarios: HorarioCrudo[];
};

// Copias, no las constantes: las mutaciones no deben tocar el seed.
const bd: Almacen = {
  mascotas: MASCOTAS.map((m) => ({ ...m })),
  solicitudes: SOLICITUDES_CRUDAS.map((s) => ({ ...s, horas: { ...s.horas } })),
  intereses: INTERESES_CRUDOS.map((i) => ({ ...i })),
  notificaciones: NOTIFICACIONES.map((n) => ({ ...n })),
  mensajes: MENSAJES.map((m) => ({ ...m })),
  horarios: HORARIOS_CRUDOS.map((h) => ({ ...h })),
};

let contadorCodigo = 1048;
let contadorId = 0;
const nuevoId = (prefijo: string) => `${prefijo}-${++contadorId}-${Date.now()}`;

/**
 * Latencia simulada. No es decoración: sin ella los skeletons no se ven nunca
 * en desarrollo y sus fallos sólo aparecen sobre la red real del tribunal.
 */
const LATENCIA_MS = 320;
const esperar = <T>(valor: T, ms = LATENCIA_MS): Promise<T> =>
  new Promise((resolver) => setTimeout(() => resolver(valor), ms));

function buscarSolicitud(id: string): SolicitudCruda {
  const s = bd.solicitudes.find((x) => x.id === id);
  if (!s) throw new ErrorApi('No encontramos esta solicitud', 'noEncontrada', 404);
  return s;
}

function usuario(id: string): Usuario {
  const u = USUARIOS.find((x) => x.id === id);
  if (!u) throw new ErrorApi('Usuario desconocido', 'noEncontrada', 404);
  return u;
}

function contarIntereses(solicitudId: string): number {
  return bd.intereses.filter((i) => i.solicitudId === solicitudId).length;
}

function marcarHora(cruda: SolicitudCruda, estado: EstadoServicio): void {
  cruda.horas = { ...cruda.horas, [estado]: fechaHora(new Date()) };
}

// ── Sesión ──────────────────────────────────────────────────────────────────

export async function iniciarSesion(correo: string, clave: string): Promise<Usuario> {
  const cuenta = CREDENCIALES[correo.trim().toLowerCase()];
  if (!cuenta || cuenta.clave !== clave) {
    throw new ErrorApi('Correo o contraseña incorrectos', 'servidor', 401);
  }
  return esperar(usuario(cuenta.usuarioId));
}

export async function registrar(datos: {
  nombre: string;
  correo: string;
  telefono: string;
  /// El adaptador no autentica: acepta la contraseña para igualar la firma del cliente HTTP.
  clave: string;
  rol: Rol;
}): Promise<Usuario> {
  // Las mismas reglas que el servidor, campo por campo. El adaptador siendo
  // más permisivo es lo que ha escondido ya tres fallos —la contraseña que no
  // se enviaba, las etiquetas de sexo y tamaño, el teléfono vacío—: todos
  // funcionaban aquí y devolvían 400 contra el backend.
  if (datos.nombre.trim().length < 2) {
    throw new ErrorApi('Ingresa tu nombre completo', 'servidor', 400);
  }
  // El mismo orden que el servidor: primero la ñ y las tildes, que es la causa
  // que de verdad confunde, y sólo después el formato.
  if (/[^\x00-\x7F]/.test(datos.correo)) {
    throw new ErrorApi(
      'El correo no puede llevar ñ ni tildes. Escribe "dueno" en vez de "dueño".',
      'servidor',
      400,
    );
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(datos.correo.trim())) {
    throw new ErrorApi('Ingresa un correo electrónico válido', 'servidor', 400);
  }
  if (datos.telefono.trim().length < 6) {
    throw new ErrorApi('Ingresa tu número telefónico', 'servidor', 400);
  }
  if (datos.clave.length < 8) {
    throw new ErrorApi('La contraseña debe tener al menos 8 caracteres', 'servidor', 400);
  }
  if (CREDENCIALES[datos.correo.trim().toLowerCase()]) {
    throw new ErrorApi('Ese correo ya está registrado', 'servidor', 409);
  }

  const primerNombre = datos.nombre.trim().split(/\s+/)[0] || datos.nombre;
  const nuevo: Usuario = {
    id: nuevoId('u'),
    nombre: datos.nombre.trim(),
    primerNombre,
    correo: datos.correo.trim().toLowerCase(),
    telefono: datos.telefono.trim(),
    rol: datos.rol,
    zona: 'Cercado, Cochabamba',
    fotoUrl: null,
    paseosCompletados: datos.rol === 'cuidador' ? 0 : null,
    metaEtiqueta: datos.rol === 'cuidador' ? 'Cuidador · 0 paseos' : 'Dueño de mascota',
    // Un cuidador recién registrado sale como nuevo, que es lo correcto: no
    // tiene calificaciones, y eso no es lo mismo que tener cero estrellas.
    calificacion: reputacion('', datos.rol),
    rolEtiqueta: datos.rol === 'cuidador' ? 'Cuidador / paseador' : 'Dueño de mascota',
  };
  USUARIOS.push(nuevo);
  return esperar(nuevo);
}

export async function actualizarPerfil(
  id: string,
  datos: DatosPerfil,
): Promise<{ usuario: Usuario; toast: string }> {
  const indice = USUARIOS.findIndex((u) => u.id === id);
  if (indice === -1) throw new ErrorApi('Tu cuenta ya no existe', 'servidor', 401);

  const correo = datos.correo.trim().toLowerCase();
  if (USUARIOS.some((u) => u.id !== id && u.correo === correo)) {
    throw new ErrorApi('Ese correo ya está registrado', 'servidor', 409);
  }

  const nombre = datos.nombre.trim();
  const usuario: Usuario = {
    ...USUARIOS[indice],
    // `undefined` deja lo guardado como está; `null` lo borra.
    ...(datos.ubicacion === undefined ? {} : { ubicacion: datos.ubicacion }),
    ...(datos.autorizado === undefined ? {} : { autorizado: datos.autorizado }),
    nombre,
    primerNombre: nombre.split(/\s+/)[0] || nombre,
    correo,
    telefono: datos.telefono.trim(),
    zona: datos.zona.trim(),
    fotoUrl: datos.fotoUrl ?? null,
  };

  USUARIOS[indice] = usuario;
  return esperar({ usuario, toast: 'Perfil actualizado' });
}

export async function cambiarClave(
  id: string,
  actual: string,
  nueva: string,
): Promise<{ toast: string }> {
  // El adaptador no cifra nada: guarda la contraseña en claro en el mismo mapa
  // que usa para el login simulado. El backend sí la compara con bcrypt.
  const entrada = Object.entries(CREDENCIALES).find(([, c]) => c.usuarioId === id);
  if (!entrada) throw new ErrorApi('Tu cuenta ya no existe', 'servidor', 401);

  const [correo, cuenta] = entrada;
  if (cuenta.clave !== actual) {
    throw new ErrorApi('Tu contraseña actual no es correcta', 'servidor', 401);
  }
  if (cuenta.clave === nueva) {
    throw new ErrorApi(
      'La contraseña nueva tiene que ser distinta de la actual',
      'servidor',
      409,
    );
  }

  CREDENCIALES[correo] = { ...cuenta, clave: nueva };
  return esperar({ toast: 'Contraseña actualizada' });
}

// ── Mascotas ────────────────────────────────────────────────────────────────

export async function listarMascotas(duenoId: string): Promise<Mascota[]> {
  return esperar(bd.mascotas.filter((m) => m.duenoId === duenoId));
}

export async function crearMascota(
  duenoId: string,
  datos: {
    nombre: string;
    raza: string;
    edad: string;
    sexo: Sexo;
    tamano: Tamano;
    peso: string;
    notas: string;
    fotoUrl?: string | null;
  },
): Promise<{ mascota: Mascota; toast: string }> {
  const nombre = datos.nombre.trim();
  if (!nombre) throw new ErrorApi('Ingresa el nombre de tu mascota', 'servidor', 422);

  // Los demás campos vacíos se guardan con estos respaldos, tal como fija el
  // handoff: sólo el nombre es obligatorio.
  const raza = datos.raza.trim() || 'Mestizo';
  const edad = datos.edad.trim() || '—';
  const peso = datos.peso.trim() || '—';

  const mascota: Mascota = {
    id: nuevoId('m'),
    duenoId,
    nombre,
    raza,
    edad,
    sexo: datos.sexo,
    tamano: datos.tamano,
    peso,
    notas: datos.notas.trim(),
    fotoUrl: datos.fotoUrl ?? null,
    resumenEtiqueta: `${raza} · ${edad}`,
  };

  bd.mascotas.push(mascota);
  return esperar({ mascota, toast: `«${nombre}» se agregó a tus mascotas` });
}

export async function actualizarMascota(
  id: string,
  datos: DatosMascota,
): Promise<{ mascota: Mascota; toast: string }> {
  const indice = bd.mascotas.findIndex((m) => m.id === id);
  if (indice === -1) throw new ErrorApi('No encontramos esa mascota', 'servidor', 404);

  const nombre = datos.nombre.trim();
  if (!nombre) throw new ErrorApi('Ingresa el nombre de tu mascota', 'servidor', 422);

  // Los mismos respaldos que al crear: un campo vaciado no deja un hueco.
  const raza = datos.raza.trim() || 'Mestizo';
  const edad = datos.edad.trim() || '—';
  const peso = datos.peso.trim() || '—';

  const mascota: Mascota = {
    ...bd.mascotas[indice],
    nombre,
    raza,
    edad,
    sexo: datos.sexo,
    tamano: datos.tamano,
    peso,
    notas: datos.notas.trim(),
    fotoUrl: datos.fotoUrl ?? null,
    resumenEtiqueta: `${raza} · ${edad}`,
  };

  bd.mascotas[indice] = mascota;
  return esperar({ mascota, toast: 'Mascota actualizada' });
}

// ── Solicitudes ─────────────────────────────────────────────────────────────

const ESTADO_DE_CHIP: Record<string, EstadoServicio | null> = {
  Todas: null,
  Publicada: 'publicada',
  Aceptada: 'aceptada',
  'En proceso': 'proceso',
  Finalizada: 'finalizada',
  Vencida: 'vencida',
};

/**
 * Las solicitudes del usuario: las suyas si es dueño, las que aceptó si es
 * cuidador. Es lo que alimenta "Mis solicitudes" y "Mis servicios".
 */
export async function listarSolicitudes(
  usuarioId: string,
  rol: Rol,
  chipEstado = 'Todas',
): Promise<Solicitud[]> {
  const estado = ESTADO_DE_CHIP[chipEstado] ?? null;

  const propias = bd.solicitudes.filter((s) =>
    rol === 'dueno' ? s.duenoId === usuarioId : s.cuidadorId === usuarioId,
  );

  const filtradas = estado ? propias.filter((s) => s.estado === estado) : propias;

  return esperar(
    filtradas
      .sort((a, b) => b.fechaHora.getTime() - a.fechaHora.getTime())
      .map((s) =>
        serializarSolicitud(s, {
          conDistancia: rol === 'cuidador',
          interesados: contarIntereses(s.id),
          papel: rol,
        }),
      ),
  );
}

/** Sólo las activas, para el inicio del dueño. */
export async function solicitudesActivas(duenoId: string): Promise<Solicitud[]> {
  const activas: EstadoServicio[] = ['publicada', 'aceptada', 'enCamino', 'proceso'];
  const propias = bd.solicitudes.filter(
    (s) => s.duenoId === duenoId && activas.includes(s.estado),
  );
  return esperar(
    propias.map((s) =>
      serializarSolicitud(s, { interesados: contarIntereses(s.id), papel: 'dueno' }),
    ),
  );
}

/**
 * Solicitudes cerca del cuidador. **Es la consulta geoespacial.**
 *
 * Aquí es un filtro en memoria; en el backend es SQL crudo con
 * `ST_DWithin(ubicacion, $punto, $radio)` sobre `geography`, que mide en
 * metros y es lo que usa el índice GiST. Poner `ST_Distance(...) < radio` en
 * el `WHERE` degrada a escaneo secuencial.
 *
 * Los chips de filtro viajan al backend tal cual y se traducen allí:
 * `"5 km"` → 5000 metros, `"Bs 40+"` → 40, `"Esta semana"` → rango de fechas.
 */
export async function solicitudesCercanas(
  cuidadorId: string,
  filtros: Filtros,
  /** Posición del cuidador. Sin ella se busca desde el centro del Cercado. */
  punto: Punto | null = null,
): Promise<Solicitud[]> {
  const radio = radioEnMetros(filtros.distancia);
  const pagoMin = pagoMinimo(filtros.pago);
  const tramo = tramoDuracion(filtros.duracion);

  const ahora = new Date();
  const finDeSemana = new Date(ahora);
  finDeSemana.setDate(ahora.getDate() + 7);

  const { origen } = origenDeBusqueda(punto);

  const resultado = bd.solicitudes
    .filter((s) => s.estado === 'publicada' && !s.cuidadorId)
    .filter((s) => s.duenoId !== cuidadorId)
    // La distancia se mide de verdad contra la posición del cuidador, igual que
    // hará `ST_DWithin` en el servidor. Antes venía precocinada en el seed.
    .map((s) => ({
      solicitud: s,
      metros: distanciaEnMetros(origen, { lat: s.lat, lng: s.lng }),
    }))
    .filter(({ metros }) => metros <= radio)
    .filter(({ solicitud }) => (pagoMin == null ? true : solicitud.pagoBs >= pagoMin))
    .filter(({ solicitud }) =>
      tramo == null ? true : dentroDelTramo(solicitud.duracionMin, tramo),
    )
    .filter(({ solicitud }) => {
      if (filtros.fecha === 'Hoy') return diaRelativo(solicitud.fechaHora) === 'Hoy';
      if (filtros.fecha === 'Esta semana') return solicitud.fechaHora <= finDeSemana;
      return true;
    })
    .filter(({ solicitud }) => {
      if (filtros.mascotas === '1') return solicitud.mascotaIds.length === 1;
      if (filtros.mascotas === '2 o más') return solicitud.mascotaIds.length >= 2;
      return true;
    })
    // El orden de la lista sale del `ORDER BY dist_km ASC` de la consulta.
    .sort((a, b) => a.metros - b.metros)
    .map(({ solicitud, metros }) =>
      serializarSolicitud(solicitud, {
        conDistancia: true,
        metros,
        papel: 'cuidador',
      }),
    );

  return esperar(resultado);
}

export async function obtenerSolicitud(
  id: string,
  rol: Rol,
  usuarioId: string,
): Promise<Solicitud> {
  const cruda = buscarSolicitud(id);
  const mio = bd.intereses.find((i) => i.solicitudId === id && i.cuidadorId === usuarioId);
  const delAsignado = cruda.cuidadorId
    ? bd.intereses.find((i) => i.solicitudId === id && i.cuidadorId === cruda.cuidadorId)
    : undefined;
  return esperar(
    serializarSolicitud(cruda, {
      conDistancia: rol === 'cuidador',
      interesados: contarIntereses(id),
      // Aquí hay que buscarlo a mano; el backend lo resuelve en la consulta.
      yaMeOfreci: Boolean(mio),
      miInteresId: mio?.id ?? null,
      hiloId: delAsignado?.id ?? null,
      // De la fila y no del rol de la sesión: un dueño que mire la solicitud
      // de otro es un tercero, y a un tercero no le toca ningún código.
      papel:
        cruda.duenoId === usuarioId
          ? 'dueno'
          : cruda.cuidadorId === usuarioId
            ? 'cuidador'
            : null,
    }),
  );
}

export async function crearSolicitud(
  duenoId: string,
  datos: {
    mascotaIds: string[];
    fechaHora: Date;
    duracionMin: number;
    // `pagoBs` ya no viaja: lo calcula la tarifa, igual que en el servidor.
    metodoPago: MetodoPago;
    autorizado?: Autorizado;
    direccion: string;
    zona: string;
    lat: number;
    lng: number;
    notas: string;
    /**
     * A quién se le pide, si se le pide a alguien concreto. Es lo que elige la
     * puerta de entrada: con cuidador nace `propuesta`, sin él `publicada`.
     */
    cuidadorId?: string;
  },
): Promise<{ solicitud: Solicitud; toast: string }> {
  if (datos.mascotaIds.length === 0) {
    throw new ErrorApi('Selecciona al menos una mascota', 'servidor', 422);
  }

  const dirigida = datos.cuidadorId !== undefined;

  if (datos.cuidadorId) {
    if (datos.cuidadorId === duenoId) {
      throw new ErrorApi('No puedes pedirte un paseo a ti mismo', 'servidor', 422);
    }

    // El mismo rebote que el servidor, y por lo mismo: entre que el dueño vio
    // el hueco y lo pidió, otro pudo ocuparlo.
    if (!huecoDisponibleMock(datos.cuidadorId, datos.fechaHora, datos.duracionMin)) {
      throw new ErrorApi(
        'Ese cuidador no tiene libre ese horario. Mira sus huecos y elige otro.',
        'huecoOcupado',
        409,
      );
    }
  }

  contadorCodigo += 1;
  const cruda: SolicitudCruda = {
    id: nuevoId('s'),
    codigo: `#${contadorCodigo}`,
    duenoId,
    cuidadorId: datos.cuidadorId ?? null,
    mascotaIds: datos.mascotaIds,
    fechaHora: datos.fechaHora,
    duracionMin: datos.duracionMin,
    pagoBs: calcularPagoMock(datos.duracionMin, datos.mascotaIds),
    metodoPago: datos.metodoPago,
    ...(datos.autorizado ? { autorizado: datos.autorizado } : {}),
    direccion: datos.direccion,
    zona: datos.zona,
    lat: datos.lat,
    lng: datos.lng,
    notas: datos.notas,
    estado: dirigida ? 'propuesta' : 'publicada',
    awaitingConfirmation: false,
    metros: 0,
    horas: dirigida
      ? { propuesta: fechaHora(new Date()) }
      : { publicada: fechaHora(new Date()) },
  };

  bd.solicitudes.unshift(cruda);

  if (dirigida && datos.cuidadorId) {
    /**
     * El interés también se crea, aunque nadie se haya "ofrecido".
     *
     * **Un hilo de chat es un interés más sus mensajes** —no hay tabla de
     * conversaciones— así que sin esta fila el dueño y el cuidador no podrían
     * escribirse sobre el pedido. Y es cuando más falta hace: el cuidador está
     * decidiendo si acepta.
     *
     * Sin mensaje, a diferencia de cuando el cuidador se ofrece: ahí el texto
     * es su presentación, y aquí no hay presentación que hacer.
     */
    bd.intereses.push({
      id: nuevoId('i'),
      solicitudId: cruda.id,
      cuidadorId: datos.cuidadorId,
      mensaje: '',
      metros: 0,
    });

    bd.notificaciones.unshift({
      id: nuevoId('n'),
      tipo: 'propuesta',
      titulo: `Te pidieron el paseo de ${mascotasPorId(cruda.mascotaIds).map((m) => m.nombre).join(' y ')}`,
      cuerpo: `Solicitud ${cruda.codigo} · ${fechaHora(cruda.fechaHora)} en ${cruda.direccion}. Acepta o avisa que no puedes.`,
      horaEtiqueta: 'Ahora',
      leida: false,
      solicitudId: cruda.id,
      accionEtiqueta: 'Responder',
    });
  }

  return esperar({
    solicitud: serializarSolicitud(cruda, { papel: 'dueno' }),
    toast: dirigida
      ? `Pedido enviado · ${usuario(datos.cuidadorId!).primerNombre} tiene que confirmarlo`
      : 'Solicitud publicada · los cuidadores cercanos ya la ven',
  });
}

/**
 * ¿Cabe este paseo en algún hueco libre del cuidador?
 *
 * Espejo de `huecoDisponible` del servidor, y calculado con la misma función
 * que alimenta el buscador: lo que se acepta es exactamente lo que se ofreció.
 */
function huecoDisponibleMock(
  cuidadorId: string,
  fechaHora: Date,
  duracionMin: number,
): boolean {
  const dias = proyectar(cuidadorId, duracionMin);
  const hoy = inicioDeDia(new Date()).getTime();
  const indice = Math.round((inicioDeDia(fechaHora).getTime() - hoy) / DIA_MS);

  const dia = dias[indice];
  if (!dia) return false;

  const desde = minutosDelDia(fechaHora);
  const hasta = desde + duracionMin;

  // Contenido por completo, no solapado: un paseo que empieza dentro del hueco
  // pero acaba fuera no cabe.
  return dia.huecos.some((h) => h.desdeMin <= desde && h.hastaMin >= hasta);
}

/**
 * El cuidador responde a un pedido directo: una función para el sí y el no.
 *
 * Rechazar **no republica** la solicitud. Queda `cancelada` conservando el
 * cuidador, que es lo que permite que su detalle ofrezca los otros huecos de
 * ese mismo cuidador en vez de dejar al dueño sin salida.
 */
export async function responderPropuesta(
  solicitudId: string,
  acepta: boolean,
  motivo?: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);

  if (cruda.estado !== 'propuesta') {
    throw new ErrorApi('Ya respondiste a este pedido', 'servidor', 409);
  }

  const nombres = mascotasPorId(cruda.mascotaIds).map((m) => m.nombre).join(' y ');
  const quien = cruda.cuidadorId ? usuario(cruda.cuidadorId).primerNombre : '';

  if (acepta) {
    cruda.estado = 'aceptada';
    // El código nace aquí, igual que al aceptar a un interesado: desde este
    // momento hay dos partes y un perro que entregar.
    cruda.codigoEntrega = `${Math.floor(1000 + Math.random() * 9000)}`;
    cruda.intentosEntrega = 0;
    marcarHora(cruda, 'aceptada');
  } else {
    cruda.estado = 'cancelada';
    marcarHora(cruda, 'cancelada');
  }

  bd.notificaciones.unshift({
    id: nuevoId('n'),
    tipo: acepta ? 'aceptado' : 'rechazada',
    titulo: acepta
      ? `${quien} aceptó el paseo de ${nombres}`
      : `${quien} no puede con el paseo de ${nombres}`,
    cuerpo: acepta
      ? `Solicitud ${cruda.codigo} · ${fechaHora(cruda.fechaHora)}. Tienes un código de 4 dígitos para dárselo cuando venga por tu mascota.`
      : motivo
        ? `«${motivo}» · Mira sus otros horarios o busca otro cuidador.`
        : 'Mira sus otros horarios o busca otro cuidador.',
    horaEtiqueta: 'Ahora',
    leida: false,
    solicitudId,
    ...(acepta ? {} : { accionEtiqueta: 'Ver' }),
  });

  // El aviso del pedido ya cumplió: acaba de responderlo.
  bd.notificaciones = bd.notificaciones.filter(
    (n) => !(n.tipo === 'propuesta' && n.solicitudId === solicitudId),
  );

  return esperar({
    solicitud: serializarSolicitud(cruda, { papel: 'cuidador' }),
    toast: acepta
      ? `Aceptaste el paseo de ${nombres} · te van a pedir un código al llegar`
      : `Avisaste que no puedes con el paseo de ${nombres}`,
  });
}

// ── Intereses ───────────────────────────────────────────────────────────────

export async function listarInteresados(solicitudId: string): Promise<Interesado[]> {
  return esperar(
    bd.intereses.filter((i) => i.solicitudId === solicitudId).map(serializarInteres),
  );
}

export async function manifestarInteres(
  solicitudId: string,
  cuidadorId: string,
  mensaje = MENSAJE_INTERES,
  /** Posición del cuidador, para congelar la distancia al punto de recogida. */
  punto: Punto | null = null,
): Promise<{ toast: string }> {
  const cruda = buscarSolicitud(solicitudId);

  if (cruda.cuidadorId || cruda.estado !== 'publicada') {
    throw new ErrorApi('Esta solicitud ya tiene cuidador', 'yaTomada', 409);
  }
  if (bd.intereses.some((i) => i.solicitudId === solicitudId && i.cuidadorId === cuidadorId)) {
    return esperar({ toast: 'Ya enviaste tu interés en esta solicitud' });
  }

  const interesId = nuevoId('i');

  bd.intereses.push({
    id: interesId,
    solicitudId,
    cuidadorId,
    mensaje,
    metros: punto
      ? distanciaEnMetros(origenDeBusqueda(punto).origen, { lat: cruda.lat, lng: cruda.lng })
      : (cruda.metros ?? 0),
  });

  // Ofrecerse abre la conversación: el texto del cuidador es el primer mensaje.
  bd.mensajes.push({
    id: nuevoId('msg'),
    interesId,
    autorId: cuidadorId,
    texto: mensaje,
    horaEtiqueta: hora(new Date()),
  });

  const dueno = usuario(cruda.duenoId);
  const cuidador = usuario(cuidadorId);

  bd.notificaciones.unshift({
    id: nuevoId('n'),
    tipo: 'interes',
    titulo: `${cuidador.nombre} está interesado en tu solicitud`,
    cuerpo: `Solicitud ${cruda.codigo} · ${cruda.mascotaIds.length > 1 ? 'tus mascotas' : 'tu mascota'} · ${fechaHora(cruda.fechaHora)}.`,
    horaEtiqueta: 'Ahora',
    leida: false,
    solicitudId,
    interesId,
    accionEtiqueta: 'Aceptar',
  });

  return esperar({ toast: `Enviaste tu interés a ${dueno.primerNombre}` });
}

/** El dueño elige entre los interesados. La solicitud pasa a `aceptada`. */
export async function aceptarInteresado(
  solicitudId: string,
  interesId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);
  const interes = bd.intereses.find((i) => i.id === interesId);
  if (!interes) throw new ErrorApi('Ese cuidador ya no está disponible', 'noEncontrada', 404);

  cruda.cuidadorId = interes.cuidadorId;
  cruda.estado = 'aceptada';
  cruda.metros = interes.metros;
  marcarHora(cruda, 'aceptada');

  const cuidador = usuario(interes.cuidadorId);

  return esperar({
    solicitud: serializarSolicitud(cruda, { interesados: contarIntereses(solicitudId) }),
    toast: `Aceptaste a ${cuidador.primerNombre}`,
  });
}

// ── Transiciones de estado ──────────────────────────────────────────────────

/**
 * El cuidador avanza el estado. En `proceso` la acción no avanza nada: marca
 * el fin del paseo y activa `awaitingConfirmation`.
 *
 * El único avance que queda es `aceptada → enCamino`. El paso a `proceso` se
 * fue a `entregarConCodigo`, porque ahí cambia de manos el perro.
 */
export async function avanzarEstado(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);
  const vista = serializarSolicitud(cruda);

  if (cruda.estado === 'finalizada') {
    throw new ErrorApi('El servicio ya está finalizado', 'servidor', 409);
  }
  // Los mismos mensajes que el servidor, palabra por palabra: si el adaptador
  // dijera otra cosa, la pantalla se probaría contra un texto que en el
  // teléfono no aparece.
  if (cruda.estado === 'enCamino') {
    throw new ErrorApi(
      'Para empezar el paseo necesitas el código de cuatro dígitos del dueño',
      'servidor',
      409,
    );
  }
  if (cruda.estado === 'proceso') {
    throw new ErrorApi(
      'Para terminar el paseo tienes que registrar la devolución con una foto',
      'servidor',
      409,
    );
  }
  if (!cuidadorPuedeAvanzar(vista)) {
    throw new ErrorApi('No puedes avanzar este servicio ahora', 'servidor', 409);
  }

  const siguiente = siguienteEstado(cruda.estado);
  if (!siguiente || siguiente === 'finalizada') {
    throw new ErrorApi('No puedes avanzar este servicio ahora', 'servidor', 409);
  }

  cruda.estado = siguiente;
  marcarHora(cruda, siguiente);

  const vistaNueva = serializarSolicitud(cruda, {
    interesados: contarIntereses(solicitudId),
  });

  return esperar({
    solicitud: vistaNueva,
    toast: `Estado actualizado a ${vistaNueva.estadoEtiqueta.toLocaleLowerCase('es-BO')}`,
  });
}

/**
 * `POST /api/requests/:id/handover` — **el único camino a `proceso`**.
 *
 * Mismo tope, mismos mensajes y mismo gasto del código que el servidor. El
 * adaptador siendo más permisivo que el backend es lo que ya ha escondido tres
 * fallos en este archivo, y aquí la diferencia se notaría en lo peor: una
 * pantalla que arranca paseos en las pruebas y los rechaza en el teléfono.
 */
export async function entregarConCodigo(
  solicitudId: string,
  codigo: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);

  if (cruda.estado === 'proceso') {
    throw new ErrorApi('El paseo ya está en marcha', 'servidor', 409);
  }
  if (!entregaPendienteMock(cruda)) {
    throw new ErrorApi('No puedes empezar este paseo ahora', 'servidor', 409);
  }
  if (codigoAgotadoMock(cruda)) {
    throw new ErrorApi(
      'El código quedó bloqueado por demasiados intentos. Pídele al dueño que confirme la entrega desde su teléfono.',
      'servidor',
      409,
    );
  }

  if ((cruda.codigoEntrega ?? null) !== codigo.trim()) {
    cruda.intentosEntrega = (cruda.intentosEntrega ?? 0) + 1;
    const restantes = INTENTOS_ENTREGA_MAX - cruda.intentosEntrega;

    if (restantes > 0) {
      throw new ErrorApi(
        `Ese no es el código de este paseo. ${
          restantes === 1 ? 'Te queda 1 intento.' : `Te quedan ${restantes} intentos.`
        }`,
        'servidor',
        409,
      );
    }

    bd.notificaciones.unshift({
      id: nuevoId('n'),
      tipo: 'entrega',
      titulo: 'El código de entrega quedó bloqueado',
      cuerpo: `Se falló ${INTENTOS_ENTREGA_MAX} veces el código. Confirma la entrega desde tu teléfono si ya le pasaste la correa.`,
      horaEtiqueta: 'Ahora',
      leida: false,
      solicitudId,
    });

    throw new ErrorApi(
      `El código quedó bloqueado tras ${INTENTOS_ENTREGA_MAX} intentos. Pídele al dueño que confirme la entrega desde su teléfono.`,
      'servidor',
      409,
    );
  }

  cruda.estado = 'proceso';
  // El código se gasta al usarlo: sirve para una entrega, no para el servicio.
  cruda.codigoEntrega = null;
  cruda.intentosEntrega = 0;
  marcarHora(cruda, 'proceso');

  const vista = serializarSolicitud(cruda, { interesados: contarIntereses(solicitudId) });

  bd.notificaciones.unshift({
    id: nuevoId('n'),
    tipo: 'iniciado',
    titulo: `El paseo de ${vista.mascotasEtiqueta} empezó`,
    cuerpo: `Solicitud ${cruda.codigo} · salieron a las ${fechaHora(new Date()).split(' · ')[1]}.`,
    horaEtiqueta: 'Ahora',
    leida: false,
    solicitudId,
  });
  bd.notificaciones = bd.notificaciones.filter(
    (n) => !(n.tipo === 'entrega' && n.solicitudId === solicitudId),
  );

  return esperar({
    solicitud: vista,
    // El verbo concuerda con cuántos perros son, igual que en el backend:
    // estaba clavado en plural y con uno solo decía "Rocco ya están contigo".
    toast: `Paseo iniciado · ${vista.mascotasEtiqueta} ya ${concuerda(
      cruda.mascotaIds.length,
      'está',
      'están',
    )} contigo`,
  });
}

/**
 * `POST /api/requests/:id/return` en el adaptador.
 *
 * Mismas reglas y mismos mensajes que el servidor, incluida la validación de la
 * ruta de la foto: ser más permisivo aquí es lo que ya ha escondido tres fallos
 * en este archivo.
 */
export async function registrarDevolucion(
  solicitudId: string,
  datos: DatosDevolucion,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);
  const vista = serializarSolicitud(cruda);

  if (!cuidadorDebeDevolver(vista)) {
    throw new ErrorApi(
      cruda.awaitingConfirmation
        ? 'Ya registraste la devolución. Falta que el dueño confirme.'
        : 'El paseo todavía no ha empezado',
      'servidor',
      409,
    );
  }

  if (datos.receptor !== 'dueno' && !datos.nombreReceptor?.trim()) {
    throw new ErrorApi('Dinos el nombre de quien recibió a la mascota', 'servidor', 422);
  }

  cruda.awaitingConfirmation = true;
  cruda.devolucion = {
    fotoUrl: datos.fotoRuta,
    receptor: datos.receptor,
    nombreReceptor:
      datos.receptor === 'dueno' ? null : (datos.nombreReceptor?.trim() ?? null),
    comentario: datos.comentario?.trim() || null,
    cuandoEtiqueta: fechaHora(new Date()),
  };

  const nombres = serializarSolicitud(cruda).mascotasEtiqueta;
  const quien =
    datos.receptor === 'dueno'
      ? 'te lo entregó a ti'
      : `se lo entregó a ${cruda.devolucion.nombreReceptor}`;

  bd.notificaciones.unshift({
    id: nuevoId('n'),
    tipo: 'confirmar',
    titulo: `${usuario(cruda.cuidadorId!).primerNombre} devolvió a ${nombres}`,
    cuerpo: `${quien}. Mira la foto y confirma para cerrar el servicio.`,
    horaEtiqueta: 'Ahora',
    leida: false,
    solicitudId,
    accionEtiqueta: 'Confirmar',
  });

  return esperar({
    solicitud: serializarSolicitud(cruda, { interesados: contarIntereses(solicitudId) }),
    toast: 'Devolución registrada · esperando la confirmación del dueño',
  });
}

/** El respaldo del dueño, sólo cuando el código ya se agotó. */
export async function confirmarEntrega(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);

  if (cruda.estado === 'proceso') {
    throw new ErrorApi('El paseo ya está en marcha', 'servidor', 409);
  }
  if (!entregaPendienteMock(cruda)) {
    throw new ErrorApi('No hay ninguna entrega pendiente', 'servidor', 409);
  }
  // Cerrado hasta que el código muera: si estuviera abierto desde el principio
  // el código sobraría, y a la semana nadie lo usaría.
  if (!codigoAgotadoMock(cruda)) {
    throw new ErrorApi(
      'Dale tu código al cuidador para que empiece el paseo',
      'servidor',
      409,
    );
  }

  cruda.estado = 'proceso';
  cruda.codigoEntrega = null;
  cruda.intentosEntrega = 0;
  marcarHora(cruda, 'proceso');

  bd.notificaciones = bd.notificaciones.filter(
    (n) => !(n.tipo === 'entrega' && n.solicitudId === solicitudId),
  );

  return esperar({
    solicitud: serializarSolicitud(cruda, { interesados: contarIntereses(solicitudId) }),
    toast: 'Entrega confirmada · el paseo empezó',
  });
}

/**
 * `POST /api/requests/:id/confirm` — **el único camino a `finalizada`**, y sólo
 * el dueño puede recorrerlo.
 */
export async function confirmarFinalizacion(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);
  const vista = serializarSolicitud(cruda);

  if (cruda.estado === 'finalizada') {
    throw new ErrorApi('El servicio ya está finalizado', 'servidor', 409);
  }
  if (!duenoPuedeConfirmar(vista)) {
    throw new ErrorApi('El cuidador todavía no marcó el fin del paseo', 'servidor', 409);
  }

  cruda.estado = 'finalizada';
  cruda.awaitingConfirmation = false;
  marcarHora(cruda, 'finalizada');

  // La notificación de confirmación desaparece: ya se actuó sobre ella.
  bd.notificaciones = bd.notificaciones.filter(
    (n) => !(n.tipo === 'confirmar' && n.solicitudId === solicitudId),
  );

  const nombres = serializarSolicitud(cruda).mascotasEtiqueta;

  return esperar({
    solicitud: serializarSolicitud(cruda, { interesados: contarIntereses(solicitudId) }),
    toast: `Servicio de ${nombres} finalizado`,
  });
}

/** Ambas partes, en cualquier momento antes de un estado terminal. */
export async function cancelarSolicitud(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);

  if (cruda.estado === 'finalizada') {
    throw new ErrorApi('El servicio ya está finalizado', 'servidor', 409);
  }
  if (!puedeCancelar(serializarSolicitud(cruda))) {
    throw new ErrorApi('Este servicio ya no se puede cancelar', 'servidor', 409);
  }

  cruda.estado = 'cancelada';
  cruda.awaitingConfirmation = false;
  marcarHora(cruda, 'cancelada');

  bd.notificaciones = bd.notificaciones.filter(
    (n) => !(n.tipo === 'confirmar' && n.solicitudId === solicitudId),
  );

  return esperar({
    solicitud: serializarSolicitud(cruda, { interesados: contarIntereses(solicitudId) }),
    toast: 'Servicio cancelado',
  });
}

// ── El recorrido del paseo ──────────────────────────────────────────────────

/**
 * Espejo de `umbralDeMovimiento` y de `compartiendoUbicacion`.
 *
 * Están aquí y no en `estados.ts` porque son reglas del **servidor**, no del
 * cliente: la app no decide qué punto entra en el recorrido. Lo que hace este
 * adaptador es imitar al servidor, y tiene que imitarlo con los mismos números
 * — ser más permisivo es lo que ya ha escondido tres fallos en este archivo.
 *
 * El umbral no es fijo: un movimiento menor que la incertidumbre del propio
 * GPS no es un movimiento, así que cada lectura trae el suyo.
 */
const METROS_MINIMOS_ENTRE_PUNTOS = 5;

const umbralDeMovimiento = (precision: number | null | undefined): number =>
  Math.max(METROS_MINIMOS_ENTRE_PUNTOS, precision ?? 0);

function compartiendoMock(cruda: SolicitudCruda): boolean {
  return cruda.estado === 'proceso' && !cruda.awaitingConfirmation;
}

/**
 * La tarifa, con los mismos números que el servidor.
 *
 * Están clavados aquí y no importados de `utiles/tarifa.ts` a propósito: ese
 * archivo tiene la **aritmética**, no los parámetros, porque los parámetros son
 * del servidor. Este adaptador hace de servidor, así que le toca ponerlos.
 */
const TARIFA_MOCK: Tarifa = {
  baseBs: 10,
  bsPorMinuto: 0.5,
  extraPorPerro: 0.3,
  extraPorGrandeBs: 5,
  redondeoBs: 5,
};

/**
 * Subir una foto, en el adaptador.
 *
 * Devuelve la propia URI local sin tocar nada. No es una simulación perezosa:
 * en modo simulado no hay servidor donde poner el archivo, y la URI local **sí
 * funciona** para el único caso que el adaptador puede demostrar, que es ver la
 * foto en el mismo teléfono que la eligió. Lo que no puede demostrar —que la
 * foto llegue al otro aparato— tampoco podía antes, porque no hay red en medio.
 */
// ── El cobro del servicio ───────────────────────────────────────────────────

/**
 * El cuidador abre el cobro. Espejo de `abrirCobro` del servidor.
 *
 * El testigo se reaprovecha si ya había uno: si rotara, el cuidador que vuelve
 * a abrir la pantalla invalidaría el QR que el dueño tiene delante de la
 * cámara, y el fallo se vería como "el escaneo no funciona".
 */
export async function abrirCobro(solicitudId: string): Promise<CargaCobro> {
  const cruda = buscarSolicitud(solicitudId);

  if ((cruda.metodoPago ?? 'efectivo') !== 'qr') {
    throw new ErrorApi('Este paseo se paga en efectivo, no hay QR que mostrar', 'servidor', 409);
  }
  if (!cobroAbiertoMock(cruda)) {
    throw new ErrorApi(
      'Primero registra la devolución de la mascota, y después cobra',
      'servidor',
      409,
    );
  }

  cruda.cobroNonce ??= Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join('');

  return esperar({
    // El mismo esquema propio que el servidor: ninguna app bancaria sabe
    // interpretarlo, que es la garantía de que no se confunda con un cobro real.
    carga: `petgo-sim://pago/${solicitudId}?monto=${cruda.pagoBs}&nonce=${cruda.cobroNonce}&v=1`,
    monto: cruda.pagoBs,
    montoEtiqueta: `Bs ${cruda.pagoBs}`,
  });
}

/** El dueño registra el pago. Espejo de `registrarPago` del servidor. */
export async function registrarPago(
  solicitudId: string,
  via: ViaPago,
  nonce?: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);

  if (cruda.pago) throw new ErrorApi('Este paseo ya está pagado', 'servidor', 409);
  if (!cobroAbiertoMock(cruda)) {
    throw new ErrorApi(
      'Todavía no hay nada que pagar: falta que el cuidador registre la devolución',
      'servidor',
      409,
    );
  }

  const metodo = cruda.metodoPago ?? 'efectivo';
  if (metodo === 'efectivo' && via !== 'efectivo') {
    throw new ErrorApi('Este paseo se acordó en efectivo', 'servidor', 409);
  }
  if (metodo === 'qr' && via === 'efectivo') {
    throw new ErrorApi('Este paseo se acordó por QR', 'servidor', 409);
  }

  // El escaneo sólo vale con el testigo correcto: sin esto sería un botón con
  // más pasos, y la prueba de presencia, adorno.
  if (via === 'escaneo' && (!cruda.cobroNonce || cruda.cobroNonce !== nonce?.trim())) {
    throw new ErrorApi(
      'Ese QR no es el de este paseo. Pídele al cuidador que lo muestre otra vez.',
      'servidor',
      409,
    );
  }

  cruda.pago = { via, pagadoEn: new Date() };
  // El testigo muere al usarse, igual que el código de entrega.
  cruda.cobroNonce = null;

  const nombres = mascotasPorId(cruda.mascotaIds).map((m) => m.nombre).join(' y ');

  if (cruda.cuidadorId) {
    bd.notificaciones.unshift({
      id: nuevoId('n'),
      tipo: 'pago',
      titulo: `${usuario(cruda.duenoId).primerNombre} pagó el paseo de ${nombres}`,
      // Se le manda a revisar su cuenta, que es la frase de producción: el
      // dinero va directo a él, así que la app no puede confirmarle que llegó.
      cuerpo: `Solicitud ${cruda.codigo} · Bs ${cruda.pagoBs} ${via === 'efectivo' ? 'en efectivo' : 'por QR'}. Revisa tu cuenta para confirmar que llegó.`,
      horaEtiqueta: 'Ahora',
      leida: false,
      solicitudId,
    });
  }

  return esperar({
    solicitud: serializarSolicitud(cruda, { papel: 'dueno' }),
    toast:
      via === 'efectivo'
        ? `Anotamos que pagaste Bs ${cruda.pagoBs} en efectivo`
        : `Pago de Bs ${cruda.pagoBs} registrado`,
  });
}

/**
 * `POST /api/requests/:id/rating` — el dueño califica al cuidador.
 *
 * Espejo de `calificar` del servidor, incluido lo de mover los dos contadores
 * de `REPUTACION` junto con la fila: allá es una transacción y aquí son dos
 * asignaciones seguidas, pero el invariante es el mismo —los contadores son lo
 * que dan las calificaciones— y si se separan, el simulado empieza a dar
 * promedios que el servidor no daría.
 */
export async function calificar(
  solicitudId: string,
  estrellas: number,
  comentario?: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);

  if (cruda.estado !== 'finalizada') {
    throw new ErrorApi(
      'Primero cierra el servicio, y después califica al cuidador',
      'servidor',
      409,
    );
  }
  if (!cruda.cuidadorId) {
    throw new ErrorApi('Este paseo no tuvo cuidador', 'servidor', 409);
  }
  if (cruda.calificacion) {
    throw new ErrorApi(
      'Ya calificaste este paseo. Las calificaciones no se cambian.',
      'yaCalificada',
      409,
    );
  }
  if (!Number.isInteger(estrellas) || estrellas < ESTRELLAS_MIN || estrellas > ESTRELLAS_MAX) {
    throw new ErrorApi(
      `La escala va de ${ESTRELLAS_MIN} a ${ESTRELLAS_MAX}`,
      'servidor',
      400,
    );
  }

  // Un comentario de sólo espacios es lo mismo que no haber escrito ninguno.
  const texto = comentario?.trim() || null;

  cruda.calificacion = { estrellas, comentario: texto, creadoEn: new Date() };

  const cuidadorId = cruda.cuidadorId;
  const previa = REPUTACION[cuidadorId] ?? { suma: 0, conteo: 0 };
  REPUTACION[cuidadorId] = {
    suma: previa.suma + estrellas,
    conteo: previa.conteo + 1,
  };

  // El bloque guardado en el usuario se vuelve a componer: es el espejo de que
  // allá el serializador lo recalcula en cada lectura a partir de las columnas.
  const elCuidador = usuario(cuidadorId);
  elCuidador.calificacion = reputacion(cuidadorId, elCuidador.rol);

  const nombres = mascotasPorId(cruda.mascotaIds).map((m) => m.nombre).join(' y ');

  bd.notificaciones.unshift({
    id: nuevoId('n'),
    tipo: 'calificacion',
    titulo: `${usuario(cruda.duenoId).primerNombre} te calificó con ${estrellasDibujadas(estrellas)}`,
    cuerpo: texto
      ? `Paseo de ${nombres} · ${cruda.codigo}: «${texto}»`
      : `Por el paseo de ${nombres} · ${cruda.codigo}`,
    horaEtiqueta: 'Ahora',
    leida: false,
    solicitudId,
  });

  return esperar({
    solicitud: serializarSolicitud(cruda, { papel: 'dueno' }),
    toast: `Calificaste a ${usuario(cuidadorId).primerNombre} con ${estrellas} ${concuerda(estrellas, 'estrella', 'estrellas')}`,
  });
}

// ── El horario del cuidador ─────────────────────────────────────────────────

function serializarTramo(tramo: Tramo): TramoHorario {
  return {
    desdeMin: tramo.desdeMin,
    hastaMin: tramo.hastaMin,
    desdeEtiqueta: minutosAHora(tramo.desdeMin),
    hastaEtiqueta: minutosAHora(tramo.hastaMin),
    rangoEtiqueta: `${minutosAHora(tramo.desdeMin)} a ${minutosAHora(tramo.hastaMin)}`,
  };
}

/**
 * La semana entera, con los siete días siempre presentes.
 *
 * Los días sin tramos van con la lista vacía y no se omiten: el editor dibuja
 * siete filas, y que el servidor mande sólo los configurados obligaría al
 * cliente a saber cuántos días tiene una semana.
 */
function serializarSemana(filas: readonly HorarioCrudo[]): SemanaHorario {
  const dias = DIAS_LARGOS.map((etiqueta, diaSemana) => {
    const tramos = filas
      .filter((f) => f.diaSemana === diaSemana)
      .map((f) => ({ desdeMin: f.desdeMin, hastaMin: f.hastaMin }))
      .sort((a, b) => a.desdeMin - b.desdeMin);

    const minutos = tramos.reduce((suma, t) => suma + (t.hastaMin - t.desdeMin), 0);

    return {
      diaSemana,
      etiqueta,
      tramos: tramos.map(serializarTramo),
      resumenEtiqueta:
        tramos.length === 0 ? 'Sin horario' : `${largoEnHoras(minutos)} disponibles`,
    };
  });

  const total = filas.reduce((suma, f) => suma + (f.hastaMin - f.desdeMin), 0);

  return {
    dias,
    configurado: filas.length > 0,
    totalEtiqueta:
      filas.length === 0
        ? 'Todavía no configuraste tu horario'
        : `${largoEnHoras(total)} a la semana`,
  };
}

export async function obtenerHorario(cuidadorId: string): Promise<SemanaHorario> {
  const suyo = bd.horarios.filter((h) => h.cuidadorId === cuidadorId);
  return esperar(serializarSemana(suyo));
}

export async function guardarHorario(
  cuidadorId: string,
  dias: { diaSemana: number; tramos: Tramo[] }[],
): Promise<{ semana: SemanaHorario; toast: string }> {
  // Se normaliza antes de tocar nada, igual que el servidor: si algún tramo
  // está mal, el horario anterior se queda intacto.
  const filas: HorarioCrudo[] = [];
  for (const dia of dias) {
    for (const tramo of normalizarDia(dia.tramos)) {
      filas.push({ cuidadorId, diaSemana: dia.diaSemana, ...tramo });
    }
  }

  bd.horarios = [...bd.horarios.filter((h) => h.cuidadorId !== cuidadorId), ...filas];

  const semana = serializarSemana(filas);

  return esperar({
    semana,
    toast:
      filas.length === 0
        ? 'Horario vacío · no te van a llegar pedidos directos'
        : `Horario guardado · ${semana.totalEtiqueta}`,
  });
}

// ── Buscar cuidadores por cuándo tienen hueco ───────────────────────────────

/** Los estados en los que el cuidador ya está comprometido. */
const COMPROMETIDOS: EstadoServicio[] = ['propuesta', 'aceptada', 'enCamino', 'proceso'];

const DIAS_PROYECTADOS = 7;
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Un hueco, con la etiqueta que corresponda a quién pregunta.
 *
 * `desdeLaHora` lo rotula "Desde las 10:00" en vez de "10:00 a 12:00": en el
 * buscador la hora de inicio ya la eligió el dueño, así que repetírsela como
 * si fuera un hallazgo esconde el dato nuevo, que es hasta cuándo se estira.
 * En el perfil del cuidador sí interesa el rango entero, porque ahí no hay
 * hora elegida.
 */
function serializarHueco(inicio: Date, tramo: Tramo, desdeLaHora = false): Hueco {
  return {
    desdeMin: tramo.desdeMin,
    hastaMin: tramo.hastaMin,
    desde: instanteDe(inicio, tramo.desdeMin).toISOString(),
    rangoEtiqueta: desdeLaHora
      ? `Desde las ${minutosAHora(tramo.desdeMin)}`
      : `${minutosAHora(tramo.desdeMin)} a ${minutosAHora(tramo.hastaMin)}`,
    largoEtiqueta: `${largoEnHoras(tramo.hastaMin - tramo.desdeMin)} libres`,
  };
}

/**
 * Proyecta la semana de un cuidador sobre los próximos siete días.
 *
 * Espejo de `proyectar` en `carers.service.ts`: la plantilla menos los paseos
 * comprometidos con su margen, recortada al presente en el día de hoy, y
 * filtrada por si el paseo cabe.
 */
function proyectar(cuidadorId: string, duracionMin: number, ahora = new Date()): DiaConHuecos[] {
  const hoy = inicioDeDia(ahora);
  const minutosAhora = minutosDelDia(ahora);

  const suyo = bd.horarios.filter((h) => h.cuidadorId === cuidadorId);
  const comprometidos = bd.solicitudes.filter(
    (s) => s.cuidadorId === cuidadorId && COMPROMETIDOS.includes(s.estado),
  );

  return Array.from({ length: DIAS_PROYECTADOS }, (_, i) => {
    const inicio = new Date(hoy.getTime() + i * DIA_MS);
    const diaSemana = diaSemanaDe(inicio);

    const plantilla: Tramo[] = suyo
      .filter((h) => h.diaSemana === diaSemana)
      .map((h) => ({ desdeMin: h.desdeMin, hastaMin: h.hastaMin }));

    const bloqueos = comprometidos
      .filter((s) => inicioDeDia(s.fechaHora).getTime() === inicio.getTime())
      .map((s) => conMargen(tramoDelPaseo(s.fechaHora, s.duracionMin)));

    let libres = restar(plantilla, bloqueos);

    if (inicio.getTime() === hoy.getTime()) {
      libres = libres
        .map((tr) => recortar(tr, { desdeMin: minutosAhora, hastaMin: MINUTOS_POR_DIA }))
        .filter((tr): tr is Tramo => tr !== null);
    }

    return {
      diaSemana,
      fechaEtiqueta: diaRelativo(inicio, ahora),
      huecos: huecosQueCaben(libres, duracionMin).map((tr) => serializarHueco(inicio, tr)),
    };
  });
}

/**
 * Lo que se le manda al dueño de un cuidador que no conoce.
 *
 * **Sin correo ni teléfono**, igual que el servidor: esto es un directorio de
 * desconocidos, y el contacto aparece cuando hay un servicio acordado.
 */
function serializarCuidadorPublico(u: Usuario, metros: number | null): CuidadorPublico {
  return {
    id: u.id,
    nombre: u.nombre,
    primerNombre: u.primerNombre,
    fotoUrl: u.fotoUrl,
    zona: u.zona,
    paseosCompletados: u.paseosCompletados,
    metaEtiqueta: u.metaEtiqueta,
    calificacion: u.calificacion,
    distanciaEtiqueta: metros === null ? null : distancia(metros),
  };
}

export async function buscarCuidadores(
  fecha: Date,
  horaMin: number,
  duracionMin: number,
): Promise<Busqueda> {
  const dia = inicioDeDia(fecha).getTime();
  const indice = Math.round((dia - inicioDeDia(new Date()).getTime()) / DIA_MS);

  const conHuecos = USUARIOS.filter((u) => u.rol === 'cuidador')
    .map((u) => {
      const elDia = proyectar(u.id, duracionMin)[indice];

      // Lo que queda **desde** la hora pedida. Espejo de `huecoDesdeLaHora`:
      // el dueño ya decidió cuándo empieza, y lo que le falta saber es hasta
      // cuándo puede estirar el paseo.
      const desde = huecoDesdeLaHora(
        (elDia?.huecos ?? []).map((h) => ({ desdeMin: h.desdeMin, hastaMin: h.hastaMin })),
        horaMin,
        duracionMin,
      );

      return {
        usuario: u,
        huecos: desde ? [serializarHueco(new Date(dia), desde, true)] : [],
      };
    })
    .filter((c) => c.huecos.length > 0);

  return esperar({
    cuidadores: conHuecos.map((c) => ({
      ...serializarCuidadorPublico(c.usuario, null),
      huecos: c.huecos,
    })),
    busquedaEtiqueta: `${DIAS_LARGOS[diaSemanaDe(fecha)]} a las ${minutosAHora(horaMin)}`,
    vacioEtiqueta: `Ningún cuidador puede empezar a las ${minutosAHora(horaMin)} ese día. Prueba otra hora.`,
  });
}

/**
 * Las calificaciones con comentario que ha recibido un cuidador.
 *
 * Espejo de `calificacionesDeCuidador` del backend, que consulta la tabla
 * `ratings`. Aquí se recorren las solicitudes porque es donde el simulado
 * guarda la nota — y es lo mismo: una calificación cuelga de un paseo.
 */
function comentariosDeCuidador(cuidadorId: string): ComentarioCalificacion[] {
  return bd.solicitudes
    .filter(
      (sol) =>
        sol.cuidadorId === cuidadorId &&
        sol.calificacion !== undefined &&
        sol.calificacion.comentario !== null,
    )
    .sort(
      (a, b) =>
        b.calificacion!.creadoEn.getTime() - a.calificacion!.creadoEn.getTime(),
    )
    .map((sol) => ({
      id: `c-${sol.id}`,
      estrellas: sol.calificacion!.estrellas,
      estrellasEtiqueta: estrellasDibujadas(sol.calificacion!.estrellas),
      comentario: sol.calificacion!.comentario,
      // Firmadas. El anonimato sería ficticio con tan pocos paseos al mes, y
      // saber que se firma modera lo que se escribe.
      autorEtiqueta: usuario(sol.duenoId).primerNombre,
      cuandoEtiqueta: fechaHora(sol.calificacion!.creadoEn),
    }));
}

export async function obtenerCuidador(
  cuidadorId: string,
  duracionMin: number,
): Promise<PerfilCuidador> {
  const u = usuario(cuidadorId);
  if (u.rol !== 'cuidador') {
    throw new ErrorApi('No encontramos a este cuidador', 'noEncontrada', 404);
  }

  const suyo = bd.horarios.filter((h) => h.cuidadorId === cuidadorId);

  return esperar({
    cuidador: serializarCuidadorPublico(u, null),
    semana: DIAS_LARGOS.map((etiqueta, diaSemana) => ({
      diaSemana,
      etiqueta,
      tramos: suyo
        .filter((h) => h.diaSemana === diaSemana)
        .sort((a, b) => a.desdeMin - b.desdeMin)
        .map((h) => serializarTramo({ desdeMin: h.desdeMin, hastaMin: h.hastaMin })),
    })),
    dias: proyectar(cuidadorId, duracionMin),

    /**
     * Lo que han escrito de él, lo más nuevo primero.
     *
     * Se derivan de las solicitudes y no de una lista aparte, igual que el
     * servidor las deriva de `ratings`: así una calificación que se dé durante
     * la demostración aparece aquí sin tener que escribirla en dos sitios.
     *
     * Sólo las que llevan comentario: la nota y el total ya van en la cabecera
     * del perfil, y una lista de estrellas sin texto repetiría lo mismo.
     */
    calificaciones: comentariosDeCuidador(cuidadorId),
    calificacionesVacioEtiqueta:
      'Todavía nadie dejó un comentario sobre este cuidador',

    configurado: suyo.length > 0,
    vacioEtiqueta:
      suyo.length === 0
        ? 'Este cuidador todavía no publicó su horario'
        : 'No le queda nada libre esta semana para un paseo de esa duración',
  });
}

export async function subirFoto(base64: string): Promise<{ ruta: string }> {
  return esperar({ ruta: `data:image/jpeg;base64,${base64}` }, 200);
}

export async function obtenerTarifa(): Promise<Tarifa> {
  return esperar(TARIFA_MOCK, 60);
}

/** El precio de un paseo del adaptador, a partir de los ids de las mascotas. */
function calcularPagoMock(duracionMin: number, mascotaIds: readonly string[]): number {
  const mascotas = mascotasPorId(mascotaIds);
  return calcularPago(TARIFA_MOCK, duracionMin, mascotas);
}

export async function obtenerRecorrido(solicitudId: string): Promise<Recorrido> {
  const cruda = buscarSolicitud(solicitudId);
  const puntos = cruda.recorrido ?? [];

  let metros = 0;
  for (let i = 1; i < puntos.length; i += 1) {
    metros += distanciaEnMetros(puntos[i - 1]!, puntos[i]!);
  }

  const ultimo = puntos.at(-1) ?? null;

  return esperar(
    {
      puntos: puntos.map((p) => ({ lat: p.lat, lng: p.lng })),
      ultimo: ultimo ? { lat: ultimo.lat, lng: ultimo.lng } : null,
      metros,
      metrosEtiqueta: distancia(metros),
      ultimaSenalEtiqueta: ultimo ? haceCuanto(ultimo.medidoEn) : null,
      compartiendo: compartiendoMock(cruda),
    },
    120,
  );
}

/** Los mismos dos filtros del servidor: lo viejo y el temblor del GPS. */
export async function subirPosiciones(
  solicitudId: string,
  puntos: readonly LecturaGps[],
): Promise<{ guardados: number; recibidos: number }> {
  const cruda = buscarSolicitud(solicitudId);

  if (!compartiendoMock(cruda)) {
    throw new ErrorApi('Este paseo no está en curso', 'servidor', 409);
  }

  cruda.recorrido ??= [];
  const enOrden = [...puntos].sort((a, b) => a.medidoEn.getTime() - b.medidoEn.getTime());

  let referencia = cruda.recorrido.at(-1) ?? null;
  let guardados = 0;

  for (const punto of enOrden) {
    if (referencia && punto.medidoEn.getTime() <= referencia.medidoEn.getTime()) continue;
    if (
      referencia &&
      distanciaEnMetros(referencia, punto) < umbralDeMovimiento(punto.precision)
    ) {
      continue;
    }

    const fila = { lat: punto.lat, lng: punto.lng, medidoEn: punto.medidoEn };
    cruda.recorrido.push(fila);
    referencia = fila;
    guardados += 1;
  }

  return esperar({ guardados, recibidos: puntos.length }, 80);
}

// ── Notificaciones ──────────────────────────────────────────────────────────

export async function listarNotificaciones(): Promise<Notificacion[]> {
  return esperar(bd.notificaciones);
}

export async function marcarNotificacionLeida(id: string): Promise<void> {
  const n = bd.notificaciones.find((x) => x.id === id);
  if (n) n.leida = true;
  return esperar(undefined, 0);
}

export async function vaciarNotificaciones(): Promise<void> {
  bd.notificaciones = [];
  return esperar(undefined, 120);
}

export async function contarNoLeidas(): Promise<number> {
  return esperar(bd.notificaciones.filter((n) => !n.leida).length, 0);
}

// ── Chat ────────────────────────────────────────────────────────────────────

/**
 * Un hilo es un interés. Estas tres funciones comparten la misma lectura: qué
 * se puede hacer en él depende del estado de su solicitud.
 */
function estadoDelHilo(interes: InteresCrudo, rol: Rol) {
  const solicitud = buscarSolicitud(interes.solicitudId);

  const motivoCerrado =
    solicitud.estado === 'cancelada'
      ? 'Esta solicitud se canceló.'
      : solicitud.estado === 'finalizada'
        ? 'Este servicio ya terminó.'
        : solicitud.cuidadorId && solicitud.cuidadorId !== interes.cuidadorId
          ? 'Esta solicitud ya tiene otro cuidador.'
          : null;

  // Sólo en el hilo del cuidador elegido: si tres se ofrecieron hay tres hilos
  // y la solicitud tiene cuidador en los tres, así que preguntarle sólo al
  // estado le sacaría la tarjeta también a los dos descartados.
  const esElElegido = solicitud.cuidadorId === interes.cuidadorId;

  return {
    solicitud,
    puedeEscribir: motivoCerrado === null,
    motivoCerrado,
    puedeAceptar: rol === 'dueno' && solicitud.estado === 'publicada' && !solicitud.cuidadorId,
    entrega:
      esElElegido && entregaPendienteMock(solicitud)
        ? {
            codigo: rol === 'dueno' ? (solicitud.codigoEntrega ?? null) : null,
            intentosFallidos: solicitud.intentosEntrega ?? 0,
            agotado: codigoAgotadoMock(solicitud),
            puedeConfirmarDueno: rol === 'dueno' && codigoAgotadoMock(solicitud),
          }
        : null,
  };
}

function hiloDe(interes: InteresCrudo, usuarioId: string, rol: Rol): Conversacion {
  const { solicitud, ...opciones } = estadoDelHilo(interes, rol);
  const contraparteId = rol === 'dueno' ? interes.cuidadorId : solicitud.duenoId;
  return serializarConversacion(
    interes.id,
    serializarSolicitud(solicitud, { papel: rol }),
    usuario(contraparteId),
    bd.mensajes.filter((m) => m.interesId === interes.id),
    opciones,
  );
}

function buscarInteres(id: string): InteresCrudo {
  const interes = bd.intereses.find((i) => i.id === id);
  if (!interes) throw new ErrorApi('No encontramos esta conversación', 'noEncontrada', 404);
  return interes;
}

export async function listarConversaciones(
  usuarioId: string,
  rol: Rol,
): Promise<Conversacion[]> {
  const mios = bd.intereses.filter((i) =>
    rol === 'dueno'
      ? buscarSolicitud(i.solicitudId).duenoId === usuarioId
      : i.cuidadorId === usuarioId,
  );

  return esperar(mios.map((i) => hiloDe(i, usuarioId, rol)));
}

export async function obtenerConversacion(
  interesId: string,
  usuarioId: string,
  rol: Rol,
): Promise<Conversacion> {
  return esperar(hiloDe(buscarInteres(interesId), usuarioId, rol), 120);
}

export async function obtenerMensajes(interesId: string): Promise<Mensaje[]> {
  return esperar(
    bd.mensajes.filter((m) => m.interesId === interesId),
    120,
  );
}

export async function enviarMensaje(
  interesId: string,
  autorId: string,
  texto: string,
): Promise<Mensaje> {
  const limpio = texto.trim();
  if (!limpio) throw new ErrorApi('El mensaje está vacío', 'servidor', 422);

  const interes = buscarInteres(interesId);
  const { motivoCerrado, solicitud } = estadoDelHilo(interes, 'dueno');
  if (motivoCerrado) throw new ErrorApi(motivoCerrado, 'servidor', 403);

  const mensaje: Mensaje = {
    id: nuevoId('msg'),
    interesId,
    autorId,
    texto: limpio,
    horaEtiqueta: hora(new Date()),
  };

  bd.mensajes.push(mensaje);
  emitirLocal({ tipo: 'mensaje', solicitudId: solicitud.id });
  return esperar(mensaje, 90);
}

// ── Utilidades para la interfaz ─────────────────────────────────────────────

/** "Filtros aplicados · 4 solicitudes". */
export function toastFiltros(cuantas: number): string {
  return `Filtros aplicados · ${plural(cuantas, 'solicitud', 'solicitudes')}`;
}

