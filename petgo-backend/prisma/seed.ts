import bcrypt from 'bcryptjs';
import {
  EstadoServicio,
  MetodoPago,
  Rol,
  Sexo,
  Tamano,
  TipoNotificacion,
} from '../src/generated/prisma/enums.js';
import { prisma } from '../src/lib/prisma.js';
import { codigoEntrega } from '../src/lib/codigos.js';
import { calcularPago } from '../src/domain/tarifa.js';
import { primerNombre } from '../src/lib/texto.js';
import { reputacionDe } from '../src/domain/reputacion.js';

/**
 * Datos de demostración.
 *
 * Reproducen el escenario del handoff, con las mismas personas y los mismos
 * códigos de solicitud. Lo importante es la **#1042**: queda en `proceso` con
 * `awaitingConfirmation` activo, que es el caso que demuestra la regla de
 * confirmación del cliente — el cuidador ya marcó el fin del paseo y el
 * servicio sigue abierto hasta que la dueña lo cierre.
 *
 * El seed es idempotente: borra y vuelve a sembrar, así que se puede correr
 * tantas veces como haga falta durante una demostración.
 */

const CLAVE = 'petgo1234';

/** Hoy, o dentro de N días, a una hora concreta. */
function enDias(dias: number, hh: number, mm: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  d.setHours(hh, mm, 0, 0);
  return d;
}

/** Hace N minutos. Para fechar los eventos del timeline hacia atrás. */
function haceMinutos(minutos: number): Date {
  return new Date(Date.now() - minutos * 60_000);
}

/**
 * Un recorrido verosímil: una vuelta a la manzana desde el punto de recogida.
 *
 * Existe para que el recorrido se pueda **ver** sin salir a caminar con dos
 * teléfonos. Da una vuelta cerrada en cuatro tramos, con pasos de unos veintidós
 * metros —bastante más que el filtro de temblor, así que son puntos que el
 * servidor habría aceptado— y una lectura cada noventa segundos.
 */
function recorridoDeManzana(
  lat: number,
  lng: number,
  puntos: number,
  /** Minutos hacia atrás de la última lectura. */
  finHaceMin: number,
): { lat: number; lng: number; medidoEn: Date }[] {
  /** ~22 m, tanto en latitud como en longitud a la altura de Cochabamba. */
  const PASO = 0.000_2;
  const SEGUNDOS_ENTRE_LECTURAS = 90;

  const porLado = Math.max(1, Math.floor(puntos / 4));
  const tramos = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ] as const;

  const salida: { lat: number; lng: number; medidoEn: Date }[] = [];
  let actual = { lat, lng };

  for (const [dLat, dLng] of tramos) {
    for (let k = 0; k < porLado; k += 1) {
      actual = { lat: actual.lat + dLat * PASO, lng: actual.lng + dLng * PASO };
      salida.push({ ...actual, medidoEn: new Date() });
    }
  }

  // Las horas se reparten al final, hacia atrás desde el cierre del paseo, para
  // que la última lectura quede donde dice `finHaceMin`.
  const total = salida.length;
  return salida.map((p, i) => ({
    ...p,
    medidoEn: haceMinutos(finHaceMin + ((total - 1 - i) * SEGUNDOS_ENTRE_LECTURAS) / 60),
  }));
}

