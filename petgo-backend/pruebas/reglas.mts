/**
 * Reglas de negocio del backend.
 *
 * Éstas son las que mandan: la app tiene un espejo de las mismas reglas, pero
 * quien autoriza una transición es `src/domain/status.ts`. Si estas dos suites
 * discrepan, la que está mal es la del cliente.
 *
 * Corren sin base de datos y sin `.env`, con el borrado de tipos de Node.
 */
import assert from 'node:assert/strict';

import { EstadoServicio, Rol } from '../src/generated/prisma/enums.js';
import { ErrorHttp } from '../src/lib/errores.js';
import { registroSchema } from '../src/modules/auth/auth.routes.js';
import {
  CHIP_DURACION,
  DURACION_MAX,
  DURACION_MIN,
  DURACION_PASO,
  calificacionSchema,
  crearSolicitudSchema,
  devolucionSchema,
  tramoDuracion,
} from '../src/modules/requests/requests.schemas.js';
import {
  INTENTOS_ENTREGA_MAX,
  METROS_MINIMOS_ENTRE_PUNTOS,
  SECUENCIA,
  codigoAgotado,
  compartiendoUbicacion,
  entregaPendiente,
  esTerminal,
  umbralDeMovimiento,
  exigirParticipante,
  exigirPuedeAceptarInteresado,
  exigirPuedeCancelar,
  exigirPuedeConfirmar,
  exigirPuedeCompartirUbicacion,
  exigirPuedeConfirmarEntrega,
  exigirPuedeDevolver,
  exigirPuedeEntregar,
  exigirPuedeManifestarInteres,
  papelEn,
  puedeVerAutorizado,
  resolverAccionCuidador,
  siguienteEstado,
  tieneConversacion,
  type SolicitudParaReglas,
} from '../src/domain/status.js';
import { codigoEntrega, coincideCodigo } from '../src/lib/codigos.js';
import { metrosEntre } from '../src/lib/geo.js';
import { resolverAutorizado } from '../src/modules/requests/requests.serializer.js';
import { calcularPago as tarifar } from '../src/domain/tarifa.js';
import {
  cargaQr,
  cobroAbierto,
  coincideNonce,
  comprobado,
  ESQUEMA_QR,
  exigirPagadoParaCerrar,
  exigirPuedeCobrar,
  exigirPuedePagar,
  faltaPagarParaCerrar,
  leerQr,
  nonceCobro,
  VERSION_QR,
  type SolicitudParaCobro,
} from '../src/domain/pago.js';
import { MetodoPago, ViaPago } from '../src/generated/prisma/enums.js';
import {
  CALIFICACIONES_MINIMAS,
  COMENTARIO_MAX,
  ESTRELLAS_MAX,
  ESTRELLAS_MIN,
  estrellasDibujadas,
  exigirPuedeCalificar,
  promedio,
  promedioEtiqueta,
  puedeCalificar,
  reputacionDe,
  type SolicitudParaCalificar,
} from '../src/domain/reputacion.js';
import {
  conMargen,
  diaSemanaDe,
  huecoDesdeLaHora,
  huecosQueCaben,
  instanteDe,
  MARGEN_ENTRE_PASEOS_MIN,
  minutosAHora,
  minutosDelDia,
  MINUTOS_POR_DIA,
  normalizarDia,
  recortar,
  restar,
  solapan,
  tramoDelPaseo,
  TRAMO_MINIMO_MIN,
  unir,
  type Tramo,
} from '../src/domain/horario.js';
import { Tamano } from '../src/generated/prisma/enums.js';
import { depurar, type Punto } from '../src/modules/tracking/tracking.routes.js';
import {
  bolivianos,
  conUnidadEdad,
  conUnidadPeso,
  distancia,
  concuerda,
  distanciaLarga,
  duracion,
  etiquetaMetodoPago,
  metaUsuario,
  plural,
  valorMetodoPago,
  primerNombre,
  unirNombres,
} from '../src/lib/texto.js';
import {
  diaRelativo,
  fechaHora,
  haceCuanto,
  hora,
  horaODia,
  inicioDelDia,
  faltaPara,
} from '../src/lib/fechas.js';

let ok = 0;
const prueba = (nombre: string, fn: () => void) => {
  fn();
  ok += 1;
  console.log(`  ✓ ${nombre}`);
};

const DUENO = 'u-dueno';
const CUIDADOR = 'u-cuidador';
const EXTRANO = 'u-extrano';

const sol = (over: Partial<SolicitudParaReglas> = {}): SolicitudParaReglas => ({
  estado: EstadoServicio.publicada,
  awaitingConfirmation: false,
  duenoId: DUENO,
  cuidadorId: null,
  intentosEntrega: 0,
  ...over,
});

/** Comprueba que algo lanza un `ErrorHttp` con el código y el mensaje esperados. */
function lanza(fn: () => unknown, estado: number, fragmento: string) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof ErrorHttp, `esperaba ErrorHttp, llegó ${error}`);
    assert.equal(error.estado, estado, `código HTTP: ${error.message}`);
    assert.ok(
      error.message.toLowerCase().includes(fragmento.toLowerCase()),
      `esperaba un mensaje con "${fragmento}", llegó "${error.message}"`,
    );
    return;
  }
  assert.fail(`esperaba que lanzara ${estado} con "${fragmento}"`);
}

console.log('\nReglas de estado del servicio\n');

prueba('regla 1 · la secuencia y los estados terminales', () => {
  assert.deepEqual(SECUENCIA, [
    'publicada',
    'aceptada',
    'enCamino',
    'proceso',
    'finalizada',
  ]);
  assert.equal(siguienteEstado(EstadoServicio.publicada), EstadoServicio.aceptada);
  assert.equal(siguienteEstado(EstadoServicio.finalizada), null);
  assert.equal(esTerminal(EstadoServicio.finalizada), true);
  assert.equal(esTerminal(EstadoServicio.cancelada), true);
  assert.equal(esTerminal(EstadoServicio.proceso), false);
});

prueba('el papel se deriva de la fila, no del rol del token', () => {
  const s = sol({ cuidadorId: CUIDADOR });
  assert.equal(papelEn(s, DUENO), Rol.dueno);
  assert.equal(papelEn(s, CUIDADOR), Rol.cuidador);
  assert.equal(papelEn(s, EXTRANO), null);
});

prueba('regla 2 · el único avance unilateral es aceptada → enCamino', () => {
  const accion = resolverAccionCuidador(
    sol({ estado: EstadoServicio.aceptada, cuidadorId: CUIDADOR }),
    CUIDADOR,
  );
  assert.deepEqual(accion, { tipo: 'avanzar', siguiente: EstadoServicio.enCamino });
});

prueba('regla 3 · desde enCamino el botón no avanza: pide el código', () => {
  // Esto era el agujero del flujo. El cuidador pulsaba y declaraba por su
  // cuenta que ya tenía el perro en la mano.
  lanza(
    () =>
      resolverAccionCuidador(
        sol({ estado: EstadoServicio.enCamino, cuidadorId: CUIDADOR }),
        CUIDADOR,
      ),
    409,
    'código de cuatro dígitos',
  );
});

prueba('regla 4 · desde proceso tampoco hay botón: pide la devolución', () => {
  // Era lo último que quedaba del final viejo: un toque y listo, sin constancia
  // de que el perro hubiera vuelto ni de a quién.
  lanza(
    () =>
      resolverAccionCuidador(
        sol({ estado: EstadoServicio.proceso, cuidadorId: CUIDADOR }),
        CUIDADOR,
      ),
    409,
    'registrar la devolución con una foto',
  );
});

prueba('regla 10 · la devolución la registra el cuidador, con el paseo en curso', () => {
  const enCurso = sol({ estado: EstadoServicio.proceso, cuidadorId: CUIDADOR });
  exigirPuedeDevolver(enCurso, CUIDADOR);

  lanza(() => exigirPuedeDevolver(enCurso, DUENO), 403, 'sólo el cuidador');
  lanza(() => exigirPuedeDevolver(enCurso, EXTRANO), 403, 'sólo el cuidador');

  // Antes de empezar el paseo no hay nada que devolver.
  for (const estado of [EstadoServicio.aceptada, EstadoServicio.enCamino]) {
    lanza(
      () => exigirPuedeDevolver(sol({ estado, cuidadorId: CUIDADOR }), CUIDADOR),
      409,
      'todavía no ha empezado',
    );
  }

  // Ni dos veces.
  lanza(
    () => exigirPuedeDevolver({ ...enCurso, awaitingConfirmation: true }, CUIDADOR),
    409,
    'ya registraste la devolución',
  );

  // Ni después de cerrado.
  lanza(
    () =>
      exigirPuedeDevolver(
        sol({ estado: EstadoServicio.finalizada, cuidadorId: CUIDADOR }),
        CUIDADOR,
      ),
    409,
    'ya terminó',
  );
});

prueba('la foto de la devolución sólo se acepta si la subió PetGo', () => {
  // Con texto libre, un cliente podría guardar la URL de un servidor ajeno y la
  // app del dueño la pintaría como si fuera la prueba del paseo.
  const base = { receptor: 'dueno' as const };
  const valida = '/archivos/9dd13ef7-d491-4d0f-b27d-03aae8d47fef.png';

  assert.equal(devolucionSchema.safeParse({ ...base, fotoRuta: valida }).success, true);

  for (const mala of [
    'https://ajeno.com/foto.jpg',
    '/archivos/../../etc/passwd',
    '/archivos/cualquiera.png',
    'file:///var/mobile/foto.jpg',
    '',
  ]) {
    assert.equal(
      devolucionSchema.safeParse({ ...base, fotoRuta: mala }).success,
      false,
      mala,
    );
  }
});

