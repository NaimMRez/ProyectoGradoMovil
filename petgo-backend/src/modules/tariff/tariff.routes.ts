import { Router } from 'express';
import { asincrono } from '../../lib/errores.js';
import { exigirSesion } from '../../middleware/auth.js';
import { serializarTarifa } from '../../domain/tarifa.js';

/**
 * La tarifa del paseo.
 *
 * Una sola ruta de lectura, para que la app pueda mover el precio mientras se
 * arrastra la barra de duración sin pedir nada por cada arrastre.
 *
 * **Va montada en `/api/tariff` y no en `/api/requests/tariff`** por una razón
 * concreta: ahí chocaría con `GET /requests/:id`, que valida el parámetro como
 * uuid — la palabra "tariff" no lo es, así que la petición moriría en un 400 en
 * vez de llegar aquí.
 *
 * Devuelve los parámetros y no una tabla de precios ya calculada, por lo mismo
 * que los chips de filtro se traducen en el servidor: cambiar la tarifa no debe
 * obligar a publicar una versión nueva de la app en la tienda.
 */
export const rutasTarifa = Router();

rutasTarifa.use(exigirSesion);

rutasTarifa.get(
  '/',
  asincrono(async (_req, res) => {
    res.json(serializarTarifa());
  }),
);
