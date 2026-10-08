import {
  cuidadorPuedeAvanzar,
  duenoPuedeConfirmar,
  esTerminal,
  marcaFinDePaseo,
  puedeCancelar,
  siguienteEstado,
} from '../estados';
import {
  ErrorApi,
  type Conversacion,
  type DatosMascota,
  MENSAJE_INTERES,
  type DatosPerfil,
  type EstadoServicio,
  type Filtros,
  type Interesado,
  type Mascota,
  type Mensaje,
  type Notificacion,
  type Rol,
  type Sexo,
  type Solicitud,
  type Tamano,
  type Usuario,
} from '../tipos';
import {
  CREDENCIALES,
  INTERESES_CRUDOS,
  MASCOTAS,
  MENSAJES,
  NOTIFICACIONES,
  SOLICITUDES_CRUDAS,
  USUARIOS,
  serializarConversacion,
  serializarInteres,
  serializarSolicitud,
  type InteresCrudo,
  type SolicitudCruda,
} from './datos';
import {
  diaRelativo,
  fechaHora,
  hora,
  pagoMinimo,
  plural,
  radioEnMetros,
} from './formato';
import { dentroDelTramo, tramoDuracion } from '../../utiles/agenda';
import { distanciaEnMetros, origenDeBusqueda, type Punto } from '../../utiles/geo';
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
};

// Copias, no las constantes: las mutaciones no deben tocar el seed.
const bd: Almacen = {
  mascotas: MASCOTAS.map((m) => ({ ...m })),
  solicitudes: SOLICITUDES_CRUDAS.map((s) => ({ ...s, horas: { ...s.horas } })),
  intereses: INTERESES_CRUDOS.map((i) => ({ ...i })),
  notificaciones: NOTIFICACIONES.map((n) => ({ ...n })),
  mensajes: MENSAJES.map((m) => ({ ...m })),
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
    // `undefined` deja la guardada como está; `null` la borra.
    ...(datos.ubicacion === undefined ? {} : { ubicacion: datos.ubicacion }),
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
        }),
      ),
  );
}

/** Sólo las activas, para el inicio del dueño. */
export async function solicitudesActivas(duenoId: string): Promise<Solicitud[]> {
  const activas: EstadoServicio[] = ['publicada', 'aceptada', 'programada', 'proceso'];
  const propias = bd.solicitudes.filter(
    (s) => s.duenoId === duenoId && activas.includes(s.estado),
  );
  return esperar(
    propias.map((s) => serializarSolicitud(s, { interesados: contarIntereses(s.id) })),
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
      serializarSolicitud(solicitud, { conDistancia: true, metros }),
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
    }),
  );
}

export async function crearSolicitud(
  duenoId: string,
  datos: {
    mascotaIds: string[];
    fechaHora: Date;
    duracionMin: number;
    pagoBs: number;
    direccion: string;
    zona: string;
    lat: number;
    lng: number;
    notas: string;
  },
): Promise<{ solicitud: Solicitud; toast: string }> {
  if (datos.mascotaIds.length === 0) {
    throw new ErrorApi('Selecciona al menos una mascota', 'servidor', 422);
  }
  if (!datos.pagoBs || datos.pagoBs <= 0) {
    throw new ErrorApi('Indica cuánto ofreces por el paseo', 'servidor', 422);
  }

  contadorCodigo += 1;
  const cruda: SolicitudCruda = {
    id: nuevoId('s'),
    codigo: `#${contadorCodigo}`,
    duenoId,
    cuidadorId: null,
    mascotaIds: datos.mascotaIds,
    fechaHora: datos.fechaHora,
    duracionMin: datos.duracionMin,
    pagoBs: datos.pagoBs,
    direccion: datos.direccion,
    zona: datos.zona,
    lat: datos.lat,
    lng: datos.lng,
    notas: datos.notas,
    estado: 'publicada',
    awaitingConfirmation: false,
    metros: 0,
    horas: { publicada: fechaHora(new Date()) },
  };

  bd.solicitudes.unshift(cruda);

  return esperar({
    solicitud: serializarSolicitud(cruda),
    toast: 'Solicitud publicada · los cuidadores cercanos ya la ven',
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
 */
export async function avanzarEstado(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  const cruda = buscarSolicitud(solicitudId);
  const vista = serializarSolicitud(cruda);

  if (cruda.estado === 'finalizada') {
    throw new ErrorApi('El servicio ya está finalizado', 'servidor', 409);
  }
  if (!cuidadorPuedeAvanzar(vista)) {
    throw new ErrorApi('No puedes avanzar este servicio ahora', 'servidor', 409);
  }

  if (marcaFinDePaseo(vista)) {
    // El paseo terminó, el servicio no. Sólo el dueño lo cierra.
    cruda.awaitingConfirmation = true;

    bd.notificaciones.unshift({
      id: nuevoId('n'),
      tipo: 'confirmar',
      titulo: 'Confirma que el paseo terminó',
      cuerpo: `${usuario(cruda.cuidadorId!).primerNombre} marcó como finalizado el paseo. Confirma para cerrar el servicio.`,
      horaEtiqueta: 'Ahora',
      leida: false,
      solicitudId,
      accionEtiqueta: 'Confirmar',
    });

    return esperar({
      solicitud: serializarSolicitud(cruda, { interesados: contarIntereses(solicitudId) }),
      toast: 'Marcado como terminado · esperando confirmación del dueño',
    });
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

  return {
    solicitud,
    puedeEscribir: motivoCerrado === null,
    motivoCerrado,
    puedeAceptar: rol === 'dueno' && solicitud.estado === 'publicada' && !solicitud.cuidadorId,
  };
}

function hiloDe(interes: InteresCrudo, usuarioId: string, rol: Rol): Conversacion {
  const { solicitud, ...opciones } = estadoDelHilo(interes, rol);
  const contraparteId = rol === 'dueno' ? interes.cuidadorId : solicitud.duenoId;
  return serializarConversacion(
    interes.id,
    serializarSolicitud(solicitud),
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