prueba('regla 5 · el cuidador nunca alcanza finalizada avanzando', () => {
  // El único camino a `finalizada` es POST /confirm, del dueño. Y el botón de
  // avanzar ya no llega ni a `proceso` ni más allá: los dos traspasos del perro
  // piden prueba, así que lo único que avanza con un toque es `enCamino`.
  const accion = resolverAccionCuidador(
    sol({ estado: EstadoServicio.aceptada, cuidadorId: CUIDADOR }),
    CUIDADOR,
  );
  assert.equal(accion.siguiente, EstadoServicio.enCamino);
  assert.notEqual(accion.siguiente, EstadoServicio.finalizada);

  // Y desde `proceso` ni avanza ni cierra: lanza pidiendo la devolución.
  lanza(
    () =>
      resolverAccionCuidador(
        sol({ estado: EstadoServicio.proceso, cuidadorId: CUIDADOR }),
        CUIDADOR,
      ),
    409,
    'devolución',
  );
});

prueba('regla 7 · con awaitingConfirmation el cuidador queda bloqueado', () => {
  lanza(
    () =>
      resolverAccionCuidador(
        sol({
          estado: EstadoServicio.proceso,
          cuidadorId: CUIDADOR,
          awaitingConfirmation: true,
        }),
        CUIDADOR,
      ),
    409,
    'falta que el dueño',
  );
});

prueba('sólo el cuidador asignado avanza el estado', () => {
  const s = sol({ estado: EstadoServicio.aceptada, cuidadorId: CUIDADOR });
  lanza(() => resolverAccionCuidador(s, DUENO), 403, 'sólo el cuidador');
  lanza(() => resolverAccionCuidador(s, EXTRANO), 403, 'sólo el cuidador');
});

prueba('un servicio finalizado no se puede avanzar', () => {
  lanza(
    () =>
      resolverAccionCuidador(
        sol({ estado: EstadoServicio.finalizada, cuidadorId: CUIDADOR }),
        CUIDADOR,
      ),
    409,
    'ya está finalizado',
  );
});

prueba('regla 5 · sólo el dueño confirma, y sólo tras el fin del paseo', () => {
  const esperando = sol({
    estado: EstadoServicio.proceso,
    cuidadorId: CUIDADOR,
    awaitingConfirmation: true,
  });

  // El dueño sí puede: no lanza.
  exigirPuedeConfirmar(esperando, DUENO);

  lanza(() => exigirPuedeConfirmar(esperando, CUIDADOR), 403, 'sólo el dueño');
  lanza(() => exigirPuedeConfirmar(esperando, EXTRANO), 403, 'sólo el dueño');

  // Sin la bandera no hay nada que confirmar.
  lanza(
    () =>
      exigirPuedeConfirmar(
        sol({ estado: EstadoServicio.proceso, cuidadorId: CUIDADOR }),
        DUENO,
      ),
    409,
    'todavía no marcó',
  );

  // Y un servicio ya cerrado no se vuelve a cerrar.
  lanza(
    () =>
      exigirPuedeConfirmar(
        sol({ estado: EstadoServicio.finalizada, awaitingConfirmation: true }),
        DUENO,
      ),
    409,
    'ya está finalizado',
  );
});

prueba('regla 6 · ambas partes cancelan antes de un estado terminal', () => {
  for (const estado of [
    EstadoServicio.publicada,
    EstadoServicio.aceptada,
    EstadoServicio.enCamino,
    EstadoServicio.proceso,
  ]) {
    const s = sol({ estado, cuidadorId: CUIDADOR });
    exigirPuedeCancelar(s, DUENO);
    exigirPuedeCancelar(s, CUIDADOR);
  }

  // Un tercero no.
  lanza(
    () => exigirPuedeCancelar(sol({ cuidadorId: CUIDADOR }), EXTRANO),
    403,
    'no participas',
  );

  lanza(
    () => exigirPuedeCancelar(sol({ estado: EstadoServicio.finalizada }), DUENO),
    409,
    'ya está finalizado',
  );
});

// ── El traspaso del perro ───────────────────────────────────────────────────

prueba('hay entrega pendiente sólo con cuidador y el perro en casa', () => {
  for (const estado of [EstadoServicio.aceptada, EstadoServicio.enCamino]) {
    assert.equal(entregaPendiente(sol({ estado, cuidadorId: CUIDADOR })), true);
    // Sin cuidador no hay a quién entregarle nada.
    assert.equal(entregaPendiente(sol({ estado })), false);
  }

  for (const estado of [
    EstadoServicio.publicada,
    EstadoServicio.proceso,
    EstadoServicio.finalizada,
    EstadoServicio.cancelada,
    EstadoServicio.vencida,
  ]) {
    assert.equal(entregaPendiente(sol({ estado, cuidadorId: CUIDADOR })), false);
  }
});

prueba('regla 3 · el cuidador asignado puede intentar el código desde los dos estados', () => {
  for (const estado of [EstadoServicio.aceptada, EstadoServicio.enCamino]) {
    // `enCamino` es opcional: quien aparece en la puerta sin avisar entrega igual.
    exigirPuedeEntregar(sol({ estado, cuidadorId: CUIDADOR }), CUIDADOR);
  }

  const s = sol({ estado: EstadoServicio.enCamino, cuidadorId: CUIDADOR });
  lanza(() => exigirPuedeEntregar(s, DUENO), 403, 'sólo el cuidador');
  lanza(() => exigirPuedeEntregar(s, EXTRANO), 403, 'sólo el cuidador');

  lanza(
    () =>
      exigirPuedeEntregar(
        sol({ estado: EstadoServicio.proceso, cuidadorId: CUIDADOR }),
        CUIDADOR,
      ),
    409,
    'ya está en marcha',
  );
  lanza(
    () =>
      exigirPuedeEntregar(
        sol({ estado: EstadoServicio.finalizada, cuidadorId: CUIDADOR }),
        CUIDADOR,
      ),
    409,
    'ya terminó',
  );
});

prueba('regla 8 · al agotarse los intentos el código deja de servir', () => {
  const casi = sol({
    estado: EstadoServicio.enCamino,
    cuidadorId: CUIDADOR,
    intentosEntrega: INTENTOS_ENTREGA_MAX - 1,
  });
  // Con un intento de margen todavía se puede probar.
  assert.equal(codigoAgotado(casi), false);
  exigirPuedeEntregar(casi, CUIDADOR);

  const agotado = sol({
    estado: EstadoServicio.enCamino,
    cuidadorId: CUIDADOR,
    intentosEntrega: INTENTOS_ENTREGA_MAX,
  });
  assert.equal(codigoAgotado(agotado), true);
  lanza(() => exigirPuedeEntregar(agotado, CUIDADOR), 409, 'quedó bloqueado');
});

prueba('regla 8 · el respaldo del dueño está cerrado hasta que el código muera', () => {
  // Si estuviera abierto desde el principio, el código sobraría: bastaría con
  // pedirle al dueño que pulse y la prueba de presencia se perdería.
  lanza(
    () =>
      exigirPuedeConfirmarEntrega(
        sol({ estado: EstadoServicio.enCamino, cuidadorId: CUIDADOR }),
        DUENO,
      ),
    409,
    'dale tu código',
  );

  const agotado = sol({
    estado: EstadoServicio.enCamino,
    cuidadorId: CUIDADOR,
    intentosEntrega: INTENTOS_ENTREGA_MAX,
  });

  // Ahí sí, y sólo el dueño.
  exigirPuedeConfirmarEntrega(agotado, DUENO);
  lanza(() => exigirPuedeConfirmarEntrega(agotado, CUIDADOR), 403, 'sólo el dueño');
  lanza(() => exigirPuedeConfirmarEntrega(agotado, EXTRANO), 403, 'sólo el dueño');
});

prueba('el código son cuatro dígitos, ceros a la izquierda incluidos', () => {
  for (let i = 0; i < 200; i += 1) {
    assert.match(codigoEntrega(), /^\d{4}$/);
  }
});

// ── La tarifa ───────────────────────────────────────────────────────────────

/**
 * La tabla de la tarifa. **Está clavada igual en la suite de la app.**
 *
 * Es la red contra que las dos implementaciones se separen: el servidor calcula
 * el precio que se guarda y la app calcula la vista previa, y si cualquiera de
 * los dos deriva, su propia suite falla. Tener la misma regla en dos sitios ya
 * ha escondido tres fallos en este proyecto.
 *
 * Los números no son inventados: la escala la ancla el propio proyecto, que ya
 * trabajaba con Bs 25 la media hora y Bs 40 la hora, y coincide con el único
 * precio publicado que se encontró para Cercado — unos USD 5 la hora.
 */
