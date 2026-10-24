import { useEffect } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { api } from './client';
import { useSesion, useUsuario } from '../estado/sesion';
import { useToast } from '../estado/toast';
import {
  ErrorApi,
  type DatosMascota,
  type DatosPerfil,
  type DatosDevolucion,
  type Filtros,
  type LecturaGps,
  type Rol,
  type Sexo,
  type Tamano,
  type ViaPago,
} from './tipos';
import type { Punto } from '../utiles/geo';
import { HAY_TIEMPO_REAL_REMOTO, tiempoReal } from './tiempoReal';

/**
 * Acceso a datos del servidor.
 *
 * Cada mutación que el backend acompaña de un texto de toast lo lanza aquí
 * mismo: así ninguna pantalla tiene que acordarse de hacerlo, y el texto sale
 * siempre del servidor en vez de duplicarse en el cliente.
 */

export const claves = {
  mascotas: (duenoId: string) => ['mascotas', duenoId] as const,
  solicitudes: (usuarioId: string, rol: Rol, chip: string) =>
    ['solicitudes', usuarioId, rol, chip] as const,
  activas: (duenoId: string) => ['solicitudes', 'activas', duenoId] as const,
  cercanas: (cuidadorId: string, filtros: Filtros) =>
    ['solicitudes', 'cercanas', cuidadorId, filtros] as const,
  solicitud: (id: string) => ['solicitud', id] as const,
  interesados: (solicitudId: string) => ['interesados', solicitudId] as const,
  notificaciones: () => ['notificaciones'] as const,
  noLeidas: () => ['notificaciones', 'noLeidas'] as const,
  conversaciones: (usuarioId: string) => ['conversaciones', usuarioId] as const,
  conversacion: (interesId: string) => ['conversacion', interesId] as const,
  mensajes: (solicitudId: string) => ['mensajes', solicitudId] as const,
  recorrido: (solicitudId: string) => ['recorrido', solicitudId] as const,
  tarifa: () => ['tarifa'] as const,
  horario: (cuidadorId: string) => ['horario', cuidadorId] as const,
  // La duración entra en la clave: cambiarla cambia qué huecos caben, así que
  // son respuestas distintas y no la misma cacheada.
  cuidador: (id: string, duracionMin: number) => ['cuidador', id, duracionMin] as const,
  busqueda: (dia: string, hora: string, duracionMin: number) =>
    ['cuidadores', dia, hora, duracionMin] as const,
};

/**
 * Invalida todo lo que puede haber cambiado tras tocar una solicitud. Es
 * deliberadamente amplio: una transición de estado mueve la lista, el detalle,
 * la bandeja de notificaciones y el contador de la campana a la vez, y afinar
 * más sólo produce pantallas que se quedan atrás.
 */
function useInvalidarSolicitud() {
  const cliente = useQueryClient();
  return (solicitudId?: string) => {
    void cliente.invalidateQueries({ queryKey: ['solicitudes'] });
    void cliente.invalidateQueries({ queryKey: ['notificaciones'] });
    if (solicitudId) {
      void cliente.invalidateQueries({ queryKey: claves.solicitud(solicitudId) });
      void cliente.invalidateQueries({ queryKey: claves.interesados(solicitudId) });
    }
  };
}

// ── El cobro del servicio ───────────────────────────────────────────────────

/**
 * El cuidador abre el cobro y recibe lo que va dentro de su QR.
 *
 * Es una mutación y no una consulta aunque sólo lea: abrir el cobro **acuña el
 * testigo** en el servidor, así que tiene efecto. Como consulta, React Query
 * podría repetirla al volver a la pantalla y eso no es lo que se quiere decir.
 */
export function useAbrirCobro(solicitudId: string | undefined) {
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: () => api.abrirCobro(solicitudId!),
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos abrir el cobro', {
        tono: 'aviso',
      });
    },
  });
}

/** El dueño registra el pago: escaneando, con el respaldo o en efectivo. */
export function useRegistrarPago(solicitudId: string | undefined) {
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({ via, nonce }: { via: ViaPago; nonce?: string }) =>
      api.registrarPago(solicitudId!, via, nonce),
    onSuccess: ({ toast }) => {
      invalidar(solicitudId);
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos registrar el pago', {
        tono: 'aviso',
      });
    },
  });
}

