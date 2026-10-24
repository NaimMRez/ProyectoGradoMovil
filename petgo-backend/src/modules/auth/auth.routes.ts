import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Rol } from '../../generated/prisma/enums.js';
import { reputacionDe } from '../../domain/reputacion.js';
import { prisma } from '../../lib/prisma.js';
import { fotoSubidaSchema } from '../../lib/archivos.js';
import { asincrono, errorConflicto, errorNoAutenticado } from '../../lib/errores.js';
import { metaUsuario, primerNombre, rolEtiqueta } from '../../lib/texto.js';
import { exigirSesion, firmarToken, sesionDe } from '../../middleware/auth.js';
import { validar } from '../../middleware/validar.js';

/**
 * Autenticación.
 *
 * **El rol se elige en el registro y no cambia.** Determina toda la navegación
 * posterior de la app, así que no hay endpoint para cambiarlo: si alguien
 * necesita el otro rol, crea otra cuenta. Es una decisión del cliente y
 * simplifica todo lo demás — un usuario no puede ser dueño y cuidador de la
 * misma solicitud.
 */
export const rutasAuth = Router();

/** Coste de bcrypt. 12 es lento a propósito: es lo que hace caro el ataque. */
const RONDAS = 12;

type UsuarioFila = {
  id: string;
  nombre: string;
  correo: string;
  telefono: string;
  rol: Rol;
  zona: string;
  fotoUrl: string | null;
  paseosCompletados: number | null;
  calificacionSuma: number;
  calificacionConteo: number;
};

/** El usuario tal como lo consume la app, con sus etiquetas ya redactadas. */
function serializarUsuario(u: UsuarioFila) {
  return {
    id: u.id,
    nombre: u.nombre,
    primerNombre: primerNombre(u.nombre),
    correo: u.correo,
    telefono: u.telefono,
    rol: u.rol,
    zona: u.zona,
    fotoUrl: u.fotoUrl,
    paseosCompletados: u.paseosCompletados,
    metaEtiqueta: metaUsuario(u.nombre, u.rol, u.paseosCompletados),
    rolEtiqueta: rolEtiqueta(u.rol),

    /**
     * La nota del cuidador, o `null` en los dueños.
     *
     * Va aquí dentro y no en `metaEtiqueta` porque son dos datos distintos:
     * aquélla dice cuántos paseos lleva y esto qué tal los hizo. Pegarlos en
     * una sola línea —"Cuidador · 34 paseos · 4,8"— daría un texto que nadie
     * lee entero en una tarjeta de lista.
     *
     * Nulo en los dueños y no un bloque con ceros: con ceros diría que tienen
     * cero estrellas, cuando lo que pasa es que la pregunta no les aplica.
     */
    calificacion: reputacionDe(u),
  };
}

/**
 * Lo que se le manda a uno mismo: lo público más su ubicación guardada.
 *
 * Son dos listas y no una porque el serializador público lo consume también la
 * contraparte. Con las coordenadas dentro, cualquier cuidador recibiría el
 * domicilio del dueño con sólo abrir una solicitud.
 */
const CAMPOS_PROPIOS = {
  id: true,
  nombre: true,
  correo: true,
  telefono: true,
  rol: true,
  zona: true,
  fotoUrl: true,
  paseosCompletados: true,
  calificacionSuma: true,
  calificacionConteo: true,
  lat: true,
  lng: true,
  direccion: true,
  autorizadoNombre: true,
  autorizadoTelefono: true,
  autorizadoRelacion: true,
} as const;

const CAMPOS_PUBLICOS = {
  id: true,
  nombre: true,
  correo: true,
  telefono: true,
  rol: true,
  zona: true,
  fotoUrl: true,
  paseosCompletados: true,
  // Los dos contadores de la nota. Van en las dos listas: el cuidador ve la
  // suya en su perfil y el dueño la de quien le pasea el perro.
  calificacionSuma: true,
  calificacionConteo: true,
} as const;

/**
 * El correo, con un mensaje propio para el caso que más confunde.
 *
 * `z.email()` sólo admite ASCII antes de la arroba, así que rechaza `dueño@`,
 * `josé@` o `maría@`. Y hace bien: **Gmail y los demás no admiten ñ ni tildes
 * en una dirección**, así que esos correos no existen ni podrían existir. Pero
 * decirle "no es válido" a alguien que acaba de escribir su propio nombre con
 * ñ no le dice qué corregir, y en una app enteramente en español boliviano ese
 * error lo comete cualquiera una vez.
 *
 * El orden importa: primero se mira si hay caracteres no ingleses, porque si
 * los hay ésa es la causa y el formato ya no aporta nada.
 */