const CASOS_TARIFA: {
  min: number;
  perros: readonly Tamano[];
  bs: number;
  porque: string;
}[] = [
  // Un perro: base 10 + medio boliviano por minuto, redondeado a 5.
  { min: 30, perros: [Tamano.pequeno], bs: 25, porque: 'media hora, un perro chico' },
  { min: 30, perros: [Tamano.mediano], bs: 25, porque: 'el tamaño sólo pesa en los grandes' },
  { min: 45, perros: [Tamano.mediano], bs: 35, porque: '32,5 redondea a 35' },
  { min: 60, perros: [Tamano.mediano], bs: 40, porque: 'la hora, que es el caso típico' },
  { min: 90, perros: [Tamano.mediano], bs: 55, porque: 'hora y media' },
  { min: 120, perros: [Tamano.mediano], bs: 70, porque: 'dos horas' },
  { min: 180, perros: [Tamano.mediano], bs: 100, porque: 'el paseo más largo que admite la barra' },

  // El tamaño: plano, Bs 5 por cada grande.
  { min: 60, perros: [Tamano.grande], bs: 45, porque: 'un grande suma 5, dure lo que dure' },
  { min: 180, perros: [Tamano.grande], bs: 105, porque: 'y sigue sumando 5 en tres horas' },

  // Perros extra: +30 % de la duración por cada uno después del primero.
  { min: 60, perros: [Tamano.mediano, Tamano.mediano], bs: 50, porque: '40 + 12 = 52 → 50' },
  { min: 60, perros: [Tamano.mediano, Tamano.grande], bs: 55, porque: 'los mismos 52 + 5 del grande' },
  { min: 90, perros: [Tamano.mediano, Tamano.mediano], bs: 70, porque: '55 + 16,5 = 71,5 → 70' },
  { min: 60, perros: [Tamano.pequeno, Tamano.pequeno, Tamano.pequeno], bs: 65, porque: 'tres chicos: 40 + 24' },
  { min: 180, perros: [Tamano.grande, Tamano.grande, Tamano.grande], bs: 175, porque: 'el tope realista: 100 + 60 + 15' },
];

prueba('la tarifa calcula el precio de la duración, los perros y el tamaño', () => {
  for (const caso of CASOS_TARIFA) {
    const salida = tarifar(
      caso.min,
      caso.perros.map((tamano) => ({ tamano })),
    );
    assert.equal(
      salida,
      caso.bs,
      `${caso.min} min con ${caso.perros.length} perro(s) → esperaba Bs ${caso.bs} (${caso.porque}), salió Bs ${salida}`,
    );
  }
});

prueba('todo precio de la tarifa es un múltiplo de 5 y crece con la duración', () => {
  // Múltiplo de 5 porque esto se paga en efectivo: las monedas son de 1, 2 y 5.
  // Y monótono porque un paseo más largo que otro no puede costar menos — una
  // tarifa que se invierte en algún tramo es una tarifa que nadie puede
  // explicar.
  for (const perros of [1, 2, 3, 5]) {
    const manada = Array.from({ length: perros }, () => ({ tamano: Tamano.mediano }));
    let anterior = 0;
    for (let min = 30; min <= 180; min += 15) {
      const precio = tarifar(min, manada);
      assert.equal(precio % 5, 0, `${min} min con ${perros}: Bs ${precio} no es múltiplo de 5`);
      assert.ok(precio > anterior, `${min} min con ${perros}: Bs ${precio} no supera Bs ${anterior}`);
      anterior = precio;
    }
  }
});

prueba('más perros y perros más grandes nunca abaratan el paseo', () => {
  const uno = tarifar(60, [{ tamano: Tamano.mediano }]);
  const dos = tarifar(60, [{ tamano: Tamano.mediano }, { tamano: Tamano.mediano }]);
  assert.ok(dos > uno, 'dos perros tienen que costar más que uno');

  const chico = tarifar(60, [{ tamano: Tamano.pequeno }]);
  const grande = tarifar(60, [{ tamano: Tamano.grande }]);
  assert.ok(grande > chico, 'un perro grande tiene que costar más que uno chico');
  assert.equal(chico, tarifar(60, [{ tamano: Tamano.mediano }]), 'chico y mediano pagan igual');

  // Sin mascotas no hay paseo: devuelve 0 y deja que el esquema lo rechace.
  assert.equal(tarifar(60, []), 0);
});

// ── La persona autorizada a recibir ─────────────────────────────────────────

prueba('el contacto de respaldo lo ven el dueño y el cuidador asignado', () => {
  const ASIGNADO = 'u-cuidador';

  // El dueño, siempre: es suyo.
  assert.equal(puedeVerAutorizado(Rol.dueno, null), true);
  assert.equal(puedeVerAutorizado(Rol.dueno, ASIGNADO), true);

  // El cuidador, sólo con el paseo ya asignado.
  assert.equal(puedeVerAutorizado(Rol.cuidador, ASIGNADO), true);

  // **Y aquí estuvo el casi-fallo.** La consulta de cercanas serializa
  // solicitudes publicadas diciendo que quien mira es un cuidador, porque el
  // mapa es suyo. Sin la condición del cuidador asignado, el teléfono de la
  // mamá de cualquier dueño habría viajado a todos los teléfonos que abrieran
  // esa pestaña.
  assert.equal(puedeVerAutorizado(Rol.cuidador, null), false);

  // Y un tercero no, en ningún caso.
  assert.equal(puedeVerAutorizado(null, ASIGNADO), false);
  assert.equal(puedeVerAutorizado(undefined, ASIGNADO), false);
  assert.equal(puedeVerAutorizado(null, null), false);
});

prueba('el autorizado de la solicitud gana al del perfil', () => {
  const delPerfil = {
    autorizadoNombre: null,
    autorizadoTelefono: null,
    autorizadoRelacion: null,
    dueno: {
      autorizadoNombre: 'Rosa',
      autorizadoTelefono: '+591 777 11 222',
      autorizadoRelacion: 'Mi mamá',
    },
  } as Parameters<typeof resolverAutorizado>[0];

  // Nulo en la solicitud quiere decir "usa el del perfil", no "nadie". Si
  // significara lo segundo, el dueño tendría que repetirlo en cada paseo.
  assert.deepEqual(resolverAutorizado(delPerfil), {
    nombre: 'Rosa',
    telefono: '+591 777 11 222',
    relacion: 'Mi mamá',
  });

  const reemplazado = {
    ...delPerfil,
    autorizadoNombre: 'Don Luis',
    autorizadoTelefono: '+591 700 00 111',
    autorizadoRelacion: 'El portero',
  } as Parameters<typeof resolverAutorizado>[0];

  assert.equal(resolverAutorizado(reemplazado)?.nombre, 'Don Luis');

  // Sin ninguno de los dos, no hay contacto.
  const ninguno = { ...delPerfil, dueno: undefined } as Parameters<typeof resolverAutorizado>[0];
  assert.equal(resolverAutorizado(ninguno), null);

  // Y el nombre es lo que decide: un teléfono suelto no sirve para buscar a nadie.
  const soloTelefono = {
    ...delPerfil,
    dueno: { autorizadoNombre: null, autorizadoTelefono: '+591 777', autorizadoRelacion: '' },
  } as Parameters<typeof resolverAutorizado>[0];
  assert.equal(resolverAutorizado(soloTelefono), null);
});

// ── El recorrido del paseo ──────────────────────────────────────────────────

prueba('regla 9 · sólo se comparte ubicación con el paseo en curso', () => {
  const enCurso = sol({ estado: EstadoServicio.proceso, cuidadorId: CUIDADOR });
  assert.equal(compartiendoUbicacion(enCurso), true);

  // Marcar el fin deja el estado en `proceso` pero el paseo terminó: seguir
  // leyendo el GPS sería rastrear a alguien que ya devolvió el perro.
  assert.equal(
    compartiendoUbicacion({ ...enCurso, awaitingConfirmation: true }),
    false,
  );

  for (const estado of [
    EstadoServicio.publicada,
    EstadoServicio.aceptada,
    EstadoServicio.enCamino,
    EstadoServicio.finalizada,
    EstadoServicio.cancelada,
    EstadoServicio.vencida,
  ]) {
    assert.equal(compartiendoUbicacion(sol({ estado, cuidadorId: CUIDADOR })), false, estado);
  }
});

prueba('regla 9 · sube posiciones el cuidador asignado y nadie más', () => {
  const enCurso = sol({ estado: EstadoServicio.proceso, cuidadorId: CUIDADOR });
  exigirPuedeCompartirUbicacion(enCurso, CUIDADOR);

  // Ni el dueño ni un tercero, aunque el paseo esté en curso.
  lanza(() => exigirPuedeCompartirUbicacion(enCurso, DUENO), 403, 'sólo el cuidador');
  lanza(() => exigirPuedeCompartirUbicacion(enCurso, EXTRANO), 403, 'sólo el cuidador');

  // Y el propio cuidador tampoco antes de tener al perro ni después de soltarlo.
  for (const estado of [EstadoServicio.enCamino, EstadoServicio.finalizada]) {
    lanza(
      () => exigirPuedeCompartirUbicacion(sol({ estado, cuidadorId: CUIDADOR }), CUIDADOR),
      409,
      'no está en curso',
    );
  }
});

const AVENIDA = { lat: -17.3935, lng: -66.157 };
const punto = (lat: number, lng: number, minutos: number): Punto => ({
  lat,
  lng,
  medidoEn: new Date(Date.UTC(2026, 9, 12, 15, minutos, 0)),
});

prueba('el recorrido descarta el temblor del GPS parado', () => {
  // Tres lecturas de un teléfono quieto: se mueven menos de un metro.
  const quieto = [
    punto(AVENIDA.lat, AVENIDA.lng, 0),
    punto(AVENIDA.lat + 0.000_01, AVENIDA.lng, 1),
    punto(AVENIDA.lat, AVENIDA.lng + 0.000_01, 2),
  ];

  // La primera entra —no hay con qué compararla— y las otras dos no.
  assert.equal(depurar(quieto, null).length, 1);

  // Y una que sí se movió de verdad pasa.
  const caminando = [...quieto, punto(AVENIDA.lat + 0.001, AVENIDA.lng, 3)];
  assert.equal(depurar(caminando, null).length, 2);
});