// ── El horario del cuidador y la reserva dirigida ───────────────────────────

/** Su propia semana declarada. */
export function useHorario() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claves.horario(usuario.id),
    queryFn: () => api.obtenerHorario(usuario.id),
    enabled: usuario.rol === 'cuidador',
  });
}

/**
 * Guardar la semana entera.
 *
 * Invalida además los resultados del buscador: al cambiar su horario, lo que
 * cualquier dueño esté viendo de él dejó de ser cierto.
 */
export function useGuardarHorario() {
  const usuario = useUsuario();
  const cliente = useQueryClient();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (dias: { diaSemana: number; tramos: { desdeMin: number; hastaMin: number }[] }[]) =>
      api.guardarHorario(usuario.id, dias),
    onSuccess: ({ semana, toast }) => {
      cliente.setQueryData(claves.horario(usuario.id), semana);
      void cliente.invalidateQueries({ queryKey: ['cuidadores'] });
      void cliente.invalidateQueries({ queryKey: ['cuidador'] });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos guardar tu horario', {
        tono: 'aviso',
      });
    },
  });
}

/** Quién puede empezar un paseo ese día a esa hora. */
export function useBuscarCuidadores(
  fecha: Date,
  horaMin: number,
  duracionMin: number,
  opciones?: { enabled?: boolean },
) {
  // La clave va por día local y no por el instante: dos fechas del mismo día a
  // horas distintas son la misma búsqueda. La hora entra aparte, porque sí
  // cambia la respuesta.
  const dia =
    `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}` +
    `-${String(fecha.getDate()).padStart(2, '0')}`;

  return useQuery({
    queryKey: claves.busqueda(dia, String(horaMin), duracionMin),
    queryFn: () => api.buscarCuidadores(fecha, horaMin, duracionMin),
    enabled: opciones?.enabled ?? true,
  });
}

/** El perfil de un cuidador con su semana y sus huecos. */
export function useCuidador(id: string | undefined, duracionMin: number) {
  return useQuery({
    queryKey: claves.cuidador(id ?? '', duracionMin),
    queryFn: () => api.obtenerCuidador(id!, duracionMin),
    enabled: Boolean(id),
  });
}

/**
 * El cuidador responde a un pedido directo.
 *
 * Una mutación para el sí y para el no, igual que la ruta: lo que cambia es el
 * destino, no el permiso ni el estado de partida.
 */
export function useResponderPropuesta(solicitudId: string | undefined) {
  const invalidar = useInvalidarSolicitud();
  const cliente = useQueryClient();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({ acepta, motivo }: { acepta: boolean; motivo?: string }) =>
      api.responderPropuesta(solicitudId!, acepta, motivo),
    onSuccess: ({ toast }) => {
      invalidar(solicitudId);
      // Al responder, el hueco se libera o se confirma: lo que el buscador
      // tenga cacheado de este cuidador ya no vale.
      void cliente.invalidateQueries({ queryKey: ['cuidadores'] });
      void cliente.invalidateQueries({ queryKey: ['cuidador'] });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos enviar tu respuesta', {
        tono: 'aviso',
      });
    },
  });
}

/**
 * Guardar el perfil.
 *
 * Además de la petición, refresca la sesión: el nombre, la foto y la zona se
 * leen de ahí en media app, así que sin esto el usuario guardaría sus cambios
 * y los seguiría viendo viejos hasta volver a entrar.
 */
export function useActualizarPerfil() {
  const { usuario, refrescar } = useSesion();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (datos: DatosPerfil) => api.actualizarPerfil(usuario!.id, datos),
    onSuccess: async ({ usuario: nuevo, toast }) => {
      await refrescar(nuevo);
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos guardar tu perfil', {
        tono: 'aviso',
      });
    },
  });
}

/**
 * Cambiar la contraseña.
 *
 * No refresca la sesión: el token lleva el id del usuario, no su clave, así
 * que sigue valiendo y no hay que volver a entrar.
 */
export function useCambiarClave() {
  const usuario = useUsuario();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({ actual, nueva }: { actual: string; nueva: string }) =>
      api.cambiarClave(usuario.id, actual, nueva),
    onSuccess: ({ toast }) => mostrar(toast),
    onError: (error) => {
      mostrar(
        error instanceof ErrorApi ? error.message : 'No pudimos cambiar tu contraseña',
        { tono: 'aviso' },
      );
    },
  });
}

