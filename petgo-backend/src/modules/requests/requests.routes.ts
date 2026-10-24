import { Router } from 'express';
import { asincrono } from '../../lib/errores.js';
import { exigirSesion, sesionDe } from '../../middleware/auth.js';
import { consultaDe, paramDe, validar } from '../../middleware/validar.js';
import {
  calificacionSchema,
  codigoEntregaSchema,
  devolucionSchema,
  crearSolicitudSchema,
  filtrosCercanasSchema,
  idSolicitudSchema,
  listaSolicitudesSchema,
  pagoSchema,
  respuestaPropuestaSchema,
  type CodigoEntrega,
  type DatosCalificacion,
  type DatosDevolucionEntrada,
  type CrearSolicitud,
  type DatosPago,
  type FiltroLista,
  type FiltrosCercanas,
  type RespuestaPropuesta,
} from './requests.schemas.js';
import * as servicio from './requests.service.js';

/**
 * Rutas de solicitudes.
 *
 * Todas exigen sesión. La autorización fina — quién puede avanzar, quién puede
 * cerrar — no está aquí: la resuelve `domain/status.ts` contra la fila, porque
 * depende de si el usuario es el dueño o el cuidador *de esa solicitud*, no de
 * su rol en abstracto.
 */
export const rutasSolicitudes = Router();

rutasSolicitudes.use(exigirSesion);

/** Mis solicitudes (dueño) o mis servicios (cuidador), filtrables por estado. */
rutasSolicitudes.get(
  '/',
  validar(listaSolicitudesSchema, 'query'),
  asincrono(async (req, res) => {
    const { usuarioId, rol } = sesionDe(req);
    const { estado } = consultaDe<FiltroLista>(req);
    res.json(await servicio.listarDelUsuario(usuarioId, rol, estado));
  }),
);

/** Las que siguen vivas, para el inicio del dueño. */
rutasSolicitudes.get(
  '/activas',
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    res.json(await servicio.activasDelDueno(usuarioId));
  }),
);

/**
 * Solicitudes cerca del cuidador. La consulta geoespacial.
 *
 * Va antes que `/:id` a propósito: si estuviera después, Express tomaría
 * "cercanas" como un id y devolvería un 400 de validación.
 */
rutasSolicitudes.get(
  '/cercanas',
  validar(filtrosCercanasSchema, 'query'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const filtros = consultaDe<FiltrosCercanas>(req);
    res.json(await servicio.cercanas(usuarioId, filtros));
  }),
);

rutasSolicitudes.post(
  '/',
  validar(crearSolicitudSchema),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const resultado = await servicio.crear(usuarioId, req.body as CrearSolicitud);
    res.status(201).json(resultado);
  }),
);

rutasSolicitudes.get(
  '/:id',
  validar(idSolicitudSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    res.json(await servicio.obtener(paramDe(req, 'id'), usuarioId));
  }),
);

/** El cuidador avanza el estado, o marca el fin del paseo si está en `proceso`. */
rutasSolicitudes.post(
  '/:id/advance',
  validar(idSolicitudSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    res.json(await servicio.avanzarEstado(paramDe(req, 'id'), usuarioId));
  }),
);

/**
 * El único camino a `proceso`: el código de cuatro dígitos del dueño.
 *
 * Es el primer traspaso del perro. El cuidador ya no puede declararlo solo.
 */
rutasSolicitudes.post(
  '/:id/handover',
  validar(idSolicitudSchema, 'params'),
  validar(codigoEntregaSchema, 'body'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const { codigo } = req.body as CodigoEntrega;
    res.json(await servicio.entregarConCodigo(paramDe(req, 'id'), usuarioId, codigo));
  }),
);

/** El respaldo del dueño, sólo cuando el código ya se agotó. */
rutasSolicitudes.post(
  '/:id/handover/confirm',
  validar(idSolicitudSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    res.json(await servicio.confirmarEntrega(paramDe(req, 'id'), usuarioId));
  }),
);

/**
 * La devolución del perro: el final del paseo, con prueba.
 *
 * Reemplaza al viejo "marcar como terminado", que era un toque sin constancia
 * de nada. No cierra el servicio — eso sigue siendo del dueño.
 */
rutasSolicitudes.post(
  '/:id/return',
  validar(idSolicitudSchema, 'params'),
  validar(devolucionSchema, 'body'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const datos = req.body as DatosDevolucionEntrada;
    res.json(await servicio.registrarDevolucion(paramDe(req, 'id'), usuarioId, datos));
  }),
);

/**
 * La respuesta del cuidador a un pedido directo: una ruta para el sí y el no.
 *
 * `{ acepta: true }` lleva a `aceptada` y crea el código de entrega;
 * `{ acepta: false, motivo? }` lleva a `cancelada` sin republicar la solicitud,
 * porque el dueño eligió a este cuidador a propósito.
 */
rutasSolicitudes.post(
  '/:id/proposal',
  validar(idSolicitudSchema, 'params'),
  validar(respuestaPropuestaSchema, 'body'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const respuesta = req.body as RespuestaPropuesta;
    res.json(await servicio.responderPropuesta(paramDe(req, 'id'), usuarioId, respuesta));
  }),
);

/**
 * El cobro simulado por QR: el cuidador abre y recibe su carga.
 *
 * Devuelve un `petgo-sim://…` con el monto dentro, que ninguna app bancaria
 * sabe interpretar. Es la garantía estructural de que nadie confunda esto con
 * un cobro real.
 */
rutasSolicitudes.post(
  '/:id/charge',
  validar(idSolicitudSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    res.json(await servicio.abrirCobro(paramDe(req, 'id'), usuarioId));
  }),
);

/** Y el dueño registra el pago, por escaneo, por el respaldo o en efectivo. */
rutasSolicitudes.post(
  '/:id/payment',
  validar(idSolicitudSchema, 'params'),
  validar(pagoSchema, 'body'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const datos = req.body as DatosPago;
    res.json(await servicio.registrarPago(paramDe(req, 'id'), usuarioId, datos));
  }),
);

/** El único camino a `finalizada`, y sólo el dueño puede recorrerlo. */
rutasSolicitudes.post(
  '/:id/confirm',
  validar(idSolicitudSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    res.json(await servicio.confirmarFinalizacion(paramDe(req, 'id'), usuarioId));
  }),
);

/**
 * El dueño califica al cuidador, con el servicio ya cerrado.
 *
 * Va después de `/confirm` porque ése es su orden en el tiempo: no se puede
 * calificar lo que todavía no terminó. Es opcional y no bloquea nada — lo único
 * que hace es que la tarjeta deje de aparecer en el detalle.
 */
rutasSolicitudes.post(
  '/:id/rating',
  validar(idSolicitudSchema, 'params'),
  validar(calificacionSchema, 'body'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const datos = req.body as DatosCalificacion;
    res.status(201).json(await servicio.calificar(paramDe(req, 'id'), usuarioId, datos));
  }),
);

rutasSolicitudes.post(
  '/:id/cancel',
  validar(idSolicitudSchema, 'params'),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    res.json(await servicio.cancelar(paramDe(req, 'id'), usuarioId));
  }),
);