prueba('el umbral de movimiento sale de la precisión de cada lectura', () => {
  // La regla: un movimiento menor que la incertidumbre del propio GPS no es un
  // movimiento. Con quince metros de error, ocho metros caben dentro del error.
  assert.equal(umbralDeMovimiento(15), 15);
  assert.equal(umbralDeMovimiento(30), 30);

  // Con señal buena se suelta hasta el suelo, que es el mínimo absoluto: por
  // debajo, ningún GPS de teléfono distingue un paso de su ruido.
  assert.equal(umbralDeMovimiento(3), METROS_MINIMOS_ENTRE_PUNTOS);
  assert.equal(umbralDeMovimiento(0), METROS_MINIMOS_ENTRE_PUNTOS);

  // Sin precisión reportada no se puede medir la duda: se asume la mejor.
  assert.equal(umbralDeMovimiento(null), METROS_MINIMOS_ENTRE_PUNTOS);
  assert.equal(umbralDeMovimiento(undefined), METROS_MINIMOS_ENTRE_PUNTOS);
});

prueba('con mala señal el recorrido exige moverse más', () => {
  // Doce metros hacia el norte: ~0,000108 grados de latitud.
  const DOCE_METROS = 0.000_108;
  const paso = (precision: number) => [
    { ...punto(AVENIDA.lat, AVENIDA.lng, 0), precision },
    { ...punto(AVENIDA.lat + DOCE_METROS, AVENIDA.lng, 1), precision },
  ];

  // Con señal limpia, doce metros son movimiento y entran los dos puntos.
  assert.equal(depurar(paso(4), null).length, 2);

  // Con veinte metros de error, esos mismos doce caben dentro del ruido: el
  // segundo punto se descarta y la línea no inventa una curva que no hubo.
  assert.equal(depurar(paso(20), null).length, 1);
});

prueba('el recorrido ordena el lote y no vuelve atrás', () => {
  // El teléfono acumula sin cobertura y sube desordenado.
  const revuelto = [
    punto(AVENIDA.lat + 0.002, AVENIDA.lng, 2),
    punto(AVENIDA.lat, AVENIDA.lng, 0),
    punto(AVENIDA.lat + 0.001, AVENIDA.lng, 1),
  ];

  const salida = depurar(revuelto, null);
  assert.equal(salida.length, 3);
  // Ordenado por instante de lectura, que es como se dibuja la línea.
  assert.deepEqual(
    salida.map((p) => p.medidoEn.getTime()),
    [...salida].map((p) => p.medidoEn.getTime()).sort((a, b) => a - b),
  );

  // Reenviar el mismo lote no añade nada: todo es anterior a lo ya guardado.
  const ultimo = { ...salida.at(-1)!, medidoEn: salida.at(-1)!.medidoEn };
  assert.equal(depurar(revuelto, ultimo).length, 0);
});

prueba('la distancia entre dos puntos sale en metros creíbles', () => {
  // Una milésima de grado de longitud en Cochabamba son unos 106 m.
  const metros = metrosEntre(AVENIDA, { lat: AVENIDA.lat, lng: AVENIDA.lng + 0.001 });
  assert.ok(metros > 100 && metros < 112, `esperaba ~106 m, salió ${metros.toFixed(1)}`);

  // El mismo punto contra sí mismo no se movió, y eso es lo que mira el filtro.
  assert.equal(metrosEntre(AVENIDA, AVENIDA), 0);
  assert.ok(METROS_MINIMOS_ENTRE_PUNTOS > 0);
});

prueba('el código compara ignorando los espacios de alrededor', () => {
  assert.equal(coincideCodigo('4821', '4821'), true);
  assert.equal(coincideCodigo('4821', ' 4821 '), true);
  assert.equal(coincideCodigo('0042', '0042'), true);
  // "42" no es "0042": los cuatro dígitos son parte del código.
  assert.equal(coincideCodigo('0042', '42'), false);
  assert.equal(coincideCodigo('4821', '4822'), false);
  // Sin código guardado nada coincide, ni la cadena vacía.
  assert.equal(coincideCodigo(null, ''), false);
  assert.equal(coincideCodigo(null, '0000'), false);
});

prueba('el interés sólo cabe en una solicitud publicada, libre y ajena', () => {
  exigirPuedeManifestarInteres(sol(), CUIDADOR);

  lanza(
    () => exigirPuedeManifestarInteres(sol(), DUENO),
    403,
    'tu propia solicitud',
  );

  lanza(
    () =>
      exigirPuedeManifestarInteres(
        sol({ estado: EstadoServicio.aceptada, cuidadorId: 'otro' }),
        CUIDADOR,
      ),
    409,
    'ya tiene cuidador',
  );
});

prueba('el conflicto de solicitud ya tomada lleva la clave que la app pinta', () => {
  try {
    exigirPuedeManifestarInteres(sol({ cuidadorId: 'otro' }), CUIDADOR);
    assert.fail('esperaba un conflicto');
  } catch (error) {
    assert.ok(error instanceof ErrorHttp);
    assert.equal(error.clave, 'yaTomada');
  }
});

prueba('el dueño elige cuidador sólo mientras siga publicada', () => {
  exigirPuedeAceptarInteresado(sol(), DUENO);
  lanza(() => exigirPuedeAceptarInteresado(sol(), CUIDADOR), 403, 'sólo el dueño');
  lanza(
    () => exigirPuedeAceptarInteresado(sol({ estado: EstadoServicio.aceptada }), DUENO),
    409,
    'ya tiene cuidador',
  );
});

prueba('hay hilo de chat en cuanto hay cuidador asignado', () => {
  assert.equal(tieneConversacion(sol({ cuidadorId: CUIDADOR })), true);
  assert.equal(tieneConversacion(sol()), false);

  const s = sol({ cuidadorId: CUIDADOR });
  assert.equal(exigirParticipante(s, DUENO), Rol.dueno);
  assert.equal(exigirParticipante(s, CUIDADOR), Rol.cuidador);
  lanza(() => exigirParticipante(s, EXTRANO), 403, 'no participas');
});

console.log('\nEtiquetas que consume la app\n');

prueba('los nombres de mascota se unen por " y "', () => {
  assert.equal(unirNombres(['Rocco']), 'Rocco');
  assert.equal(unirNombres(['Rocco', 'Luna']), 'Rocco y Luna');
  assert.equal(unirNombres(['Rocco', 'Luna', 'Kira']), 'Rocco, Luna y Kira');
  assert.equal(unirNombres([]), '');
});

prueba('pluralización en español', () => {
  assert.equal(plural(1, 'mascota', 'mascotas'), '1 mascota');
  assert.equal(plural(2, 'mascota', 'mascotas'), '2 mascotas');
  assert.equal(plural(0, 'solicitud', 'solicitudes'), '0 solicitudes');
});

prueba('el verbo concuerda con cuántos son, sin número delante', () => {
  // Las dos direcciones, y a propósito: el aviso de "Paseo iniciado" tenía el
  // plural clavado y con un solo perro decía "Rocco ya están contigo". Pasó
  // desapercibido porque el paseo que se probaba a mano llevaba siempre dos.
  assert.equal(concuerda(1, 'está', 'están'), 'está');
  assert.equal(concuerda(2, 'está', 'están'), 'están');
  assert.equal(concuerda(3, 'está', 'están'), 'están');

  // Cero va en plural, igual que en `plural`: "0 solicitudes".
  assert.equal(concuerda(0, 'está', 'están'), 'están');
});

prueba('montos y distancias con la convención boliviana', () => {
  assert.equal(bolivianos(45), 'Bs 45');
  assert.equal(distancia(600), '600 m');
  assert.equal(distancia(1200), '1,2 km');
  assert.equal(distanciaLarga(600), 'a 600 m del punto de recogida');
});

prueba('cuánto falta se dice en palabras, y calla cuando no aporta', () => {
  const ahora = new Date('2026-10-08T12:00:00.000Z');
  const dentroDe = (min: number) => new Date(ahora.getTime() + min * 60_000);

  assert.equal(faltaPara(dentroDe(40), ahora), 'Empieza en 40 min');
  assert.equal(faltaPara(dentroDe(59), ahora), 'Empieza en 59 min');
  assert.equal(faltaPara(dentroDe(60), ahora), 'Empieza en 1 h');
  assert.equal(faltaPara(dentroDe(23 * 60), ahora), 'Empieza en 23 h');
  assert.equal(faltaPara(dentroDe(0), ahora), 'Empieza ahora');

  // A más de un día la fecha lo dice mejor que un "en 53 h", y en el pasado no
  // hay nada que anunciar: el barrido ya se encarga de eso.
  assert.equal(faltaPara(dentroDe(24 * 60), ahora), null);
  assert.equal(faltaPara(dentroDe(-5), ahora), null);
});

prueba('vencida es terminal, como finalizada y cancelada', () => {
  // Que sea terminal es lo que impide que un cuidador se ofrezca a algo cuya
  // hora ya pasó, y lo que cierra sus hilos de chat.
  assert.ok(esTerminal(EstadoServicio.vencida));
  assert.ok(esTerminal(EstadoServicio.cancelada));
  assert.ok(esTerminal(EstadoServicio.finalizada));
  assert.ok(!esTerminal(EstadoServicio.publicada));

  // Y no está en la secuencia: no se llega a ella avanzando, la pone el
  // barrido del servidor.
  assert.ok(!(SECUENCIA as readonly EstadoServicio[]).includes(EstadoServicio.vencida));
});