// ── Mascotas ────────────────────────────────────────────────────────────────

export function useMascotas() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claves.mascotas(usuario.id),
    queryFn: () => api.listarMascotas(usuario.id),
  });
}

export function useCrearMascota() {
  const usuario = useUsuario();
  const cliente = useQueryClient();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (datos: {
      nombre: string;
      raza: string;
      edad: string;
      sexo: Sexo;
      tamano: Tamano;
      peso: string;
      notas: string;
      fotoUrl?: string | null;
    }) => api.crearMascota(usuario.id, datos),
    onSuccess: ({ toast }) => {
      void cliente.invalidateQueries({ queryKey: claves.mascotas(usuario.id) });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos guardar la mascota', {
        tono: 'aviso',
      });
    },
  });
}

export function useActualizarMascota() {
  const usuario = useUsuario();
  const cliente = useQueryClient();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({ id, datos }: { id: string; datos: DatosMascota }) =>
      api.actualizarMascota(id, datos),
    onSuccess: ({ toast }) => {
      void cliente.invalidateQueries({ queryKey: claves.mascotas(usuario.id) });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos guardar los cambios', {
        tono: 'aviso',
      });
    },
  });
}

// ── Solicitudes ─────────────────────────────────────────────────────────────

export function useSolicitudes(chipEstado: string) {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claves.solicitudes(usuario.id, usuario.rol, chipEstado),
    queryFn: () => api.listarSolicitudes(usuario.id, usuario.rol, chipEstado),
  });
}

export function useSolicitudesActivas() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claves.activas(usuario.id),
    queryFn: () => api.solicitudesActivas(usuario.id),
  });
}

/**
 * Solicitudes cerca del cuidador. **Es la consulta geoespacial.**
 *
 * El punto entra en la clave de caché redondeado a tres decimales — unos 100 m.
 * Sin redondear, cada micro-deriva del GPS produce una clave nueva y la
 * consulta se relanza sola cada pocos segundos aunque el cuidador esté quieto.
 */
export function useSolicitudesCercanas(filtros: Filtros, punto: Punto | null) {
  const usuario = useUsuario();
  const puntoRedondeado = punto
    ? { lat: Number(punto.lat.toFixed(3)), lng: Number(punto.lng.toFixed(3)) }
    : null;

  return useQuery({
    queryKey: [...claves.cercanas(usuario.id, filtros), puntoRedondeado],
    queryFn: () => api.solicitudesCercanas(usuario.id, filtros, punto),
    // Los filtros cambian de golpe al aplicar el sheet: conservar el resultado
    // anterior mientras llega el nuevo evita que la lista parpadee a vacío.
    placeholderData: (anterior) => anterior,
  });
}

export function useSolicitud(id: string | undefined, opciones?: { enabled?: boolean }) {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claves.solicitud(id ?? ''),
    queryFn: () => api.obtenerSolicitud(id!, usuario.rol, usuario.id),
    enabled: Boolean(id) && (opciones?.enabled ?? true),
  });
}

export function useCrearSolicitud() {
  const usuario = useUsuario();
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (datos: Parameters<typeof api.crearSolicitud>[1]) =>
      api.crearSolicitud(usuario.id, datos),
    onSuccess: ({ toast }) => {
      invalidar();
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos publicar la solicitud', {
        tono: 'aviso',
      });
    },
  });
}

// ── Intereses ───────────────────────────────────────────────────────────────

export function useInteresados(solicitudId: string | undefined) {
  return useQuery({
    queryKey: claves.interesados(solicitudId ?? ''),
    queryFn: () => api.listarInteresados(solicitudId!),
    enabled: Boolean(solicitudId),
  });
}

/**
 * El cuidador se ofrece a una solicitud.
 *
 * Manda su posición porque la distancia que ve el dueño en la lista de
 * interesados se congela en ese momento: le importa dónde estaba el cuidador
 * cuando dijo que sí, no dónde esté tres horas después.
 */