const correoSchema = z
  .string()
  .trim()
  .toLowerCase()
  .superRefine((valor, ctx) => {
    if (/[^\x00-\x7F]/.test(valor)) {
      ctx.addIssue({
        code: 'custom',
        message: 'El correo no puede llevar ñ ni tildes. Escribe "dueno" en vez de "dueño".',
      });
      return;
    }
    if (!z.email().safeParse(valor).success) {
      ctx.addIssue({ code: 'custom', message: 'Ingresa un correo electrónico válido' });
    }
  });

export type UsuarioPropio = UsuarioFila & {
  lat: number | null;
  lng: number | null;
  direccion: string | null;
  autorizadoNombre: string | null;
  autorizadoTelefono: string | null;
  autorizadoRelacion: string | null;
};

/** Uno mismo, con su ubicación guardada. Nunca para la contraparte. */
function serializarMiUsuario(u: UsuarioPropio) {
  return {
    ...serializarUsuario(u),
    // Un objeto y no tres campos sueltos: o están los tres o no hay ubicación,
    // y así la app no tiene que comprobar nulos por separado.
    ubicacion:
      u.lat != null && u.lng != null
        ? { lat: u.lat, lng: u.lng, direccion: u.direccion ?? '' }
        : null,
    // Igual: o hay contacto de respaldo o no hay. El nombre es el que decide —
    // sin nombre no se puede buscar a nadie, aunque haya teléfono.
    autorizado: u.autorizadoNombre
      ? {
          nombre: u.autorizadoNombre,
          telefono: u.autorizadoTelefono ?? '',
          relacion: u.autorizadoRelacion ?? '',
        }
      : null,
  };
}

/**
 * El contacto de respaldo. `null` lo borra; omitirlo lo deja como está.
 *
 * El teléfono es obligatorio si se pone contacto: un nombre sin número no le
 * sirve de nada al cuidador que llega y no encuentra a nadie.
 */
const autorizadoSchema = z
  .object({
    nombre: z.string().trim().min(2, 'Indica el nombre de la persona').max(80),
    telefono: z.string().trim().min(6, 'Indica su número telefónico').max(24),
    relacion: z.string().trim().max(60).default(''),
  })
  .nullable();

/** La ubicación guardada. `null` la borra; omitirla la deja como está. */
const ubicacionSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    direccion: z.string().trim().min(1, 'Indica una dirección de referencia').max(200),
  })
  .nullable();

export const registroSchema = z.object({
  nombre: z.string().trim().min(2, 'Ingresa tu nombre completo').max(80),
  correo: correoSchema,
  telefono: z.string().trim().min(6, 'Ingresa tu número telefónico').max(24),
  clave: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(72),
  rol: z.enum(Rol),
});

/**
 * Lo que se puede cambiar del perfil.
 *
 * **No está el rol**, por lo que explica la cabecera de este archivo. Tampoco
 * la contraseña: cambiarla pide la actual y es otro flujo, no un campo más de
 * un formulario que se guarda entero.
 *
 * El correo sí, porque es un dato del perfil que la app enseña — pero es
 * además con el que se inicia sesión, así que la pantalla lo avisa y un
 * duplicado se rechaza igual que en el registro.
 */
const perfilSchema = z.object({
  nombre: z.string().trim().min(2, 'Ingresa tu nombre completo').max(80),
  correo: correoSchema,
  telefono: z.string().trim().min(6, 'Ingresa tu número telefónico').max(24),
  zona: z.string().trim().min(1, 'Indica tu zona').max(80),
  fotoUrl: fotoSubidaSchema,
  /** Opcional: omitirla deja la guardada como está. */
  ubicacion: ubicacionSchema.optional(),
  /** Lo mismo: omitirlo deja el guardado como está. */
  autorizado: autorizadoSchema.optional(),
});

/**
 * Cambiar la contraseña.
 *
 * Pide la actual, y por eso es un flujo aparte y no un campo del perfil: sin
 * esa comprobación, cualquiera que agarre un teléfono desbloqueado se queda
 * con la cuenta. El token sigue valiendo después — lleva el id, no la clave —,
 * así que no hay que volver a entrar.
 */
const claveSchema = z.object({
  actual: z.string().min(1, 'Ingresa tu contraseña actual'),
  nueva: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(72),
});

const loginSchema = z.object({
  correo: z.email().toLowerCase().trim(),
  clave: z.string().min(1),
});