prueba('un correo con ñ o tilde se rechaza diciendo por qué', () => {
  const probar = (correo: string) =>
    registroSchema.safeParse({
      nombre: 'Juan Perez',
      correo,
      telefono: '70000000',
      clave: 'petgo1234',
      rol: 'dueno',
    });

  // Gmail y los demás no admiten ñ ni tildes, así que estos correos no existen.
  // Lo que se comprueba aquí es que el motivo se diga, no sólo que se rechacen:
  // "no es válido" a quien acaba de escribir su nombre con ñ no le dice nada.
  for (const correo of ['dueño@gmail.com', 'josé@gmail.com', 'maría.perez@gmail.com']) {
    const r = probar(correo);
    assert.equal(r.success, false, correo);
    assert.match(r.error!.issues[0]!.message, /ñ ni tildes/, correo);
  }

  // Y el formato sigue avisando por su cuenta cuando el problema es otro.
  assert.match(probar('juan@gmail').error!.issues[0]!.message, /correo electrónico válido/);

  assert.equal(probar('dueno@gmail.com').success, true);
  assert.equal(probar('thomas.mrez2002@gmail.com').success, true);
});

prueba('la edad y el peso se guardan con su unidad, sin duplicarla', () => {
  // El formulario pide sólo el número; la unidad la pone el servidor, que es
  // quien guarda. La lista de mascotas pinta `raza · edad` tal cual.
  assert.equal(conUnidadEdad('5'), '5 años');
  assert.equal(conUnidadEdad('1'), '1 año', 'singular');
  assert.equal(conUnidadPeso('10'), '10 kg');
  assert.equal(conUnidadPeso('1'), '1 kg', 'la abreviatura no se pluraliza');

  // Lo que ya trae unidad no se toca: los datos del seed vienen así.
  assert.equal(conUnidadEdad('3 años'), '3 años');
  assert.equal(conUnidadPeso('18 kg'), '18 kg');

  // Y lo que no es un número se respeta: añadirle "años" sería inventárselo.
  assert.equal(conUnidadEdad('cachorro'), 'cachorro');
  assert.equal(conUnidadEdad('6 meses'), '6 meses');

  assert.equal(conUnidadPeso('7,5'), '7,5 kg', 'con coma decimal');
});

prueba('la duración se dice en horas cuando pasa de una', () => {
  assert.equal(duracion(30), '30 min');
  assert.equal(duracion(45), '45 min');
  assert.equal(duracion(60), '1 h');
  assert.equal(duracion(90), '1 h 30 min');
  assert.equal(duracion(120), '2 h');
  assert.equal(duracion(180), '3 h');
});

prueba('la forma de pago acepta la etiqueta de la app y el valor crudo', () => {
  // Mismo criterio que sexo y tamaño: la app manda lo que el usuario ve, y la
  // traducción vive en el servidor. Fue justo esta costura la que devolvió 400
  // doce veces al registrar una mascota.
  for (const entrada of ['Efectivo', 'efectivo', 'EFECTIVO']) {
    assert.equal(valorMetodoPago(entrada), 'efectivo', String(entrada));
  }
  for (const entrada of ['QR', 'qr', 'Qr']) {
    assert.equal(valorMetodoPago(entrada), 'qr', String(entrada));
  }

  // Lo que no reconoce lo deja pasar, para que falle el enum con su mensaje.
  assert.equal(valorMetodoPago('tarjeta'), 'tarjeta');

  // Y de vuelta, para pintarlo. "QR" en mayúsculas: es una sigla.
  assert.equal(etiquetaMetodoPago('efectivo'), 'Efectivo');
  assert.equal(etiquetaMetodoPago('qr'), 'QR');
});

prueba('una solicitud sin forma de pago se publica en efectivo', () => {
  // Es la lectura correcta de lo que no se dice: hasta ahora la app prometía
  // que el pago se entregaba en efectivo al cuidador.
  const base = {
    mascotaIds: ['11111111-1111-4111-8111-111111111111'],
    fechaHora: new Date(Date.now() + 86_400_000).toISOString(),
    duracionMin: 60,
    direccion: 'Av. América #1204',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
  };

  assert.equal(crearSolicitudSchema.parse(base).metodoPago, 'efectivo');
  assert.equal(
    crearSolicitudSchema.parse({ ...base, metodoPago: 'QR' }).metodoPago,
    'qr',
  );
  // Y una forma que no existe se rechaza.
  assert.equal(crearSolicitudSchema.safeParse({ ...base, metodoPago: 'tarjeta' }).success, false);
});

prueba('la duración de una solicitud tiene que caer en la rejilla', () => {
  // La barra de la app no puede producir otra cosa, pero el servidor no da por
  // bueno nada que venga del cliente: esta es la comprobación que lo impide.
  const base = {
    mascotaIds: ['3f4e6d1a-0b2c-4d5e-8f90-a1b2c3d4e5f6'],
    fechaHora: new Date(Date.now() + 60 * 60 * 1000),
    pagoBs: 45,
    direccion: 'Av. América 123',
    zona: 'Cercado, Cochabamba',
    lat: -17.39,
    lng: -66.16,
    notas: '',
  };
  const valida = (duracionMin: number) =>
    crearSolicitudSchema.safeParse({ ...base, duracionMin }).success;

  assert.ok(valida(DURACION_MIN));
  assert.ok(valida(DURACION_MAX));
  assert.ok(valida(45), 'los 45 minutos de los chips viejos siguen valiendo');
  assert.ok(valida(120));
  assert.ok(!valida(DURACION_MIN - DURACION_PASO), 'por debajo del mínimo');
  assert.ok(!valida(DURACION_MAX + DURACION_PASO), 'por encima del máximo');
  assert.ok(!valida(50), 'fuera de la rejilla de quince minutos');
});

prueba('los tres tramos de duración parten la rejilla sin huecos ni solapes', () => {
  // La misma comprobación existe en la app, sobre su propia copia de esta
  // traducción. Están las dos a propósito: si una se mueve sin la otra, el
  // adaptador simulado y la API devuelven listas distintas para el mismo chip.
  const tramos = CHIP_DURACION.filter((c) => c !== 'Todas');
  for (let m = DURACION_MIN; m <= DURACION_MAX; m += DURACION_PASO) {
    const encajan = tramos.filter((chip) => {
      const t = tramoDuracion(chip)!;
      return m >= t.minimo && (t.maximo == null || m <= t.maximo);
    });
    assert.equal(encajan.length, 1, `${m} min encaja en ${encajan.length} tramos`);
  }
  assert.equal(tramoDuracion('Todas'), null);
});

prueba('la etiqueta de usuario concuerda en género', () => {
  assert.equal(metaUsuario('Camila Vargas', 'dueno', null), 'Dueña de mascota');
  assert.equal(metaUsuario('Javier Terceros', 'dueno', null), 'Dueño de mascota');
  assert.equal(metaUsuario('Diego Rojas', 'cuidador', 34), 'Cuidador · 34 paseos');
  assert.equal(metaUsuario('Ana Peredo', 'cuidador', 12), 'Cuidadora · 12 paseos');
  assert.equal(metaUsuario('Ana Peredo', 'cuidador', 1), 'Cuidadora · 1 paseo');
  assert.equal(primerNombre('Camila Vargas'), 'Camila');
});

console.log('\nFechas en hora de Bolivia\n');

prueba('la hora se lee en UTC−4, no en la del servidor', () => {
  // 2026-08-27T21:30:00Z son las 17:30 en Cochabamba.
  const instante = new Date('2026-08-27T21:30:00.000Z');
  assert.equal(hora(instante), '17:30');
});

prueba('un paseo nocturno no salta de día por culpa de UTC', () => {
  // 2026-08-27T02:00:00Z son las 22:00 del 26 en Bolivia: sigue siendo "ayer"
  // respecto al 27, no "hoy". Calculado en UTC diría lo contrario.
  const instante = new Date('2026-08-27T02:00:00.000Z');
  const referencia = new Date('2026-08-27T16:00:00.000Z'); // mediodía en Bolivia
  assert.equal(diaRelativo(instante, referencia), 'Ayer');
  assert.equal(hora(instante), '22:00');
});

prueba('"Hoy · 17:30" es la etiqueta de fecha principal', () => {
  const instante = new Date('2026-08-27T21:30:00.000Z');
  const referencia = new Date('2026-08-27T16:00:00.000Z');
  assert.equal(fechaHora(instante, referencia), 'Hoy · 17:30');
});

prueba('el inicio del día boliviano son las 04:00 UTC', () => {
  const instante = new Date('2026-08-27T21:30:00.000Z');
  assert.equal(inicioDelDia(instante).toISOString(), '2026-08-27T04:00:00.000Z');
});

prueba('la lista de conversaciones muestra hora hoy y día si no', () => {
  const referencia = new Date('2026-08-27T16:00:00.000Z'); // mediodía en Bolivia
  assert.equal(horaODia(new Date('2026-08-27T21:35:00.000Z'), referencia), '17:35');
  assert.equal(horaODia(new Date('2026-08-26T21:35:00.000Z'), referencia), 'Ayer');
});

prueba('la antigüedad de una notificación se lee en palabras', () => {
  const ahora = new Date('2026-08-27T16:00:00.000Z');
  assert.equal(haceCuanto(new Date('2026-08-27T15:55:00.000Z'), ahora), 'Hace 5 min');
  assert.equal(haceCuanto(new Date('2026-08-27T13:00:00.000Z'), ahora), 'Hace 3 h');
  assert.equal(haceCuanto(new Date('2026-08-27T15:59:40.000Z'), ahora), 'Ahora');
  assert.match(haceCuanto(new Date('2026-08-25T13:00:00.000Z'), ahora), /· \d{2}:\d{2}$/);
});

console.log('\nEl horario del cuidador y sus huecos\n');

/** Atajo para escribir tramos sin ruido: `tr(8, 12)` son las 08:00 a las 12:00. */
const tr = (desdeH: number, hastaH: number): Tramo => ({
  desdeMin: desdeH * 60,
  hastaMin: hastaH * 60,
});