export function useManifestarInteres(punto: Punto | null = null) {
  const usuario = useUsuario();
  const cliente = useQueryClient();
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({ solicitudId, mensaje }: { solicitudId: string; mensaje: string }) =>
      api.manifestarInteres(solicitudId, usuario.id, mensaje, punto),
    onSuccess: ({ toast }, { solicitudId }) => {
      invalidar(solicitudId);
      // Ofrecerse abre un hilo: la lista de conversaciones cambia.
      void cliente.invalidateQueries({ queryKey: ['conversaciones'] });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(
        error instanceof ErrorApi ? error.message : 'No pudimos enviar tu interés',
        { tono: error instanceof ErrorApi && error.clave === 'yaTomada' ? 'error' : 'aviso' },
      );
    },
  });
}

export function useAceptarInteresado() {
  const cliente = useQueryClient();
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({ solicitudId, interesId }: { solicitudId: string; interesId: string }) =>
      api.aceptarInteresado(solicitudId, interesId),
    onSuccess: ({ toast }, { solicitudId }) => {
      invalidar(solicitudId);
      // Aceptar cierra los hilos de los demás interesados y abre el del
      // elegido: la lista de conversaciones y la del hilo abierto cambian las
      // dos, y ninguna se entera por su cuenta.
      void cliente.invalidateQueries({ queryKey: ['conversaciones'] });
      void cliente.invalidateQueries({ queryKey: ['conversacion'] });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos aceptar al cuidador', {
        tono: 'error',
      });
    },
  });
}

// ── Transiciones de estado ──────────────────────────────────────────────────

export function useAvanzarEstado() {
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (solicitudId: string) => api.avanzarEstado(solicitudId),
    onSuccess: ({ toast }, solicitudId) => {
      invalidar(solicitudId);
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos actualizar el estado', {
        tono: 'aviso',
      });
    },
  });
}

/**
 * El código del dueño: el único camino a `proceso`.
 *
 * Invalida también las conversaciones, porque la tarjeta del traspaso vive en
 * las dos pantallas. Sin esto, el cuidador arranca el paseo desde el chat y la
 * tarjeta se queda ahí pidiéndole un código que ya gastó.
 */
export function useEntregarConCodigo() {
  const cliente = useQueryClient();
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({ solicitudId, codigo }: { solicitudId: string; codigo: string }) =>
      api.entregarConCodigo(solicitudId, codigo),
    onSuccess: ({ toast }, { solicitudId }) => {
      invalidar(solicitudId);
      void cliente.invalidateQueries({ queryKey: ['conversacion'] });
      void cliente.invalidateQueries({ queryKey: ['conversaciones'] });
      mostrar(toast);
    },
    onError: (error) => {
      // El mensaje del servidor es el que importa: lleva los intentos que
      // quedan, y "No pudimos empezar el paseo" no dice nada de eso.
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos empezar el paseo', {
        tono: 'error',
      });
    },
  });
}

/**
 * Registrar la devolución del perro.
 *
 * Invalida también las conversaciones porque el estado del servicio se pinta en
 * la cabecera del chat, y la devolución lo cambia.
 */
export function useRegistrarDevolucion() {
  const cliente = useQueryClient();
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({
      solicitudId,
      datos,
    }: {
      solicitudId: string;
      datos: DatosDevolucion;
    }) => api.registrarDevolucion(solicitudId, datos),
    onSuccess: ({ toast }, { solicitudId }) => {
      invalidar(solicitudId);
      void cliente.invalidateQueries({ queryKey: ['conversacion'] });
      void cliente.invalidateQueries({ queryKey: ['conversaciones'] });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(
        error instanceof ErrorApi ? error.message : 'No pudimos registrar la devolución',
        { tono: 'aviso' },
      );
    },
  });
}

/** El respaldo del dueño, cuando el código ya se agotó. */
export function useConfirmarEntrega() {
  const cliente = useQueryClient();
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (solicitudId: string) => api.confirmarEntrega(solicitudId),
    onSuccess: ({ toast }, solicitudId) => {
      invalidar(solicitudId);
      void cliente.invalidateQueries({ queryKey: ['conversacion'] });
      void cliente.invalidateQueries({ queryKey: ['conversaciones'] });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos confirmar la entrega', {
        tono: 'aviso',
      });
    },
  });
}

/** El único camino a `finalizada`, y sólo el dueño puede recorrerlo. */
export function useConfirmarFinalizacion() {
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (solicitudId: string) => api.confirmarFinalizacion(solicitudId),
    onSuccess: ({ toast }, solicitudId) => {
      invalidar(solicitudId);
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos cerrar el servicio', {
        tono: 'aviso',
      });
    },
  });
}