async function sembrar() {
  console.log('Limpiando…');

  // El orden importa aunque haya `onDelete: Cascade`: borrar desde arriba deja
  // el log más legible y no depende de que las cascadas estén bien puestas.
  await prisma.notificacion.deleteMany();
  await prisma.calificacion.deleteMany();
  await prisma.horarioCuidador.deleteMany();
  await prisma.mensaje.deleteMany();
  await prisma.interes.deleteMany();
  await prisma.eventoEstado.deleteMany();
  await prisma.solicitudMascota.deleteMany();
  await prisma.solicitud.deleteMany();
  await prisma.mascota.deleteMany();
  await prisma.usuario.deleteMany();

  // Los códigos del seed se fijan a mano más abajo, así que la secuencia tiene
  // que arrancar por encima del más alto: si no, la primera solicitud que
  // publique un usuario chocaría contra el índice único de `codigo`.
  //
  // **Hay que moverlo cada vez que se siembra una solicitud más.** Al añadir la
  // #1049 —el pedido directo— esto seguía en 1049, así que la segunda solicitud
  // que alguien publicara habría reventado contra ella.
  await prisma.$executeRawUnsafe('ALTER SEQUENCE "requests_codigo_seq" RESTART WITH 1050');

  const claveHash = await bcrypt.hash(CLAVE, 12);

  console.log('Usuarios…');

  const camila = await prisma.usuario.create({
    data: {
      nombre: 'Camila Vargas',
      correo: 'camila.v@gmail.com',
      telefono: '+591 712 44 903',
      claveHash,
      rol: Rol.dueno,
      zona: 'Sarco, Cercado',
      direccion: 'Av. América #1204, Sarco',
      lat: -17.383,
      lng: -66.175,
    },
  });

  const diego = await prisma.usuario.create({
    data: {
      nombre: 'Diego Rojas',
      correo: 'diego.r@gmail.com',
      telefono: '+591 707 21 884',
      claveHash,
      rol: Rol.cuidador,
      zona: 'Sarco, Cercado',
      paseosCompletados: 34,
      direccion: 'Calle Bolívar #340, Cercado',
      lat: -17.3845,
      lng: -66.1705,
    },
  });

  const ana = await prisma.usuario.create({
    data: {
      nombre: 'Ana Peredo',
      correo: 'ana.p@gmail.com',
      telefono: '+591 764 90 112',
      claveHash,
      rol: Rol.cuidador,
      zona: 'Queru Queru, Cercado',
      paseosCompletados: 12,
      direccion: 'Av. Pando #210, Cala Cala',
      lat: -17.376,
      lng: -66.149,
    },
  });

  const luis = await prisma.usuario.create({
    data: {
      nombre: 'Luis Ovando',
      correo: 'luis.o@gmail.com',
      telefono: '+591 719 33 507',
      claveHash,
      rol: Rol.cuidador,
      zona: 'Cala Cala, Cercado',
      paseosCompletados: 21,
      direccion: 'Calle Junín #88, Queru Queru',
      lat: -17.369,
      lng: -66.16,
    },
  });

  // Dos dueños más, para que el mapa del cuidador tenga solicitudes ajenas.
  const mariana = await prisma.usuario.create({
    data: {
      nombre: 'Mariana Claros',
      correo: 'mariana.c@gmail.com',
      telefono: '+591 700 55 218',
      claveHash,
      rol: Rol.dueno,
      zona: 'Queru Queru, Cercado',
      lat: -17.376,
      lng: -66.149,
    },
  });

  const javier = await prisma.usuario.create({
    data: {
      nombre: 'Javier Terceros',
      correo: 'javier.t@gmail.com',
      telefono: '+591 776 12 340',
      claveHash,
      rol: Rol.dueno,
      zona: 'Cala Cala, Cercado',
      lat: -17.369,
      lng: -66.16,
    },
  });

  console.log('Mascotas…');

  const rocco = await prisma.mascota.create({
    data: {
      duenoId: camila.id,
      nombre: 'Rocco',
      raza: 'Border collie',
      edad: '3 años',
      sexo: Sexo.macho,
      tamano: Tamano.mediano,
      peso: '18 kg',
      notas: 'Jala al inicio del paseo, mejor con arnés. Timbre 2B.',
    },
  });

  const luna = await prisma.mascota.create({
    data: {
      duenoId: camila.id,
      nombre: 'Luna',
      raza: 'Mestiza',
      edad: '5 años',
      sexo: Sexo.hembra,
      tamano: Tamano.pequeno,
      peso: '9 kg',
      notas: 'Tranquila. No tolera otros perros grandes.',
    },
  });

  const momo = await prisma.mascota.create({
    data: {
      duenoId: camila.id,
      nombre: 'Momo',
      raza: 'Schnauzer',
      edad: '2 años',
      sexo: Sexo.macho,
      tamano: Tamano.pequeno,
      peso: '7 kg',
      notas: 'Muy activo, necesita ruta larga.',
    },
  });

  const kira = await prisma.mascota.create({
    data: {
      duenoId: mariana.id,
      nombre: 'Kira',
      raza: 'Labrador',
      edad: '4 años',
      sexo: Sexo.hembra,
      tamano: Tamano.grande,
      peso: '27 kg',
    },
  });

  const bruno = await prisma.mascota.create({
    data: {
      duenoId: mariana.id,
      nombre: 'Bruno',
      raza: 'Bóxer',
      edad: '3 años',
      sexo: Sexo.macho,
      tamano: Tamano.grande,
      peso: '29 kg',
    },
  });

  const toby = await prisma.mascota.create({
    data: {
      duenoId: javier.id,
      nombre: 'Toby',
      raza: 'Golden retriever',
      edad: '6 años',
      sexo: Sexo.macho,
      tamano: Tamano.grande,
      peso: '31 kg',
    },
  });

  const nala = await prisma.mascota.create({
    data: {
      duenoId: javier.id,
      nombre: 'Nala',
      raza: 'Golden retriever',
      edad: '6 años',
      sexo: Sexo.hembra,
      tamano: Tamano.grande,
      peso: '28 kg',
    },
  });

  console.log('Horarios…');

  /**
   * La semana declarada de cada cuidador, para que la reserva dirigida tenga
   * algo que enseñar desde el primer arranque.
   *
   * Los tres tienen formas distintas a propósito, porque lo que hay que poder
   * demostrar es el cálculo y no el caso bonito:
   *
   * - **Diego** trabaja de mañana y de tarde con el almuerzo en medio. Es el
   *   caso de dos tramos en un mismo día.
   * - **Ana** hace jornadas largas de un tirón, de martes a sábado.
   * - **Luis** sólo los fines de semana. Sirve para ver que un cuidador
   *   desaparece del buscador los días que no declaró.
   *
   * 0 = domingo, la convención de `Date.getUTCDay()`.
   */
  const MANANA = { desdeMin: 8 * 60, hastaMin: 12 * 60 };
  const TARDE = { desdeMin: 14 * 60, hastaMin: 18 * 60 };

  await prisma.horarioCuidador.createMany({
    data: [
      // Diego: lunes a viernes, partido.
      ...[1, 2, 3, 4, 5].flatMap((diaSemana) => [
        { cuidadorId: diego.id, diaSemana, ...MANANA },
        { cuidadorId: diego.id, diaSemana, ...TARDE },
      ]),

      // Ana: martes a sábado, de 09:00 a 19:00 sin cortes.
      ...[2, 3, 4, 5, 6].map((diaSemana) => ({
        cuidadorId: ana.id,
        diaSemana,
        desdeMin: 9 * 60,
        hastaMin: 19 * 60,
      })),

      // Luis: sábado y domingo, de 07:00 a 13:00.
      ...[6, 0].map((diaSemana) => ({
        cuidadorId: luis.id,
        diaSemana,
        desdeMin: 7 * 60,
        hastaMin: 13 * 60,
      })),
    ],
  });

  console.log('Solicitudes…');

  /**
   * Crea una solicitud con sus mascotas y su historial de estados.
   *
   * El `codigo` se fija a mano en vez de dejarlo a la secuencia. El correlativo
   * es visible — la app muestra "#1042" — y la documentación, el handoff y la
   * demostración se refieren a solicitudes concretas por su número. Dejar que
   * los asigne el orden de inserción haría que cualquier reordenación del seed
   * desincronizara los papeles del proyecto respecto a la base.
   */
  async function crearSolicitud(datos: {
    codigo: number;
    duenoId: string;
    cuidadorId?: string;
    mascotaIds: string[];
    fechaHora: Date;
    duracionMin: number;
    // `pagoBs` no se pasa: lo calcula la tarifa, igual que al publicar de
    // verdad. Clavarlo a mano dejaría un seed que contradice al sistema —
    // precios que ninguna solicitud nueva podría tener.
    direccion: string;
    zona: string;
    lat: number;
    lng: number;
    notas?: string;
    estado: EstadoServicio;
    /** Si no se dice, efectivo: es lo que la app prometía hasta ahora. */
    metodoPago?: MetodoPago;
    awaitingConfirmation?: boolean;
    /** Minutos hacia atrás de cada transición, en el orden en que ocurrieron. */
    eventos: { estado: EstadoServicio; haceMin: number }[];
    /** Lecturas del GPS del cuidador, para los paseos que ya ocurrieron. */
    recorrido?: { lat: number; lng: number; medidoEn: Date }[];
  }) {
    const tamanos = await prisma.mascota.findMany({
      where: { id: { in: datos.mascotaIds } },
      select: { tamano: true },
    });

    return prisma.solicitud.create({
      data: {
        codigo: datos.codigo,
        duenoId: datos.duenoId,
        cuidadorId: datos.cuidadorId ?? null,
        fechaHora: datos.fechaHora,
        duracionMin: datos.duracionMin,
        pagoBs: calcularPago(datos.duracionMin, tamanos),
        direccion: datos.direccion,
        zona: datos.zona,
        lat: datos.lat,
        lng: datos.lng,
        notas: datos.notas ?? '',
        estado: datos.estado,
        metodoPago: datos.metodoPago ?? MetodoPago.efectivo,
        awaitingConfirmation: datos.awaitingConfirmation ?? false,
        // El código se deduce del estado en vez de pasarse a mano, para que el
        // seed no pueda contradecir al servidor: existe exactamente cuando hay
        // cuidador y el perro sigue en casa, que es la regla de verdad.
        codigoEntrega:
          datos.cuidadorId &&
          (datos.estado === EstadoServicio.aceptada ||
            datos.estado === EstadoServicio.enCamino)
            ? codigoEntrega()
            : null,
        mascotas: { create: datos.mascotaIds.map((mascotaId) => ({ mascotaId })) },
        posiciones: datos.recorrido ? { create: datos.recorrido } : undefined,
        eventos: {
          create: datos.eventos.map((e) => ({
            estado: e.estado,
            creadoEn: haceMinutos(e.haceMin),
          })),
        },
      },
    });
  }

  // ── #1042 · El caso que demuestra la regla de confirmación ────────────────
  // Diego ya marcó el fin del paseo. El estado sigue en `proceso` y
  // `awaitingConfirmation` está activo: sólo Camila puede cerrarlo.
  const s1042 = await crearSolicitud({
    codigo: 1042,
    duenoId: camila.id,
    cuidadorId: diego.id,
    mascotaIds: [rocco.id, luna.id],
    fechaHora: enDias(0, 17, 30),
    duracionMin: 60,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: 'Rocco jala al inicio; llevar bolsas. Timbre 2B.',
    metodoPago: MetodoPago.qr,
    estado: EstadoServicio.proceso,
    awaitingConfirmation: true,
    eventos: [
      { estado: EstadoServicio.publicada, haceMin: 520 },
      { estado: EstadoServicio.aceptada, haceMin: 412 },
      { estado: EstadoServicio.enCamino, haceMin: 60 },
      { estado: EstadoServicio.proceso, haceMin: 42 },
    ],
    // Diego ya marcó el fin, así que el recorrido está cerrado: es el caso que
    // demuestra que la línea se queda cuando el paseo termina.
    recorrido: recorridoDeManzana(-17.383, -66.175, 24, 4),
  });

  // ── #1041 · Aceptada, esperando el día ────────────────────────────────────
  const s1041 = await crearSolicitud({
    codigo: 1041,
    duenoId: camila.id,
    cuidadorId: ana.id,
    mascotaIds: [momo.id],
    fechaHora: enDias(1, 8, 0),
    duracionMin: 45,
    direccion: 'Calle Bolívar #340',
    zona: 'Centro',
    lat: -17.3935,
    lng: -66.157,
    notas: 'Momo necesita ruta larga; sale por la puerta principal.',
    estado: EstadoServicio.aceptada,
    eventos: [
      { estado: EstadoServicio.publicada, haceMin: 1_500 },
      { estado: EstadoServicio.aceptada, haceMin: 1_456 },
    ],
  });

  // ── #1040 · Publicada, con tres cuidadores interesados ────────────────────
  const s1040 = await crearSolicitud({
    codigo: 1040,
    duenoId: camila.id,
    mascotaIds: [rocco.id],
    fechaHora: enDias(2, 18, 0),
    duracionMin: 60,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: 'Paseo del lunes. Arnés propio, por favor.',
    estado: EstadoServicio.publicada,
    eventos: [{ estado: EstadoServicio.publicada, haceMin: 5 }],
  });

  // ── #1039 · Finalizada, para que el historial no esté vacío ───────────────
  await crearSolicitud({
    codigo: 1039,
    duenoId: camila.id,
    cuidadorId: diego.id,
    mascotaIds: [luna.id],
    fechaHora: enDias(-3, 10, 0),
    duracionMin: 30,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    estado: EstadoServicio.finalizada,
    eventos: [
      { estado: EstadoServicio.publicada, haceMin: 4_500 },
      { estado: EstadoServicio.aceptada, haceMin: 4_466 },
      { estado: EstadoServicio.enCamino, haceMin: 4_420 },
      { estado: EstadoServicio.proceso, haceMin: 4_388 },
      { estado: EstadoServicio.finalizada, haceMin: 4_354 },
    ],
    // Un paseo de hace tres días con su recorrido: así el historial demuestra
    // que la línea no se borra al cerrar el servicio.
    recorrido: recorridoDeManzana(-17.383, -66.175, 16, 4_356),
  });

  /**
   * ── Paseos cerrados con calificación ───────────────────────────────────────
   *
   * Tres de Diego y uno de Ana, y las cuentas están elegidas para que la demo
   * muestre **los tres estados de la reputación** a la vez:
   *
   * - Diego llega a tres calificaciones, que es el mínimo para publicar nota.
   * - Ana se queda en una, así que sale como cuidadora nueva: es el caso que
   *   explica por qué hay umbral.
   * - Luis no tiene ninguna.
   *
   * La #1039 queda **sin calificar** a propósito, aunque esté finalizada: es la
   * tarjeta de "califica a Diego" que Camila encuentra al entrar, sin tener que
   * cerrar un servicio primero para verla.
   */
  const cerradosCalificados: {
    codigo: number;
    duenoId: string;
    cuidadorId: string;
    mascotaIds: string[];
    direccion: string;
    zona: string;
    lat: number;
    lng: number;
    diasAtras: number;
    duracionMin: number;
    estrellas: number;
    comentario?: string;
  }[] = [
    {
      codigo: 1035,
      duenoId: mariana.id,
      cuidadorId: diego.id,
      mascotaIds: [kira.id],
      direccion: 'Calle Antezana #455',
      zona: 'Queru Queru',
      lat: -17.3765,
      lng: -66.1502,
      diasAtras: 8,
      duracionMin: 60,
      estrellas: 5,
      comentario: 'Puntual y me mandó fotos. Kira volvió cansadísima, que es lo que quería.',
    },
    {
      codigo: 1034,
      duenoId: javier.id,
      cuidadorId: diego.id,
      mascotaIds: [toby.id],
      direccion: 'Av. Pando #210',
      zona: 'Cala Cala',
      lat: -17.3702,
      lng: -66.1588,
      diasAtras: 12,
      duracionMin: 45,
      estrellas: 4,
      comentario: 'Todo bien, aunque llegó quince minutos tarde.',
    },
    {
      codigo: 1033,
      duenoId: mariana.id,
      cuidadorId: diego.id,
      mascotaIds: [bruno.id],
      direccion: 'Calle Antezana #455',
      zona: 'Queru Queru',
      lat: -17.3765,
      lng: -66.1502,
      diasAtras: 17,
      duracionMin: 30,
      // Sin comentario: la mayoría de la gente pone estrellas y nada más, y el
      // perfil tiene que saber pintar ese caso — cuenta para el promedio pero
      // no aparece en la lista de comentarios.
      estrellas: 5,
    },
    {
      codigo: 1032,
      duenoId: javier.id,
      cuidadorId: ana.id,
      mascotaIds: [nala.id],
      direccion: 'Av. Pando #210',
      zona: 'Cala Cala',
      lat: -17.3702,
      lng: -66.1588,
      diasAtras: 10,
      duracionMin: 60,
      estrellas: 4,
      comentario: 'Muy atenta con Nala, que es miedosa. Repetiría.',
    },
  ];

  for (const c of cerradosCalificados) {
    const minutos = c.diasAtras * 24 * 60;
    const solicitud = await crearSolicitud({
      codigo: c.codigo,
      duenoId: c.duenoId,
      cuidadorId: c.cuidadorId,
      mascotaIds: c.mascotaIds,
      fechaHora: enDias(-c.diasAtras, 10, 0),
      duracionMin: c.duracionMin,
      direccion: c.direccion,
      zona: c.zona,
      lat: c.lat,
      lng: c.lng,
      estado: EstadoServicio.finalizada,
      eventos: [
        { estado: EstadoServicio.publicada, haceMin: minutos + 120 },
        { estado: EstadoServicio.aceptada, haceMin: minutos + 90 },
        { estado: EstadoServicio.enCamino, haceMin: minutos + 40 },
        { estado: EstadoServicio.proceso, haceMin: minutos + 5 },
        { estado: EstadoServicio.finalizada, haceMin: minutos - c.duracionMin },
      ],
    });

    await prisma.calificacion.create({
      data: {
        solicitudId: solicitud.id,
        cuidadorId: c.cuidadorId,
        duenoId: c.duenoId,
        estrellas: c.estrellas,
        comentario: c.comentario ?? null,
        creadoEn: haceMinutos(minutos - c.duracionMin - 30),
      },
    });
  }

  /**
   * Y el resumen desnormalizado, **recontado a partir de las filas**.
   *
   * No se escribe a mano al crear cada calificación: así el seed no puede
   * contradecir el invariante que la suite comprueba, y de paso queda escrito
   * aquí cuál es — la suma y el conteo de `users` son exactamente lo que dan
   * las filas de `ratings`. Es la misma cuenta que rehace `pruebas/humo.mts`
   * para comprobarlo.
   */
  const resumenes = await prisma.calificacion.groupBy({
    by: ['cuidadorId'],
    _sum: { estrellas: true },
    _count: { _all: true },
  });

  for (const r of resumenes) {
    await prisma.usuario.update({
      where: { id: r.cuidadorId },
      data: {
        calificacionSuma: r._sum.estrellas ?? 0,
        calificacionConteo: r._count._all,
      },
    });
  }

  // ── #1038 · Cancelada ─────────────────────────────────────────────────────
  await crearSolicitud({
    codigo: 1038,
    duenoId: camila.id,
    mascotaIds: [luna.id],
    fechaHora: enDias(-6, 9, 0),
    duracionMin: 45,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    estado: EstadoServicio.cancelada,
    eventos: [
      { estado: EstadoServicio.publicada, haceMin: 8_800 },
      { estado: EstadoServicio.cancelada, haceMin: 8_768 },
    ],
  });

  // ── Publicadas que ve el cuidador en el mapa ──────────────────────────────
  // Coordenadas reales del Cercado, tomadas del handoff.
  const publicadas: Parameters<typeof crearSolicitud>[0][] = [
    {
      codigo: 1045,
      duenoId: mariana.id,
      mascotaIds: [kira.id],
      fechaHora: enDias(1, 7, 30),
      duracionMin: 30,
      direccion: 'Calle Ladislao Cabrera #78',
      zona: 'Queru Queru',
      lat: -17.376,
      lng: -66.149,
      notas: 'Kira es fuerte pero obediente.',
      estado: EstadoServicio.publicada,
      eventos: [{ estado: EstadoServicio.publicada, haceMin: 60 }],
    },
    {
      codigo: 1047,
      duenoId: javier.id,
      mascotaIds: [toby.id, nala.id],
      fechaHora: enDias(1, 17, 0),
      duracionMin: 90,
      direccion: 'Av. América Este #2210',
      zona: 'Cala Cala',
      lat: -17.369,
      lng: -66.16,
      notas: 'Los dos son grandes; se llevan bien entre ellos.',
      estado: EstadoServicio.publicada,
      eventos: [{ estado: EstadoServicio.publicada, haceMin: 180 }],
    },
    {
      codigo: 1048,
      duenoId: mariana.id,
      mascotaIds: [bruno.id],
      fechaHora: enDias(2, 9, 0),
      duracionMin: 60,
      direccion: 'Calle Muyurina #145',
      zona: 'Muyurina',
      lat: -17.382,
      lng: -66.14,
      estado: EstadoServicio.publicada,
      eventos: [{ estado: EstadoServicio.publicada, haceMin: 720 }],
    },
    {
      codigo: 1046,
      duenoId: javier.id,
      mascotaIds: [toby.id],
      fechaHora: enDias(0, 19, 0),
      duracionMin: 45,
      direccion: 'Calle Bolívar #340',
      zona: 'Centro',
      lat: -17.3935,
      lng: -66.157,
      estado: EstadoServicio.publicada,
      eventos: [{ estado: EstadoServicio.publicada, haceMin: 120 }],
    },
  ];

  for (const datos of publicadas) await crearSolicitud(datos);

  /**
   * #1049 · Un pedido directo esperando respuesta.
   *
   * Es el caso que demuestra la segunda puerta de entrada: Camila no publicó
   * este paseo, se lo pidió a Diego dentro de su horario de mañana. Entra como
   * Diego y verás el pedido con sus dos salidas; acéptalo y nace el código de
   * entrega, o di que no puedes y la solicitud se cancela **sin** repartirse
   * entre otros cuidadores.
   *
   * La hora cae dentro del tramo de mañana que Diego declaró arriba —08:00 a
   * 12:00— porque si no el servidor rechazaría el mismo pedido al reintentarlo
   * desde la app, y el seed estaría enseñando un estado que el sistema no deja
   * alcanzar.
   */
  const s1049 = await crearSolicitud({
    codigo: 1049,
    duenoId: camila.id,
    cuidadorId: diego.id,
    mascotaIds: [momo.id],
    // Mañana a las 09:00. `enDias(1, …)` cae siempre dentro de la ventana de
    // siete días, y las 09:00 dentro del tramo de mañana de Diego.
    fechaHora: enDias(1, 9, 0),
    duracionMin: 60,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: 'Momo tira un poco al principio.',
    estado: EstadoServicio.propuesta,
    eventos: [{ estado: EstadoServicio.propuesta, haceMin: 25 }],
  });

  console.log('Intereses…');

  // Tres cuidadores se ofrecieron a la #1040: es el caso que demuestra que el
  // dueño elige. Los mensajes son los del handoff, verbatim, y ahora son además
  // el primer mensaje de cada hilo — el interés **es** la conversación.
  // Ofrecerse abre el hilo con ese mismo texto como primer mensaje, igual que
  // hace la ruta real. Sin esto, los hilos del seed salen vacíos y el dueño no
  // tendría nada que leer para decidir a quién acepta.
  const ofrecerse = async (
    solicitudId: string,
    cuidadorId: string,
    mensaje: string,
    metros: number,
    haceMin = 30,
  ) => {
    const interes = await prisma.interes.create({
      data: { solicitudId, cuidadorId, mensaje, metros, creadoEn: haceMinutos(haceMin) },
    });
    await prisma.mensaje.create({
      data: {
        interesId: interes.id,
        autorId: cuidadorId,
        texto: mensaje,
        creadoEn: haceMinutos(haceMin),
      },
    });
    return interes;
  };

  const iDiego1040 = await ofrecerse(
    s1040.id,
    diego.id,
    'Puedo pasar 10 minutos antes. Tengo experiencia con pastores alemanes y arnés propio.',
    600,
    5,
  );
  await ofrecerse(
    s1040.id,
    ana.id,
    'Estoy libre esa tarde y hago la ruta del parque Mariscal.',
    1_400,
    22,
  );
  await ofrecerse(
    s1040.id,
    luis.id,
    'Disponible toda la semana. Puedo llevar a las dos mascotas juntas.',
    2_100,
    48,
  );

  // Las dos solicitudes con cuidador asignado necesitan su interés: en este
  // modelo a alguien se le asigna un paseo **porque** se ofreció, y sin la fila
  // no habría hilo donde colgar su conversación.
  const iDiego1042 = await ofrecerse(
    s1042.id,
    diego.id,
    'Hola Camila, me ofrezco para el paseo de Rocco y Luna.',
    600,
    90,
  );
  const iAna1041 = await ofrecerse(
    s1041.id,
    ana.id,
    'Puedo hacerlo mañana a primera hora.',
    1_400,
    1_500,
  );

  console.log('Mensajes…');

  // La conversación de la #1042, tal como está en el handoff.
  const guion: { autorId: string; texto: string; haceMin: number }[] = [
    { autorId: diego.id, texto: 'Hola Camila, confirmo el paseo de hoy a las 17:30.', haceMin: 76 },
    { autorId: camila.id, texto: 'Gracias Diego. Rocco jala al inicio, mejor con arnés.', haceMin: 72 },
    { autorId: diego.id, texto: 'Entendido, llevo arnés de repuesto por si acaso.', haceMin: 70 },
    { autorId: camila.id, texto: 'Perfecto. El timbre es el 2B.', haceMin: 64 },
    { autorId: diego.id, texto: 'Ya salimos, todo tranquilo por la avenida.', haceMin: 39 },
  ];

  for (const m of guion) {
    await prisma.mensaje.create({
      data: {
        interesId: iDiego1042.id,
        autorId: m.autorId,
        texto: m.texto,
        creadoEn: haceMinutos(m.haceMin),
        // Los de Camila los leyó Diego; el último de Diego sigue sin leer, para
        // que la bandeja muestre el contador de no leídos.
        leidoEn: m.autorId === camila.id ? haceMinutos(m.haceMin - 1) : null,
      },
    });
  }

  await prisma.mensaje.create({
    data: {
      interesId: iAna1041.id,
      autorId: ana.id,
      texto: 'Perfecto, mañana 08:00 en la puerta.',
      creadoEn: haceMinutos(1_450),
    },
  });

  console.log('Notificaciones…');

  await prisma.notificacion.createMany({
    data: [
      {
        usuarioId: camila.id,
        tipo: TipoNotificacion.interes,
        titulo: 'Diego Rojas está interesado en tu solicitud',
        cuerpo: 'Solicitud #1040 · Rocco · paseo del lunes a las 18:00.',
        solicitudId: s1040.id,
        interesId: iDiego1040.id,
        leida: false,
        creadoEn: haceMinutos(5),
      },
      {
        // Ésta es la que cierra el servicio. Es el camino principal de la
        // confirmación del dueño.
        usuarioId: camila.id,
        tipo: TipoNotificacion.confirmar,
        titulo: 'Confirma que el paseo terminó',
        cuerpo:
          'Diego marcó como finalizado el paseo de Rocco y Luna. Confirma para cerrar el servicio.',
        solicitudId: s1042.id,
        leida: false,
        creadoEn: haceMinutos(12),
      },
      {
        usuarioId: camila.id,
        tipo: TipoNotificacion.iniciado,
        titulo: 'Diego marcó el paseo como iniciado',
        cuerpo: 'Solicitud #1042 · Rocco y Luna salieron a las 17:32.',
        solicitudId: s1042.id,
        leida: false,
        creadoEn: haceMinutos(40),
      },
      {
        usuarioId: camila.id,
        tipo: TipoNotificacion.aceptado,
        titulo: 'Ana Peredo aceptó el paseo de Momo',
        cuerpo: 'Solicitud #1041 · mañana a las 08:00 en Calle Bolívar #340.',
        solicitudId: s1041.id,
        leida: true,
        creadoEn: haceMinutos(1_456),
      },
      {
        usuarioId: diego.id,
        tipo: TipoNotificacion.aceptado,
        titulo: 'Te asignaron el paseo de Rocco y Luna',
        cuerpo: 'Solicitud #1042 · hoy a las 17:30 en Av. América #1204.',
        solicitudId: s1042.id,
        leida: true,
        creadoEn: haceMinutos(412),
      },
      {
        // El pedido directo. Lleva botón "Responder" en la bandeja, y hasta que
        // Diego conteste ese hueco le queda bloqueado para los demás.
        usuarioId: diego.id,
        tipo: TipoNotificacion.propuesta,
        titulo: 'Te pidieron el paseo de Momo',
        cuerpo:
          'Solicitud #1049 · mañana a las 09:00 en Av. América #1204. Acepta o avisa que no puedes.',
        solicitudId: s1049.id,
        leida: false,
        creadoEn: haceMinutos(25),
      },
    ],
  });

  const solicitudes = await prisma.solicitud.count();
  const codigos = await prisma.solicitud.findMany({
    select: { codigo: true },
    orderBy: { codigo: 'asc' },
  });

  const reputacion = await prisma.usuario.findMany({
    where: { rol: Rol.cuidador },
    select: {
      nombre: true,
      rol: true,
      calificacionSuma: true,
      calificacionConteo: true,
    },
    orderBy: { nombre: 'asc' },
  });

  console.log(`
Listo.

  Usuarios      6
  Mascotas      7
  Solicitudes   ${solicitudes} · ${codigos.map((c) => `#${c.codigo}`).join(' ')}

  Contraseña de todas las cuentas: ${CLAVE}

    Dueña       camila.v@gmail.com
    Cuidador    diego.r@gmail.com
    Cuidadora   ana.p@gmail.com

  Horarios      Diego lun-vie partido · Ana mar-sáb 09-19 · Luis fines de semana

  Calificaciones
${reputacion
  .map((c) => {
    // El resumen pasa por `reputacionDe` en vez de dividir a mano, y no es
    // ceremonia: dividiendo salía "Ana 4,0 de 1", un promedio que la app no
    // muestra. El seed estaría anunciando un número que la pantalla contradice,
    // justo en la función cuyo argumento es que ese número no se publica.
    const nota = reputacionDe(c)!;
    return `    ${primerNombre(c.nombre).padEnd(11)} ${nota.resumenEtiqueta}`;
  })
  .join('\n')}

  Son los tres casos a propósito: Diego llega al mínimo de tres y sale con
  nota, Ana se queda en una y sale como nueva, Luis no tiene ninguna. La #1039
  quedó finalizada y sin calificar: es la tarjeta que Camila encuentra lista.

  La #1042 (Rocco y Luna) quedó en 'proceso' con awaitingConfirmation activo.
  Entra como Camila, abre Notificaciones y pulsa "Confirmar": ése es el caso
  que demuestra la regla del cliente.

  La #1049 (Momo) es un pedido directo esperando respuesta. Entra como Diego:
  acéptalo y nace el código de entrega, o di que no puedes y se cancela sin
  repartirse entre otros cuidadores.
`);
}

sembrar()
  .catch((error) => {
    console.error('\nEl seed falló:\n', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