prueba('el tramo mínimo es el paseo más corto que se puede pedir', () => {
  // **Esto es el ancla de las dos constantes.** `TRAMO_MINIMO_MIN` vive en
  // `domain/horario.ts` y `DURACION_MIN` en `modules/requests`, separadas
  // porque el dominio no puede depender de un módulo sin invertir las capas.
  // Si alguien mueve una, esta comprobación cae: un tramo más corto que el
  // paseo más corto es disponibilidad que el buscador nunca podría ofrecer.
  assert.equal(TRAMO_MINIMO_MIN, DURACION_MIN);
});

prueba('un horario normal se ordena y se deja igual', () => {
  assert.deepEqual(normalizarDia([tr(14, 18), tr(8, 12)]), [tr(8, 12), tr(14, 18)]);
});

prueba('los tramos que se solapan se funden en uno', () => {
  // Quien declara esto no se equivoca: dice 08:00–14:00 de dos maneras.
  assert.deepEqual(normalizarDia([tr(8, 12), tr(11, 14)]), [tr(8, 14)]);
  assert.deepEqual(normalizarDia([tr(8, 18), tr(10, 12)]), [tr(8, 18)]);
});

prueba('los tramos que se tocan en el borde también se funden', () => {
  // Y esto es lo que de verdad importa que se funda: sin fundir, un paseo de
  // 11:30 a 12:30 no cabría en ninguno de los dos, aunque el cuidador esté
  // disponible de 08:00 a 15:00 de un tirón.
  assert.deepEqual(normalizarDia([tr(8, 12), tr(12, 15)]), [tr(8, 15)]);
  assert.deepEqual(huecosQueCaben(normalizarDia([tr(8, 12), tr(12, 15)]), 60).length, 1);
});

prueba('un horario vacío es válido: el cuidador no se ofrece a nada', () => {
  assert.deepEqual(normalizarDia([]), []);
});

prueba('los tramos imposibles se rechazan con un mensaje en español', () => {
  lanza(() => normalizarDia([{ desdeMin: 720, hastaMin: 480 }]), 422, 'termina antes de empezar');
  lanza(() => normalizarDia([{ desdeMin: 600, hastaMin: 600 }]), 422, 'termina antes de empezar');
  lanza(() => normalizarDia([{ desdeMin: -60, hastaMin: 120 }]), 422, 'salirse del día');
  lanza(() => normalizarDia([{ desdeMin: 1380, hastaMin: 1500 }]), 422, 'salirse del día');
  lanza(() => normalizarDia([{ desdeMin: 480, hastaMin: 495 }]), 422, 'al menos 30 minutos');
  lanza(() => normalizarDia([{ desdeMin: 480.5, hastaMin: 720 }]), 422, 'minutos enteros');
});

prueba('un tramo de exactamente el mínimo se acepta', () => {
  // El borde, en la dirección que cuenta: 30 minutos justos sí valen.
  const justo = { desdeMin: 480, hastaMin: 480 + TRAMO_MINIMO_MIN };
  assert.deepEqual(normalizarDia([justo]), [justo]);
});

prueba('el día entero es un tramo válido', () => {
  assert.deepEqual(normalizarDia([{ desdeMin: 0, hastaMin: MINUTOS_POR_DIA }]), [
    { desdeMin: 0, hastaMin: MINUTOS_POR_DIA },
  ]);
});

prueba('un paseo en medio de la mañana parte el hueco en dos', () => {
  assert.deepEqual(restar([tr(8, 14)], [tr(10, 11)]), [tr(8, 10), tr(11, 14)]);
});

prueba('un paseo que no toca el horario no quita nada', () => {
  assert.deepEqual(restar([tr(8, 12)], [tr(15, 16)]), [tr(8, 12)]);
  // Y el que acaba justo donde empieza el tramo tampoco: `hastaMin` es
  // exclusivo, así que tocarse no es solaparse.
  assert.deepEqual(restar([tr(8, 12)], [tr(6, 8)]), [tr(8, 12)]);
});

prueba('un paseo que cubre el horario entero lo deja sin huecos', () => {
  assert.deepEqual(restar([tr(8, 12)], [tr(7, 13)]), []);
  assert.deepEqual(restar([tr(8, 12)], [tr(8, 12)]), []);
});

prueba('un paseo recorta por el lado por el que entra', () => {
  assert.deepEqual(restar([tr(8, 12)], [tr(7, 9)]), [tr(9, 12)]);
  assert.deepEqual(restar([tr(8, 12)], [tr(11, 13)]), [tr(8, 11)]);
});

prueba('varios paseos se restan todos, en cualquier orden', () => {
  const horario = [tr(8, 20)];
  const ocupados = [tr(15, 16), tr(9, 10), tr(12, 13)];
  const esperado = [tr(8, 9), tr(10, 12), tr(13, 15), tr(16, 20)];

  assert.deepEqual(restar(horario, ocupados), esperado);
  // El orden de entrada no puede cambiar el resultado: `restar` normaliza los
  // dos lados antes de operar.
  assert.deepEqual(restar(horario, [...ocupados].reverse()), esperado);
});

prueba('restar sobre varios tramos del día respeta cada uno', () => {
  assert.deepEqual(restar([tr(8, 12), tr(14, 18)], [tr(10, 15)]), [tr(8, 10), tr(15, 18)]);
});

prueba('el margen de traslado bloquea a los dos lados del paseo', () => {
  // Un paseo de 09:00 a 10:00 no deja empezar otro a las 10:00: hay que
  // devolver un perro, llegar a otra casa y recoger al siguiente.
  assert.deepEqual(conMargen(tr(9, 10)), {
    desdeMin: 9 * 60 - MARGEN_ENTRE_PASEOS_MIN,
    hastaMin: 10 * 60 + MARGEN_ENTRE_PASEOS_MIN,
  });
});

prueba('el margen se recorta en los extremos del día', () => {
  // Sin recortar, un paseo de las 00:00 daría un `desdeMin` negativo y
  // `restar` compararía números que no están en la misma escala.
  assert.equal(conMargen({ desdeMin: 0, hastaMin: 60 }).desdeMin, 0);
  assert.equal(
    conMargen({ desdeMin: MINUTOS_POR_DIA - 60, hastaMin: MINUTOS_POR_DIA }).hastaMin,
    MINUTOS_POR_DIA,
  );
});

prueba('el margen es lo que convierte un hueco aparente en ninguno', () => {
  // El caso que justifica el margen entero: el cuidador tiene libre de 08:00 a
  // 12:00 y un paseo de 09:00 a 10:00. Sin margen quedarían dos huecos de una
  // y de dos horas; con margen, uno de media y otro de hora y media.
  const libres = restar([tr(8, 12)], [conMargen(tr(9, 10))]);
  assert.deepEqual(libres, [{ desdeMin: 480, hastaMin: 510 }, { desdeMin: 630, hastaMin: 720 }]);

  // Y un paseo de hora y media ya no cabe en ninguno de los dos.
  assert.deepEqual(huecosQueCaben(libres, 90), [{ desdeMin: 630, hastaMin: 720 }]);
  assert.deepEqual(huecosQueCaben(libres, 120), []);
});

prueba('sólo se ofrecen los huecos donde el paseo cabe', () => {
  const libres = [tr(8, 9), tr(10, 13)];
  assert.deepEqual(huecosQueCaben(libres, 60), libres);
  assert.deepEqual(huecosQueCaben(libres, 90), [tr(10, 13)]);
  assert.deepEqual(huecosQueCaben(libres, 180), [tr(10, 13)]);
  assert.deepEqual(huecosQueCaben(libres, 181), []);
});

prueba('el hueco se ofrece entero, no partido en porciones', () => {
  // Al dueño se le enseña "10:00 a 13:00, 3 h libres" y él elige a qué hora
  // empieza. Partirlo en tres bloques de una hora daría horas de inicio
  // arbitrarias y esconderia que el hueco es más grande.
  assert.deepEqual(huecosQueCaben([tr(10, 13)], 60), [tr(10, 13)]);
});

prueba('el buscador contesta "¿puedes empezar a las 10:00?"', () => {
  const libres = [tr(9, 12), tr(15, 18)];

  // Lo que queda **desde** la hora pedida, no el bloque entero: el dueño ya
  // decidió cuándo empieza, y lo que le falta saber es hasta cuándo estirar.
  assert.deepEqual(huecoDesdeLaHora(libres, 10 * 60, 60), { desdeMin: 600, hastaMin: 720 });
  assert.deepEqual(huecoDesdeLaHora(libres, 9 * 60, 60), { desdeMin: 540, hastaMin: 720 });
  assert.deepEqual(huecoDesdeLaHora(libres, 16 * 60, 60), { desdeMin: 960, hastaMin: 1080 });

  // Entre los dos bloques no hay nada: a esa hora, no.
  assert.equal(huecoDesdeLaHora(libres, 13 * 60, 60), null, 'cae en el hueco entre bloques');
  assert.equal(huecoDesdeLaHora(libres, 8 * 60, 60), null, 'antes de empezar');
  assert.equal(huecoDesdeLaHora(libres, 20 * 60, 60), null, 'después de acabar');

  // El borde de arriba es exclusivo: a las 12:00 el bloque ya terminó.
  assert.equal(huecoDesdeLaHora(libres, 12 * 60, 30), null, 'justo al cerrar');

  // Y si cae tan al final que el paseo no entra, también es no — para quien
  // pregunta los dos casos son el mismo.
  assert.equal(huecoDesdeLaHora(libres, 11 * 60 + 45, 30), null, 'quedan 15 min');
  assert.deepEqual(
    huecoDesdeLaHora(libres, 11 * 60 + 30, 30),
    { desdeMin: 690, hastaMin: 720 },
    'media hora justa sí entra',
  );

  assert.equal(huecoDesdeLaHora([], 10 * 60, 30), null, 'sin huecos, nada');
});