/**
 * El dueño califica al cuidador.
 *
 * Invalida lo mismo que cualquier otra mutación de la solicitud, **y además la
 * ficha del cuidador**: su promedio acaba de cambiar, y si no se invalida, la
 * pantalla de su perfil seguiría mostrando la nota de antes hasta que caducara
 * la caché. Es el único sitio de la app donde una acción sobre una solicitud
 * mueve datos de un usuario.
 */
export function useCalificar(solicitudId: string | undefined) {
  const invalidar = useInvalidarSolicitud();
  const cliente = useQueryClient();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: ({ estrellas, comentario }: { estrellas: number; comentario?: string }) =>
      api.calificar(solicitudId!, estrellas, comentario),
    onSuccess: ({ toast }) => {
      invalidar(solicitudId);
      // Sin duración en la clave: la nota es la misma para cualquier duración
      // buscada, así que se tiran todas las variantes de la ficha.
      void cliente.invalidateQueries({ queryKey: ['cuidador'] });
      void cliente.invalidateQueries({ queryKey: ['cuidadores'] });
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos guardar tu calificación', {
        tono: 'aviso',
      });
    },
  });
}

export function useCancelarSolicitud() {
  const invalidar = useInvalidarSolicitud();
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (solicitudId: string) => api.cancelarSolicitud(solicitudId),
    onSuccess: ({ toast }, solicitudId) => {
      invalidar(solicitudId);
      mostrar(toast);
    },
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos cancelar el servicio', {
        tono: 'aviso',
      });
    },
  });
}

// ── Notificaciones ──────────────────────────────────────────────────────────

export function useNotificaciones() {
  return useQuery({
    queryKey: claves.notificaciones(),
    queryFn: () => api.listarNotificaciones(),
  });
}

export function useNoLeidas() {
  const { usuario } = useSesion();
  return useQuery({
    queryKey: claves.noLeidas(),
    queryFn: () => api.contarNoLeidas(),
    enabled: Boolean(usuario),
  });
}

export function useVaciarNotificaciones() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: () => api.vaciarNotificaciones(),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['notificaciones'] });
    },
  });
}

// ── Chat ────────────────────────────────────────────────────────────────────

export function useConversaciones() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claves.conversaciones(usuario.id),
    queryFn: () => api.listarConversaciones(usuario.id, usuario.rol),
  });
}

export function useConversacion(solicitudId: string | undefined) {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claves.conversacion(solicitudId ?? ''),
    queryFn: () => api.obtenerConversacion(solicitudId!, usuario.id, usuario.rol),
    enabled: Boolean(solicitudId),
  });
}

export function useMensajes(solicitudId: string | undefined) {
  useSuscripcionTiempoReal(solicitudId);

  return useQuery({
    queryKey: claves.mensajes(solicitudId ?? ''),
    queryFn: () => api.obtenerMensajes(solicitudId!),
    enabled: Boolean(solicitudId),
    // Con el socket conectado, el servidor empuja y no hace falta sondear. Sin
    // él, el transporte local sólo ve lo que hace este mismo dispositivo, así
    // que se deja un refresco lento de red de seguridad.
    refetchInterval: HAY_TIEMPO_REAL_REMOTO ? false : 8000,
  });
}

/**
 * Sube una foto y devuelve su ruta.
 *
 * Sin toast de éxito: subir es un paso intermedio de otra acción —registrar la
 * devolución, guardar una mascota—, y un aviso de "foto subida" sobre el aviso
 * de la acción de verdad serían dos carteles para un solo gesto.
 */
export function useSubirFoto() {
  const { mostrar } = useToast();

  return useMutation({
    mutationFn: (base64: string) => api.subirFoto(base64),
    onError: (error) => {
      mostrar(error instanceof ErrorApi ? error.message : 'No pudimos subir la foto', {
        tono: 'error',
      });
    },
  });
}

/**
 * Los parámetros de la tarifa.
 *
 * Se cachean largo y no se refrescan solos: una tarifa cambia cuando alguien la
 * cambia en el servidor, no cada pocos minutos. Pedirla en cada montaje de la
 * pantalla de publicar sería una petición por nada.
 *
 * `staleTime` infinito y no `gcTime`: si la app se reinicia se vuelve a pedir,
 * que es lo correcto — así una tarifa nueva entra en el siguiente arranque sin
 * necesidad de publicar una versión en la tienda.
 */