rutasAuth.post(
  '/register',
  validar(registroSchema),
  asincrono(async (req, res) => {
    const datos = req.body as z.infer<typeof registroSchema>;

    const yaExiste = await prisma.usuario.findUnique({
      where: { correo: datos.correo },
      select: { id: true },
    });

    if (yaExiste) {
      throw errorConflicto('Ya hay una cuenta con ese correo');
    }

    const usuario = await prisma.usuario.create({
      data: {
        nombre: datos.nombre,
        correo: datos.correo,
        telefono: datos.telefono,
        claveHash: await bcrypt.hash(datos.clave, RONDAS),
        rol: datos.rol,
        // Un cuidador nuevo arranca en cero paseos; un dueño no tiene contador.
        paseosCompletados: datos.rol === Rol.cuidador ? 0 : null,
      },
      select: CAMPOS_PROPIOS,
    });

    res.status(201).json({
      usuario: serializarMiUsuario(usuario),
      token: firmarToken({ usuarioId: usuario.id, rol: usuario.rol }),
    });
  }),
);

rutasAuth.post(
  '/login',
  validar(loginSchema),
  asincrono(async (req, res) => {
    const datos = req.body as z.infer<typeof loginSchema>;

    const usuario = await prisma.usuario.findUnique({
      where: { correo: datos.correo },
      select: { ...CAMPOS_PROPIOS, claveHash: true },
    });

    // Mismo mensaje para "no existe ese correo" y "la contraseña no es esa": si
    // se distinguieran, cualquiera podría averiguar qué correos tienen cuenta.
    if (!usuario || !(await bcrypt.compare(datos.clave, usuario.claveHash))) {
      throw errorNoAutenticado('Correo o contraseña incorrectos');
    }

    const { claveHash: _, ...publico } = usuario;

    res.json({
      usuario: serializarMiUsuario(publico),
      token: firmarToken({ usuarioId: usuario.id, rol: usuario.rol }),
    });
  }),
);

/** El perfil de la sesión actual. La app lo refresca al abrir. */
rutasAuth.get(
  '/me',
  exigirSesion,
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);

    const usuario = await prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: CAMPOS_PROPIOS,
    });

    if (!usuario) throw errorNoAutenticado('Tu cuenta ya no existe');

    res.json(serializarMiUsuario(usuario));
  }),
);

rutasAuth.patch(
  '/me',
  exigirSesion,
  validar(perfilSchema),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const datos = req.body as z.infer<typeof perfilSchema>;

    // El correo es único. Comprobarlo antes de escribir da un 409 con un
    // mensaje que la app puede enseñar, en vez del error en crudo de Postgres.
    const ocupado = await prisma.usuario.findFirst({
      where: { correo: datos.correo, NOT: { id: usuarioId } },
      select: { id: true },
    });
    if (ocupado) throw errorConflicto('Ese correo ya está registrado');

    const { ubicacion, autorizado, ...resto } = datos;

    const usuario = await prisma.usuario.update({
      where: { id: usuarioId },
      data: {
        ...resto,
        // `undefined` deja la columna como está; `null` la borra.
        ...(ubicacion === undefined
          ? {}
          : ubicacion === null
            ? { lat: null, lng: null, direccion: null }
            : { lat: ubicacion.lat, lng: ubicacion.lng, direccion: ubicacion.direccion }),
        ...(autorizado === undefined
          ? {}
          : autorizado === null
            ? {
                autorizadoNombre: null,
                autorizadoTelefono: null,
                autorizadoRelacion: null,
              }
            : {
                autorizadoNombre: autorizado.nombre,
                autorizadoTelefono: autorizado.telefono,
                autorizadoRelacion: autorizado.relacion,
              }),
      },
      select: CAMPOS_PROPIOS,
    });

    res.json({ datos: serializarMiUsuario(usuario), toast: 'Perfil actualizado' });
  }),
);

rutasAuth.patch(
  '/password',
  exigirSesion,
  validar(claveSchema),
  asincrono(async (req, res) => {
    const { usuarioId } = sesionDe(req);
    const { actual, nueva } = req.body as z.infer<typeof claveSchema>;

    const usuario = await prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: { claveHash: true },
    });
    if (!usuario) throw errorNoAutenticado('Tu cuenta ya no existe');

    if (!(await bcrypt.compare(actual, usuario.claveHash))) {
      throw errorNoAutenticado('Tu contraseña actual no es correcta');
    }

    // Repetir la misma no es un error del sistema, pero sí una operación que
    // no hace nada: decirlo es más útil que un "listo" que no cambió nada.
    if (await bcrypt.compare(nueva, usuario.claveHash)) {
      throw errorConflicto('La contraseña nueva tiene que ser distinta de la actual');
    }

    await prisma.usuario.update({
      where: { id: usuarioId },
      data: { claveHash: await bcrypt.hash(nueva, RONDAS) },
    });

    res.json({ datos: null, toast: 'Contraseña actualizada' });
  }),
);

export { serializarUsuario, CAMPOS_PUBLICOS };