prueba('solapan y recortar, que es lo que recorta el pasado de hoy', () => {
  assert.ok(solapan(tr(8, 12), tr(11, 14)));
  assert.ok(!solapan(tr(8, 12), tr(12, 14)), 'tocarse no es solaparse');

  // Es lo que usa la proyección para que, a las 10:00, un horario de 08:00 a
  // 14:00 siga ofreciendo de 10:00 a 14:00 en vez de descartarse entero.
  assert.deepEqual(recortar(tr(8, 20), tr(12, 18)), { desdeMin: 720, hastaMin: 1080 });
  assert.deepEqual(recortar(tr(8, 11), tr(12, 18)), null, 'fuera de la ventana, nada');
});

prueba('la hora se lee en reloj de Cochabamba, no del servidor', () => {
  // 02:00 UTC son las 22:00 del día anterior en Bolivia. Es el caso que
  // rompería un cálculo hecho con los getters locales o directamente en UTC, y
  // el que decide si un paseo nocturno cae en el día correcto del horario.
  const instante = new Date('2026-10-20T02:00:00.000Z');
  assert.equal(minutosDelDia(instante), 22 * 60);
  assert.equal(diaSemanaDe(instante), 1, 'en Bolivia sigue siendo lunes');

  // Y a mediodía no hay ambigüedad posible.
  const mediodia = new Date('2026-10-20T16:00:00.000Z');
  assert.equal(minutosDelDia(mediodia), 12 * 60);
  assert.equal(diaSemanaDe(mediodia), 2, 'martes');
});

prueba('el tramo que ocupa un paseo sale de su hora y su duración', () => {
  // Martes 20 de octubre, 10:00 de Cochabamba.
  const paseo = tramoDelPaseo(new Date('2026-10-20T14:00:00.000Z'), 90);
  assert.deepEqual(paseo, { diaSemana: 2, desdeMin: 600, hastaMin: 690 });
});

prueba('un paseo que cruzaría la medianoche se recorta a su día', () => {
  // Las 23:00 más tres horas. Se queda en 24:00 en vez de desbordar a 1620,
  // que dejaría a `restar` comparando minutos de dos días distintos.
  const paseo = tramoDelPaseo(new Date('2026-10-21T03:00:00.000Z'), 180);
  assert.equal(paseo.desdeMin, 23 * 60);
  assert.equal(paseo.hastaMin, MINUTOS_POR_DIA);
});

prueba('instanteDe es la vuelta: del minuto del día al instante real', () => {
  const medianoche = inicioDelDia(new Date('2026-10-20T14:00:00.000Z'));
  const alas10 = instanteDe(medianoche, 600);
  assert.equal(minutosDelDia(alas10), 600);
  assert.equal(alas10.toISOString(), '2026-10-20T14:00:00.000Z');
});

prueba('unir deja en paz lo que ya está ordenado y separado', () => {
  const sueltos = [tr(8, 10), tr(12, 14), tr(16, 18)];
  assert.deepEqual(unir(sueltos), sueltos);
  assert.deepEqual(unir([]), []);
});

prueba('los minutos se leen como hora para los mensajes', () => {
  assert.equal(minutosAHora(0), '00:00');
  assert.equal(minutosAHora(480), '08:00');
  assert.equal(minutosAHora(755), '12:35');
  assert.equal(minutosAHora(MINUTOS_POR_DIA), '24:00');
});

console.log('\nEl cobro simulado por QR\n');

/** Una solicitud lista para cobrar: devolución registrada y sin pagar. */
const cobrable = (over: Partial<SolicitudParaCobro> = {}): SolicitudParaCobro => ({
  estado: EstadoServicio.proceso,
  awaitingConfirmation: true,
  duenoId: DUENO,
  cuidadorId: CUIDADOR,
  intentosEntrega: 0,
  metodoPago: MetodoPago.qr,
  pagoBs: 50,
  cobroNonce: null,
  pagado: false,
  ...over,
});