export function useTarifa() {
  return useQuery({
    queryKey: claves.tarifa(),
    queryFn: () => api.obtenerTarifa(),
    staleTime: Infinity,
  });
}

/**
 * El recorrido del paseo, con su propia suscripción al tiempo real.
 *
 * Se suscribe aquí y no en la pantalla porque el recorrido cambia cada pocos
 * segundos mientras el paseo está en curso, y es el único dato de la app con
 * ese ritmo: dejarlo al refresco general lo mostraría con minutos de retraso.
 *
 * El sondeo de respaldo sólo existe sin socket. Con el socket conectado el
 * servidor empuja `posicion` y sondear sería preguntar por nada.
 */
export function useRecorrido(solicitudId: string | undefined, habilitada = true) {
  const cliente = useQueryClient();

  useEffect(() => {
    if (!solicitudId || !habilitada) return;

    return tiempoReal.suscribir((evento) => {
      if (evento.tipo === 'posicion' && evento.solicitudId === solicitudId) {
        void cliente.invalidateQueries({ queryKey: claves.recorrido(solicitudId) });
      }
    });
  }, [cliente, solicitudId, habilitada]);

  return useQuery({
    queryKey: claves.recorrido(solicitudId ?? ''),
    queryFn: () => api.obtenerRecorrido(solicitudId!),
    enabled: Boolean(solicitudId) && habilitada,
    refetchInterval: HAY_TIEMPO_REAL_REMOTO ? false : 10_000,
  });
}

/**
 * Sube un lote de lecturas del GPS.
 *
 * **Sin toast, ni de éxito ni de error.** Corre en segundo plano cada medio
 * minuto mientras el cuidador pasea: un aviso por lote sería un cartel cada
 * treinta segundos, y uno por fallo convertiría un túnel sin cobertura en una
 * ráfaga de errores sobre algo que el usuario no puede arreglar. Quien decide
 * qué hacer con el fallo es quien llama — normalmente, guardar el lote y
 * reintentarlo con el siguiente.
 */
export function useSubirPosiciones() {
  const cliente = useQueryClient();

  return useMutation({
    mutationFn: ({
      solicitudId,
      puntos,
    }: {
      solicitudId: string;
      puntos: readonly LecturaGps[];
    }) => api.subirPosiciones(solicitudId, puntos),
    onSuccess: ({ guardados }, { solicitudId }) => {
      // Sólo si entró algo: un lote que el servidor descartó entero —cuidador
      // parado— no cambió el recorrido, y recargarlo sería pedir lo mismo.
      if (guardados > 0) {
        void cliente.invalidateQueries({ queryKey: claves.recorrido(solicitudId) });
      }
    },
  });
}

/**
 * Invalida lo que corresponda cuando llega un evento de tiempo real.
 *
 * Se suscribe una vez por pantalla de chat y filtra por solicitud: sin el
 * filtro, un mensaje de otra conversación recargaría ésta sin motivo.
 */
function useSuscripcionTiempoReal(solicitudId: string | undefined) {
  const cliente = useQueryClient();

  useEffect(() => {
    if (!solicitudId) return;

    return tiempoReal.suscribir((evento) => {
      if (evento.tipo === 'mensaje' && evento.solicitudId === solicitudId) {
        void cliente.invalidateQueries({ queryKey: claves.mensajes(solicitudId) });
        void cliente.invalidateQueries({ queryKey: ['conversaciones'] });
      }
      if (evento.tipo === 'notificacion') {
        void cliente.invalidateQueries({ queryKey: ['notificaciones'] });
      }
      if (evento.tipo === 'solicitud') {
        void cliente.invalidateQueries({ queryKey: ['solicitudes'] });
        void cliente.invalidateQueries({ queryKey: claves.solicitud(evento.solicitudId) });
      }
    });
  }, [cliente, solicitudId]);
}

export function useEnviarMensaje(solicitudId: string) {
  const usuario = useUsuario();
  const cliente = useQueryClient();

  return useMutation({
    mutationFn: (texto: string) => api.enviarMensaje(solicitudId, usuario.id, texto),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: claves.mensajes(solicitudId) });
      void cliente.invalidateQueries({ queryKey: ['conversaciones'] });
    },
  });
}

export type { UseQueryOptions };