prueba('el QR dice en su propio texto que es una simulación', () => {
  const carga = cargaQr({ solicitudId: 's-1', monto: 50, nonce: 'abc123' });

  // **Esto es la garantía de que nadie lo confunda, y es estructural.** El
  // esquema no es EMVCo ni el del BCB, así que una app de banco que lo escanee
  // no encuentra nada que hacer. Y el prefijo lo dice en cualquier sitio donde
  // alguien inspeccione la cadena, sin que haga falta explicarlo aparte.
  assert.ok(carga.startsWith(`${ESQUEMA_QR}://`));
  assert.match(carga, /^petgo-sim:\/\//);
  assert.ok(!carga.includes('00020101'), 'no puede parecerse a un payload EMVCo');
});

prueba('el QR lleva el monto dentro: nadie teclea la cifra', () => {
  const carga = cargaQr({ solicitudId: 's-1', monto: 50, nonce: 'abc123' });
  const leido = leerQr(carga);

  assert.deepEqual(leido, { solicitudId: 's-1', monto: 50, nonce: 'abc123' });
  assert.match(carga, new RegExp(`v=${VERSION_QR}`));
});

prueba('un QR que no es de PetGo se ignora sin ruido', () => {
  // La cámara va a leer códigos de productos y de facturas. Eso no es un error
  // del usuario, así que `leerQr` devuelve null y la app sigue escaneando.
  assert.equal(leerQr('https://www.google.com'), null);
  assert.equal(leerQr('00020101021226580014BR.GOV.BCB.PIX'), null, 'ni un payload real');
  assert.equal(leerQr('no es ni una url'), null);
  assert.equal(leerQr(''), null);
  // Y uno nuestro al que le falta algo tampoco pasa.
  assert.equal(leerQr('petgo-sim://pago/s-1?monto=50'), null, 'sin nonce');
  assert.equal(leerQr('petgo-sim://pago/?monto=50&nonce=x'), null, 'sin solicitud');
  assert.equal(leerQr('petgo-sim://pago/s-1?monto=0&nonce=x'), null, 'monto cero');
  assert.equal(leerQr('petgo-sim://pago/s-1?monto=-50&nonce=x'), null, 'monto negativo');
  assert.equal(leerQr('petgo-sim://otra/s-1?monto=50&nonce=x'), null, 'otra acción');
});

prueba('el testigo del cobro es de un solo uso y no se adivina', () => {
  const a = nonceCobro();
  const b = nonceCobro();

  assert.notEqual(a, b, 'dos cobros no comparten testigo');
  assert.match(a, /^[0-9a-f]{32}$/, '128 bits en hexadecimal');

  assert.ok(coincideNonce(a, a));
  assert.ok(coincideNonce(a, ` ${a} `), 'un espacio al pegar no invalida');
  assert.ok(!coincideNonce(a, b));
  assert.ok(!coincideNonce(null, a), 'sin cobro abierto nada coincide');
  assert.ok(!coincideNonce(a, ''), 'ni la cadena vacía');
  assert.ok(!coincideNonce(a, a.slice(0, 10)), 'ni un prefijo');
});

prueba('sólo el escaneo prueba algo; el botón y el efectivo no', () => {
  // Es la frontera que sostiene todo el capítulo: comprobado contra declarado.
  assert.equal(comprobado(ViaPago.escaneo), true);
  assert.equal(comprobado(ViaPago.boton), false, 'el respaldo sin cámara no prueba presencia');
  assert.equal(comprobado(ViaPago.efectivo), false, 'el efectivo es una declaración');
});

prueba('se cobra al devolver el perro, no antes', () => {
  // En efectivo se paga cuando el perro vuelve. La simulación no se inventa un
  // momento distinto sólo porque sea digital: cobrar por adelantado sería otro
  // producto, con depósitos y reembolsos.
  assert.equal(cobroAbierto(cobrable()), true);
  assert.equal(cobroAbierto(cobrable({ awaitingConfirmation: false })), false);
  assert.equal(cobroAbierto(cobrable({ estado: EstadoServicio.aceptada })), false);
  assert.equal(cobroAbierto(cobrable({ estado: EstadoServicio.enCamino })), false);
  assert.equal(cobroAbierto(cobrable({ pagado: true })), false);
});

prueba('el cuidador cobra, porque es quien recibe el dinero', () => {
  // PetGo no custodia fondos: el QR es del cuidador y el dinero va a su cuenta.
  assert.doesNotThrow(() => exigirPuedeCobrar(cobrable(), CUIDADOR));

  lanza(() => exigirPuedeCobrar(cobrable(), DUENO), 403, 'sólo el cuidador');
  lanza(() => exigirPuedeCobrar(cobrable(), EXTRANO), 403, 'sólo el cuidador');
  lanza(
    () => exigirPuedeCobrar(cobrable({ metodoPago: MetodoPago.efectivo }), CUIDADOR),
    409,
    'en efectivo',
  );
  lanza(() => exigirPuedeCobrar(cobrable({ pagado: true }), CUIDADOR), 409, 'ya está pagado');
  lanza(
    () => exigirPuedeCobrar(cobrable({ awaitingConfirmation: false }), CUIDADOR),
    409,
    'registra la devolución',
  );
});

prueba('el dueño paga, y la vía tiene que corresponder al método', () => {
  assert.doesNotThrow(() => exigirPuedePagar(cobrable(), DUENO, ViaPago.escaneo));
  assert.doesNotThrow(() => exigirPuedePagar(cobrable(), DUENO, ViaPago.boton));

  lanza(() => exigirPuedePagar(cobrable(), CUIDADOR, ViaPago.escaneo), 403, 'sólo el dueño');

  // Un registro que contradice a la solicitud es la clase de incoherencia que
  // después nadie sabe leer.
  lanza(() => exigirPuedePagar(cobrable(), DUENO, ViaPago.efectivo), 409, 'por QR');
  lanza(
    () => exigirPuedePagar(cobrable({ metodoPago: MetodoPago.efectivo }), DUENO, ViaPago.escaneo),
    409,
    'en efectivo',
  );

  const enEfectivo = cobrable({ metodoPago: MetodoPago.efectivo });
  assert.doesNotThrow(() => exigirPuedePagar(enEfectivo, DUENO, ViaPago.efectivo));
});

prueba('el pago bloquea el cierre sólo cuando es por QR', () => {
  // La asimetría es el punto: la app exige lo que puede comprobar. En efectivo
  // el dinero cambia de manos fuera de la app, y bloquear por algo que no se
  // puede verificar sólo dejaría servicios abiertos para siempre.
  assert.equal(faltaPagarParaCerrar(cobrable()), true);
  assert.equal(faltaPagarParaCerrar(cobrable({ pagado: true })), false);
  assert.equal(
    faltaPagarParaCerrar(cobrable({ metodoPago: MetodoPago.efectivo })),
    false,
    'el efectivo nunca bloquea',
  );

  lanza(() => exigirPagadoParaCerrar(cobrable()), 409, 'paga el QR');
  assert.doesNotThrow(() => exigirPagadoParaCerrar(cobrable({ pagado: true })));
  assert.doesNotThrow(() =>
    exigirPagadoParaCerrar(cobrable({ metodoPago: MetodoPago.efectivo })),
  );
});

console.log('\nLa calificación del cuidador\n');

const calificable = (
  over: Partial<SolicitudParaCalificar> = {},
): SolicitudParaCalificar => ({
  estado: EstadoServicio.finalizada,
  awaitingConfirmation: false,
  duenoId: DUENO,
  cuidadorId: CUIDADOR,
  intentosEntrega: 0,
  calificada: false,
  ...over,
});

prueba('la escala va de 1 a 5, y el umbral es coherente con ella', () => {
  assert.equal(ESTRELLAS_MIN, 1);
  assert.equal(ESTRELLAS_MAX, 5);

  // El umbral tiene que ser mayor que uno: con uno, publicar promedio sería
  // publicar la opinión de una sola persona llamándola nota.
  assert.ok(
    CALIFICACIONES_MINIMAS > 1,
    'un umbral de 1 convierte una opinión aislada en la nota del cuidador',
  );
});

prueba('sólo el dueño califica, y sólo con el servicio cerrado', () => {
  assert.equal(puedeCalificar(calificable(), DUENO), true);

  // El cuidador no se califica a sí mismo ni califica al dueño: no hay nota de
  // vuelta, y por eso el papel decide.
  assert.equal(puedeCalificar(calificable(), CUIDADOR), false);
  assert.equal(puedeCalificar(calificable(), EXTRANO), false);

  lanza(() => exigirPuedeCalificar(calificable(), CUIDADOR), 403, 'sólo el dueño');
  lanza(() => exigirPuedeCalificar(calificable(), EXTRANO), 403, 'sólo el dueño');
});

prueba('no se califica un paseo que todavía no terminó', () => {
  for (const estado of [
    EstadoServicio.publicada,
    EstadoServicio.propuesta,
    EstadoServicio.aceptada,
    EstadoServicio.enCamino,
    EstadoServicio.proceso,
  ]) {
    assert.equal(
      puedeCalificar(calificable({ estado }), DUENO),
      false,
      `${estado} no debería dejar calificar`,
    );
    lanza(() => exigirPuedeCalificar(calificable({ estado }), DUENO), 409, 'cierra el servicio');
  }

  // `proceso` con la devolución registrada tampoco: ahí lo que toca es cerrar.
  lanza(
    () =>
      exigirPuedeCalificar(
        calificable({ estado: EstadoServicio.proceso, awaitingConfirmation: true }),
        DUENO,
      ),
    409,
    'cierra el servicio',
  );
});

prueba('un paseo sin cuidador no tiene a quién calificar', () => {
  // Una solicitud puede acabar sin cuidador: se canceló antes de que nadie la
  // tomara, o la cuenta del cuidador se borró y `cuidadorId` quedó a nulo.
  const huerfana = calificable({ cuidadorId: null });
  assert.equal(puedeCalificar(huerfana, DUENO), false);
  lanza(() => exigirPuedeCalificar(huerfana, DUENO), 409, 'no tuvo cuidador');
});

prueba('una calificación por servicio, y no se cambia', () => {
  const yaDada = calificable({ calificada: true });
  assert.equal(puedeCalificar(yaDada, DUENO), false);

  // El índice único lo impediría igual, pero diciendo «unique constraint». Si
  // se pudiera cambiar después de que el cuidador la lea, la nota se
  // convertiría en moneda de cambio.
  lanza(() => exigirPuedeCalificar(yaDada, DUENO), 409, 'no se cambian');
});

prueba('el promedio no se publica por debajo del umbral', () => {
  assert.equal(promedio(5, 1), null, 'una sola opinión no es una nota');
  assert.equal(promedio(10, 2), null);

  // Y en el umbral justo sí. Es el caso que el seed deja montado.
  assert.equal(promedio(14, 3), 4.7, '(5+4+5)/3 redondeado a un decimal');
  assert.equal(promedio(15, 3), 5);
  assert.equal(promedio(3, 3), 1, 'el peor caso posible también se publica');
});

prueba('el promedio se redondea a un decimal, con coma', () => {
  // Dar «4,83» sugiere una precisión que doce opiniones no tienen.
  assert.equal(promedio(29, 6), 4.8);
  assert.equal(promedioEtiqueta(4.8), '4,8');
  assert.equal(promedioEtiqueta(5), '5,0');

  // Coma y no punto: es la convención boliviana, la misma que usa `distancia`.
  assert.ok(!promedioEtiqueta(4.7).includes('.'));
});

prueba('la reputación se redacta distinto según cuántas haya', () => {
  const cuidador = (suma: number, conteo: number) =>
    reputacionDe({ rol: Rol.cuidador, calificacionSuma: suma, calificacionConteo: conteo })!;

  // Sin ninguna: se dice, en vez de enseñar un cero que se leería como nota.
  const nuevo = cuidador(0, 0);
  assert.equal(nuevo.promedio, null);
  assert.equal(nuevo.promedioEtiqueta, null);
  assert.equal(nuevo.cortoEtiqueta, 'Nuevo');
  assert.match(nuevo.resumenEtiqueta, /sin calificaciones/i);

  // Con una o dos: el conteo sale igual —no se esconde nada— pero sin nota.
  const pocas = cuidador(9, 2);
  assert.equal(pocas.promedio, null);
  assert.equal(pocas.cortoEtiqueta, 'Nuevo');
  assert.match(pocas.resumenEtiqueta, /2 calificaciones/);
  assert.ok(
    !pocas.resumenEtiqueta.includes('4,5'),
    'un promedio sobre dos opiniones no se publica aunque se pueda calcular',
  );

  // Desde el umbral: la nota y cuántas la sostienen, juntas siempre. Es lo que
  // impide leer un 5,0 de tres paseos como un 5,0 de ochenta.
  const conNota = cuidador(14, 3);
  assert.equal(conNota.promedio, 4.7);
  assert.equal(conNota.cortoEtiqueta, '4,7');
  assert.equal(conNota.resumenEtiqueta, '4,7 · 3 calificaciones');
});

prueba('al dueño no se le califica, y eso no es tener cero estrellas', () => {
  // Nulo y no un bloque con ceros: con ceros su perfil diría que tiene cero
  // estrellas, cuando lo que pasa es que la pregunta no le aplica.
  assert.equal(
    reputacionDe({ rol: Rol.dueno, calificacionSuma: 0, calificacionConteo: 0 }),
    null,
  );
});

prueba('el esquema acepta la escala y nada más', () => {
  assert.equal(calificacionSchema.parse({ estrellas: 5 }).estrellas, 5);
  assert.equal(calificacionSchema.parse({ estrellas: 1 }).estrellas, 1);

  for (const estrellas of [0, 6, -1, 2.5]) {
    assert.ok(
      !calificacionSchema.safeParse({ estrellas }).success,
      `${estrellas} no está en la escala`,
    );
  }

  // El comentario es opcional, y acotado: un campo de mil caracteres invita a
  // escribir una denuncia, y PetGo recoge la valoración de un servicio.
  assert.equal(calificacionSchema.parse({ estrellas: 4 }).comentario, undefined);
  assert.equal(
    calificacionSchema.parse({ estrellas: 4, comentario: '  puntual  ' }).comentario,
    'puntual',
    'se recorta, para que un comentario de espacios no cuente como comentario',
  );
  assert.ok(
    !calificacionSchema.safeParse({
      estrellas: 4,
      comentario: 'x'.repeat(COMENTARIO_MAX + 1),
    }).success,
  );
});

prueba('las estrellas dibujadas son cinco siempre', () => {
  // El aviso al cuidador llega entre otros y se lee de un vistazo, así que la
  // nota va dibujada. Lo que no puede pasar es que la fila cambie de largo
  // según la nota: entonces dejaría de leerse como una escala.
  for (let n = ESTRELLAS_MIN; n <= ESTRELLAS_MAX; n += 1) {
    assert.equal([...estrellasDibujadas(n)].length, ESTRELLAS_MAX);
    assert.equal([...estrellasDibujadas(n)].filter((c) => c === '★').length, n);
  }

  assert.equal(estrellasDibujadas(4), '★★★★☆');
});

console.log(`\n${ok} comprobaciones pasaron.\n`);
