/**
 * Comprobación de las reglas de negocio y de los formateadores.
 * Se ejecuta con el borrado de tipos de Node 24, sin bundler.
 */
import assert from 'node:assert/strict';

import {
  SECUENCIA,
  cuidadorDebeDevolver,
  cuidadorDebeEntregar,
  cuidadorDebeResponder,
  cuidadorPuedeAvanzar,
  duenoEsperaRespuesta,
  fueRechazada,
  duenoDictaCodigo,
  duenoPuedeConfirmar,
  elPaseoEmpezo,
  hayQueMostrarEntrega,
  esTerminal,
  puedeCancelar,
  puedeElegirCuidador,
  puedeManifestarInteres,
  siguienteEstado,
  tieneConversacion,
} from '../src/api/estados.ts';

import {
  CALIFICACIONES_MINIMAS,
  COMENTARIO_MAX,
  ESTRELLAS_MAX,
  ESTRELLAS_MIN,
  estrellasDibujadas,
  promedio,
  promedioEtiqueta,
} from '../src/utiles/reputacion.ts';

import {
  bolivianos,
  distancia,
  distanciaLarga,
  duracion,
  pagoMinimo,
  plural,
  radioEnMetros,
  unirNombres,
} from '../src/api/mock/formato.ts';

import {
  DIAS_VISIBLES,
  DURACION_MAX,
  DURACION_MIN,
  DURACION_PASO,
  VENTANA_MS,
  ajustarDuracion,
  combinar,
  diasElegibles,
  inicioDeDia,
  mismoDia,
  dentroDelTramo,
  proximaMediaHora,
  topesDuracion,
  tramoDuracion,
} from '../src/utiles/agenda.ts';
import {
  calcularPago as tarifar,
  desglosar,
  esGrande,
  type Tarifa,
} from '../src/utiles/tarifa.ts';

import { ESQUEMA_QR, leerQr } from '../src/utiles/pago.ts';

import {
  conMargen,
  huecoDesdeLaHora,
  huecosQueCaben,
  MARGEN_ENTRE_PASEOS_MIN,
  MINUTOS_POR_DIA,
  normalizarDia,
  problemaDelTramo,
  recortar,
  restar,
  tramoDelPaseo,
  TRAMO_MINIMO_MIN,
  type Tramo as TramoHorario,
} from '../src/utiles/horario.ts';

import {
  CENTRO_CERCADO,
  distanciaEnMetros,
  estaEnCochabamba,
  estaEnElCercado,
  origenDeBusqueda,
} from '../src/utiles/geo.ts';

let ok = 0;
const prueba = (nombre: string, fn: () => void) => {
  fn();
  ok += 1;
  console.log(`  ✓ ${nombre}`);
};

/** Solicitud mínima con la forma que consumen los predicados. */
const sol = (over: Record<string, unknown> = {}) =>
  ({
    id: 's-1',
    estado: 'publicada',
    awaitingConfirmation: false,
    duenoId: 'u-dueno',
    cuidadorId: null,
    ...over,
  }) as never;

console.log('\nReglas de estado del servicio\n');

prueba('la secuencia es publicada → aceptada → enCamino → proceso → finalizada', () => {
  assert.deepEqual(SECUENCIA, ['publicada', 'aceptada', 'enCamino', 'proceso', 'finalizada']);
  assert.equal(siguienteEstado('publicada'), 'aceptada');
  assert.equal(siguienteEstado('proceso'), 'finalizada');
  assert.equal(siguienteEstado('finalizada'), null);
});

prueba('finalizada y cancelada son terminales', () => {
  assert.equal(esTerminal('finalizada'), true);
  assert.equal(esTerminal('cancelada'), true);
  assert.equal(esTerminal('proceso'), false);
});

prueba('regla 2 · el único avance con botón es aceptada → enCamino', () => {
  assert.equal(cuidadorPuedeAvanzar(sol({ estado: 'aceptada', cuidadorId: 'u-c' })), true);
  // Sin cuidador asignado no hay nadie que pueda avanzar.
  assert.equal(cuidadorPuedeAvanzar(sol({ estado: 'aceptada', cuidadorId: null })), false);
});

prueba('regla 3 · desde enCamino no hay botón: el paso siguiente es el código', () => {
  // Es la mitad del arreglo. Mientras existió ese botón, el cuidador declaraba
  // por su cuenta que ya tenía el perro en la mano.
  assert.equal(cuidadorPuedeAvanzar(sol({ estado: 'enCamino', cuidadorId: 'u-c' })), false);
});

prueba('regla 3 · el código abre el paseo y el tope lo cierra', () => {
  const vivo = { codigo: '4821', intentosFallidos: 0, agotado: false, puedeConfirmarDueno: false };
  assert.equal(cuidadorDebeEntregar(vivo, 'enCamino'), true);
  assert.equal(duenoDictaCodigo(vivo), true);

  // Al cuidador el servidor le manda el bloque sin código. Sigue teniendo que
  // teclearlo, pero no puede dictarlo: es lo que hace que probarlo signifique algo.
  const sinCodigo = { ...vivo, codigo: null };
  assert.equal(cuidadorDebeEntregar(sinCodigo, 'enCamino'), true);
  assert.equal(duenoDictaCodigo(sinCodigo), false);

  // Agotado, ya no se teclea ni se dicta: le toca al dueño.
  const agotado = { codigo: '4821', intentosFallidos: 5, agotado: true, puedeConfirmarDueno: true };
  assert.equal(cuidadorDebeEntregar(agotado, 'enCamino'), false);
  assert.equal(duenoDictaCodigo(agotado), false);

  // Sin entrega pendiente no hay nada que hacer en ninguno de los dos lados.
  assert.equal(cuidadorDebeEntregar(null, 'enCamino'), false);
  assert.equal(duenoDictaCodigo(null), false);
});

prueba('la casilla del código no sale hasta que el cuidador va en camino', () => {
  const vivo = { codigo: null, intentosFallidos: 0, agotado: false, puedeConfirmarDueno: false };

  // En `aceptada` el paseo puede ser para dentro de dos días: una casilla
  // esperando desde entonces sugiere que hay algo que hacer cuando no lo hay.
  assert.equal(cuidadorDebeEntregar(vivo, 'aceptada'), false);
  assert.equal(cuidadorDebeEntregar(vivo, 'enCamino'), true);

  // Al dueño sí le sale desde que acepta: tenerlo a mano antes de que el
  // cuidador llegue es justamente de lo que sirve.
  assert.equal(hayQueMostrarEntrega(vivo, true, 'aceptada'), true);
  assert.equal(hayQueMostrarEntrega(vivo, false, 'aceptada'), false);
  assert.equal(hayQueMostrarEntrega(vivo, false, 'enCamino'), true);

  // Bloqueado les toca a los dos, en cualquiera de los dos estados: el cuidador
  // tiene que saber que ya no sirve teclear y el dueño que ahora depende de él.
  const agotado = { ...vivo, intentosFallidos: 5, agotado: true };
  for (const estado of ['aceptada', 'enCamino'] as const) {
    assert.equal(hayQueMostrarEntrega(agotado, true, estado), true);
    assert.equal(hayQueMostrarEntrega(agotado, false, estado), true);
  }

  // Y una vez empezado el paseo, a nadie.
  assert.equal(hayQueMostrarEntrega(null, true, 'proceso'), false);
  assert.equal(hayQueMostrarEntrega(null, false, 'proceso'), false);
});

prueba('regla 4 · en proceso al cuidador le toca devolver, no avanzar', () => {
  const enProceso = sol({ estado: 'proceso', cuidadorId: 'u-c' });
  assert.equal(cuidadorDebeDevolver(enProceso), true);
  // Y el botón de avanzar no aparece: el final pide foto, no un toque.
  assert.equal(cuidadorPuedeAvanzar(enProceso), false);

  // Antes de empezar el paseo no hay nada que devolver.
  for (const estado of ['aceptada', 'enCamino'] as const) {
    assert.equal(cuidadorDebeDevolver(sol({ estado, cuidadorId: 'u-c' })), false, estado);
  }

  // Ni dos veces: con la bandera activa ya se registró.
  assert.equal(
    cuidadorDebeDevolver(sol({ estado: 'proceso', cuidadorId: 'u-c', awaitingConfirmation: true })),
    false,
  );

  // Ni sin cuidador asignado, que no debería poder pasar pero el tipo lo admite.
  assert.equal(cuidadorDebeDevolver(sol({ estado: 'proceso', cuidadorId: null })), false);
});

prueba('regla 7 · con awaitingConfirmation el cuidador no avanza más', () => {
  const esperando = sol({ estado: 'proceso', cuidadorId: 'u-c', awaitingConfirmation: true });
  assert.equal(cuidadorPuedeAvanzar(esperando), false);
  assert.equal(cuidadorDebeDevolver(esperando), false);
});

prueba('regla 5 · sólo el dueño cierra, y sólo si el cuidador ya terminó', () => {
  assert.equal(
    duenoPuedeConfirmar(sol({ estado: 'proceso', cuidadorId: 'u-c', awaitingConfirmation: true })),
    true,
  );
  // Sin la bandera no hay nada que confirmar.
  assert.equal(duenoPuedeConfirmar(sol({ estado: 'proceso', cuidadorId: 'u-c' })), false);
  // Un servicio ya cerrado no se vuelve a cerrar.
  assert.equal(
    duenoPuedeConfirmar(sol({ estado: 'finalizada', awaitingConfirmation: true })),
    false,
  );
});

prueba('regla 1 · finalizada no es alcanzable avanzando', () => {
  // El único camino a finalizada es POST /confirm, del dueño. La secuencia lo
  // lista, pero el único avance con botón es `aceptada → enCamino`.
  assert.equal(cuidadorPuedeAvanzar(sol({ estado: 'aceptada', cuidadorId: 'u-c' })), true);
  for (const estado of ['enCamino', 'proceso', 'finalizada'] as const) {
    assert.equal(cuidadorPuedeAvanzar(sol({ estado, cuidadorId: 'u-c' })), false, estado);
  }
});

prueba('regla 6 · ambas partes cancelan antes de un estado terminal', () => {
  for (const estado of ['publicada', 'aceptada', 'enCamino', 'proceso']) {
    assert.equal(puedeCancelar(sol({ estado })), true, estado);
  }
  assert.equal(puedeCancelar(sol({ estado: 'finalizada' })), false);
  assert.equal(puedeCancelar(sol({ estado: 'cancelada' })), false);
});

prueba('hay recorrido si el paseo llegó a empezar, lo diga el estado o no', () => {
  const hito = (clave: string, fase: 'completado' | 'actual' | 'pendiente') => ({
    clave,
    etiqueta: '',
    icono: 'pets' as const,
    fase,
    detalle: '',
  });

  // Se mira el hito y no el estado, y éste es el motivo: un servicio cancelado
  // a mitad del paseo tiene recorrido, y otro cancelado antes de empezar no.
  const cancelandoAMitad = sol({
    estado: 'cancelada',
    hitos: [hito('aceptada', 'completado'), hito('proceso', 'completado')],
  });
  assert.equal(elPaseoEmpezo(cancelandoAMitad), true);

  const canceladoAntes = sol({
    estado: 'cancelada',
    hitos: [hito('aceptada', 'completado'), hito('proceso', 'pendiente')],
  });
  assert.equal(elPaseoEmpezo(canceladoAntes), false);

  // El paso actual también cuenta: el paseo está ocurriendo ahora.
  assert.equal(
    elPaseoEmpezo(sol({ estado: 'proceso', hitos: [hito('proceso', 'actual')] })),
    true,
  );

  // Y sin hitos no hay nada que preguntar.
  assert.equal(elPaseoEmpezo(sol({ hitos: [] })), false);
});

prueba('regla 1b · en propuesta el cuidador responde, no avanza', () => {
  const pedida = sol({ estado: 'propuesta', cuidadorId: 'u-cuidador' });

  assert.equal(cuidadorDebeResponder(pedida), true);
  // Y **no** se le ofrece avanzar, aunque haya cuidador asignado: desde una
  // propuesta hay dos salidas, no un paso siguiente.
  assert.equal(cuidadorPuedeAvanzar(pedida), false);
  assert.equal(duenoEsperaRespuesta(pedida), true);

  // En el resto de estados no hay nada que responder.
  for (const estado of ['publicada', 'aceptada', 'enCamino', 'proceso', 'finalizada'] as const) {
    assert.equal(cuidadorDebeResponder(sol({ estado, cuidadorId: 'u-cuidador' })), false, estado);
  }
});

prueba('regla 1b · una propuesta no se ofrece ni se reparte', () => {
  const pedida = sol({ estado: 'propuesta', cuidadorId: 'u-cuidador' });

  // Ningún otro cuidador puede ofrecerse: no está publicada.
  assert.equal(puedeManifestarInteres(pedida, 'u-otro'), false);
  // Y el dueño no elige entre interesados, porque ya eligió.
  assert.equal(puedeElegirCuidador(pedida, 'dueno'), false);
  // Pero sí puede cancelar mientras no haya respuesta.
  assert.equal(puedeCancelar(pedida), true);
  // Y hay hilo de chat desde el pedido: es cuando más falta hace, porque el
  // cuidador está decidiendo.
  assert.equal(tieneConversacion(pedida), true);
});

prueba('un pedido rechazado se distingue de una cancelación cualquiera', () => {
  const hito = (clave: string, fase: string) => ({ clave, fase, etiqueta: '', detalle: '' });

  // Pidió y nunca llegó a aceptarse: la rechazaron.
  const rechazada = sol({
    estado: 'cancelada',
    cuidadorId: 'u-cuidador',
    hitos: [hito('propuesta', 'completado'), hito('aceptada', 'pendiente')],
  });
  assert.equal(fueRechazada(rechazada), true);

  // Se aceptó y se canceló después. Conserva el cuidador igual, así que mirarlo
  // no distinguiría los dos casos — hay que mirar el historial.
  const cancelada = sol({
    estado: 'cancelada',
    cuidadorId: 'u-cuidador',
    hitos: [hito('propuesta', 'completado'), hito('aceptada', 'completado')],
  });
  assert.equal(fueRechazada(cancelada), false);

  // Y una del mercado abierto que se canceló no pasó por propuesta.
  const delMercado = sol({
    estado: 'cancelada',
    hitos: [hito('publicada', 'completado'), hito('aceptada', 'pendiente')],
  });
  assert.equal(fueRechazada(delMercado), false);

  // Una propuesta que sigue en pie todavía no es un rechazo.
  assert.equal(
    fueRechazada(sol({ estado: 'propuesta', hitos: [hito('propuesta', 'actual')] })),
    false,
  );
});

prueba('el interés sólo cabe en una solicitud publicada y ajena', () => {
  assert.equal(puedeManifestarInteres(sol({ estado: 'publicada' }), 'u-c'), true);
  assert.equal(puedeManifestarInteres(sol({ estado: 'aceptada' }), 'u-c'), false);
  assert.equal(
    puedeManifestarInteres(sol({ estado: 'publicada', cuidadorId: 'u-otro' }), 'u-c'),
    false,
  );
  // Nadie se ofrece a su propia solicitud.
  assert.equal(puedeManifestarInteres(sol({ estado: 'publicada' }), 'u-dueno'), false);
});

prueba('el dueño elige cuidador sólo mientras siga publicada', () => {
  assert.equal(puedeElegirCuidador(sol({ estado: 'publicada' }), 'dueno'), true);
  assert.equal(puedeElegirCuidador(sol({ estado: 'aceptada' }), 'dueno'), false);
  assert.equal(puedeElegirCuidador(sol({ estado: 'publicada' }), 'cuidador'), false);
});

prueba('hay hilo de chat en cuanto hay cuidador asignado', () => {
  assert.equal(tieneConversacion(sol({ cuidadorId: 'u-c' })), true);
  assert.equal(tieneConversacion(sol({ cuidadorId: null })), false);
});

console.log('\nEtiquetas que produce el backend\n');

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

prueba('montos y duraciones', () => {
  assert.equal(bolivianos(45), 'Bs 45');
  assert.equal(duracion(30), '30 min');
  assert.equal(duracion(45), '45 min');
  assert.equal(duracion(60), '1 h');
  assert.equal(duracion(90), '1 h 30 min');
  assert.equal(duracion(120), '2 h');
  assert.equal(duracion(180), '3 h');
});

prueba('distancias con coma decimal, como en el handoff', () => {
  assert.equal(distancia(600), '600 m');
  assert.equal(distancia(1200), '1,2 km');
  assert.equal(distancia(1400), '1,4 km');
  assert.equal(distanciaLarga(600), 'a 600 m del punto de recogida');
});

prueba('los chips de filtro se traducen a parámetros de consulta', () => {
  assert.equal(radioEnMetros('5 km'), 5000);
  assert.equal(radioEnMetros('10 km'), 10000);
  assert.equal(radioEnMetros('1 km'), 1000);
  assert.equal(pagoMinimo('Bs 40+'), 40);
  assert.equal(pagoMinimo('Cualquiera'), null);
});

console.log('\nGeolocalización\n');

prueba('la distancia entre dos puntos del Cercado sale en el orden correcto', () => {
  // Sarco (-17.383, -66.175) y Queru Queru (-17.376, -66.149): ~2,8 km.
  const metros = distanciaEnMetros(
    { lat: -17.383, lng: -66.175 },
    { lat: -17.376, lng: -66.149 },
  );
  assert.ok(metros > 2500 && metros < 3200, `esperaba ~2,8 km y salió ${Math.round(metros)} m`);
});

prueba('el mismo punto está a cero metros de sí mismo', () => {
  assert.equal(Math.round(distanciaEnMetros(CENTRO_CERCADO, CENTRO_CERCADO)), 0);
});

prueba('el Cercado se reconoce y La Paz no', () => {
  assert.equal(estaEnElCercado({ lat: -17.383, lng: -66.175 }), true, 'Sarco');
  assert.equal(estaEnElCercado({ lat: -17.421, lng: -66.177 }), true, 'aeropuerto');
  assert.equal(estaEnElCercado({ lat: -16.5, lng: -68.15 }), false, 'La Paz');
  // El emulador de Android arranca en California.
  assert.equal(estaEnElCercado({ lat: 37.42, lng: -122.08 }), false, 'Mountain View');
});

prueba('sin GPS se busca desde la ubicación guardada, no desde el centro', () => {
  // El centro del Cercado no es la casa de nadie: a un cuidador de Sarco que
  // niega el permiso, buscar desde ahí le enseña paseos al otro lado.
  const sarco = { lat: -17.383, lng: -66.175 };

  const conGuardada = origenDeBusqueda(null, sarco);
  assert.deepEqual(conGuardada.origen, sarco);
  assert.equal(conGuardada.esReal, false, 'no es su posición real, es un respaldo');

  // Sin ninguna de las dos sigue cayendo al centro, como antes.
  assert.deepEqual(origenDeBusqueda(null, null).origen, CENTRO_CERCADO);

  // Y el GPS manda sobre la guardada cuando lo hay.
  const otra = { lat: -17.37, lng: -66.15 };
  assert.deepEqual(origenDeBusqueda(otra, sarco).origen, otra);
});

prueba('el Cercado y el área metropolitana son dos preguntas distintas', () => {
  // El caso que destapó el bug: con un único radio de 40 km, un punto de
  // recogida en Quillacollo se daba por del Cercado y no avisaba de nada.
  const quillacollo = { lat: -17.393, lng: -66.279 };
  const sacaba = { lat: -17.404, lng: -66.038 };

  for (const punto of [quillacollo, sacaba]) {
    assert.equal(estaEnElCercado(punto), false);
    assert.equal(estaEnCochabamba(punto), true);
  }

  // Y la posición de quien esté allí sigue sirviendo para buscar: se busca
  // desde donde está, no desde el centro de la ciudad de al lado.
  assert.equal(origenDeBusqueda(quillacollo).esReal, true);
  assert.equal(estaEnCochabamba({ lat: -16.5, lng: -68.15 }), false, 'La Paz');
});

prueba('el origen de búsqueda cae al centro del Cercado fuera de Cochabamba', () => {
  const dentro = origenDeBusqueda({ lat: -17.383, lng: -66.175 });
  assert.equal(dentro.esReal, true);
  assert.equal(dentro.origen.lat, -17.383);

  const fuera = origenDeBusqueda({ lat: 37.42, lng: -122.08 });
  assert.equal(fuera.esReal, false);
  assert.deepEqual(fuera.origen, CENTRO_CERCADO);

  const sinPermiso = origenDeBusqueda(null);
  assert.equal(sinPermiso.esReal, false);
  assert.deepEqual(sinPermiso.origen, CENTRO_CERCADO);
});


console.log('\nAgenda de paseos\n');

/** Un instante concreto, para que las pruebas no dependan de la hora de correrlas. */
const enPunto = (dia: number, h: number, m: number) => new Date(2026, 8, dia, h, m, 0, 0);

prueba('la tira ofrece siete días, el primero es hoy y cruza el fin de mes', () => {
  // Arrancar el 27 de septiembre no es casual: la tira acaba en octubre, que
  // es lo que obliga al rótulo del mes a seguir al día elegido en vez de ser
  // fijo.
  const dias = diasElegibles(enPunto(27, 18, 0));
  assert.equal(dias.length, DIAS_VISIBLES);
  assert.ok(mismoDia(dias[0], enPunto(27, 0, 0)));
  assert.ok(mismoDia(dias[6], new Date(2026, 9, 3)));
});

prueba('todos los días de la tira caben en la ventana del servidor, a cualquier hora', () => {
  // Es la razón de que la tira llegue a hoy+6 y no a hoy+7: el último día
  // tiene que ser válido también en su hora más tardía, y desde cualquier
  // hora de hoy. Con hoy+7 dejaría de serlo en cuanto pasara la medianoche.
  for (const minuto of [0, 1, 12 * 60, 23 * 60 + 59]) {
    const ahora = new Date(2026, 8, 27, 0, 0, 0, 0);
    ahora.setMinutes(minuto);
    const ultimo = diasElegibles(ahora)[DIAS_VISIBLES - 1];
    const masTarde = combinar(ultimo, new Date(2026, 8, 27, 23, 59));
    assert.ok(masTarde.getTime() - ahora.getTime() <= VENTANA_MS);
    assert.ok(masTarde.getTime() > ahora.getTime());
  }
});

prueba('la hora de arranque siempre queda por delante y en media hora en punto', () => {
  for (const [h, m] of [[18, 0], [18, 1], [18, 29], [18, 30], [18, 31], [23, 45]]) {
    const ahora = enPunto(27, h, m);
    const propuesta = proximaMediaHora(ahora);
    assert.ok(propuesta.getTime() > ahora.getTime());
    assert.ok(propuesta.getMinutes() === 0 || propuesta.getMinutes() === 30);
  }
});

prueba('pasada la última media hora del día, el arranque salta al día siguiente', () => {
  // Si el día se tomara de `new Date()` y la hora de aquí, a las 23:45 el
  // selector se abriría en hoy a las 00:00, que ya pasó.
  const arranque = proximaMediaHora(enPunto(27, 23, 45));
  assert.ok(mismoDia(inicioDeDia(arranque), enPunto(28, 0, 0)));
});

prueba('la barra de duración va de media hora a tres, en tramos de quince', () => {
  const topes = topesDuracion();
  assert.equal(topes.length, 11);
  assert.equal(topes[0], DURACION_MIN);
  assert.equal(topes[topes.length - 1], DURACION_MAX);
  // Los 45 minutos de los chips viejos siguen siendo elegibles: es la razón de
  // que el paso sea de quince y no de treinta.
  assert.ok(topes.includes(45));
  for (const t of topes) assert.equal(t % DURACION_PASO, 0);
});

prueba('cualquier minuto cae en el tope más cercano, sin salirse del rango', () => {
  assert.equal(ajustarDuracion(30), 30);
  assert.equal(ajustarDuracion(37), 30);
  assert.equal(ajustarDuracion(38), 45);
  assert.equal(ajustarDuracion(0), DURACION_MIN);
  assert.equal(ajustarDuracion(999), DURACION_MAX);
  // Lo importante: nunca devuelve algo que el servidor rechazaría.
  for (let m = -20; m <= 300; m += 1) {
    const v = ajustarDuracion(m);
    assert.ok(v >= DURACION_MIN && v <= DURACION_MAX && v % DURACION_PASO === 0, `${m}`);
  }
});

prueba('los tres tramos de duración parten la rejilla sin huecos ni solapes', () => {
  // Es lo que sostiene el cambio del filtro del cuidador: antes era una
  // igualdad exacta y un paseo de 45 minutos no aparecía bajo ningún chip.
  const chips = ['Hasta 1 h', '1 a 2 h', 'Más de 2 h'];
  for (const minutos of topesDuracion()) {
    const encajan = chips.filter((c) => dentroDelTramo(minutos, tramoDuracion(c)!));
    assert.equal(encajan.length, 1, `${minutos} min encaja en ${encajan.length} tramos`);
  }
  assert.equal(tramoDuracion('Todas'), null);
});

prueba('combinar toma el día de uno y la hora del otro, sin segundos', () => {
  const elegido = combinar(enPunto(30, 0, 0), enPunto(27, 17, 30));
  assert.equal(elegido.getDate(), 30);
  assert.equal(elegido.getHours(), 17);
  assert.equal(elegido.getMinutes(), 30);
  assert.equal(elegido.getSeconds(), 0);
});

console.log('\nTarifa del paseo\n');

/**
 * **La misma tabla que la suite del backend**, caso por caso.
 *
 * Es la red contra que las dos implementaciones se separen: allí se calcula el
 * precio que se guarda y aquí la vista previa que ve el dueño mientras arrastra
 * la barra. Si cualquiera de los dos deriva, su propia suite falla.
 *
 * Los tamaños van como **etiqueta** y no como valor del enum, porque eso es lo
 * que la app tiene en la mano: el serializador del backend manda "Grande", no
 * `grande`.
 */
const TARIFA: Tarifa = {
  baseBs: 10,
  bsPorMinuto: 0.5,
  extraPorPerro: 0.3,
  extraPorGrandeBs: 5,
  redondeoBs: 5,
};

const CASOS_TARIFA: { min: number; perros: string[]; bs: number; porque: string }[] = [
  { min: 30, perros: ['Pequeño'], bs: 25, porque: 'media hora, un perro chico' },
  { min: 30, perros: ['Mediano'], bs: 25, porque: 'el tamaño sólo pesa en los grandes' },
  { min: 45, perros: ['Mediano'], bs: 35, porque: '32,5 redondea a 35' },
  { min: 60, perros: ['Mediano'], bs: 40, porque: 'la hora, que es el caso típico' },
  { min: 90, perros: ['Mediano'], bs: 55, porque: 'hora y media' },
  { min: 120, perros: ['Mediano'], bs: 70, porque: 'dos horas' },
  { min: 180, perros: ['Mediano'], bs: 100, porque: 'el paseo más largo de la barra' },
  { min: 60, perros: ['Grande'], bs: 45, porque: 'un grande suma 5, dure lo que dure' },
  { min: 180, perros: ['Grande'], bs: 105, porque: 'y sigue sumando 5 en tres horas' },
  { min: 60, perros: ['Mediano', 'Mediano'], bs: 50, porque: '40 + 12 = 52 → 50' },
  { min: 60, perros: ['Mediano', 'Grande'], bs: 55, porque: 'los mismos 52 + 5 del grande' },
  { min: 90, perros: ['Mediano', 'Mediano'], bs: 70, porque: '55 + 16,5 = 71,5 → 70' },
  { min: 60, perros: ['Pequeño', 'Pequeño', 'Pequeño'], bs: 65, porque: 'tres chicos: 40 + 24' },
  { min: 180, perros: ['Grande', 'Grande', 'Grande'], bs: 175, porque: 'el tope: 100 + 60 + 15' },
];

prueba('la vista previa da el mismo precio que el servidor, caso por caso', () => {
  for (const caso of CASOS_TARIFA) {
    const salida = tarifar(TARIFA, caso.min, caso.perros.map((tamano) => ({ tamano })));
    assert.equal(
      salida,
      caso.bs,
      `${caso.min} min con ${caso.perros.length} perro(s) → esperaba Bs ${caso.bs} (${caso.porque}), salió Bs ${salida}`,
    );
  }
});

prueba('el tamaño grande se reconoce venga como venga escrito', () => {
  // Llega del serializador del backend, así que es texto: conviene no depender
  // de la caja ni del acento.
  for (const etiqueta of ['Grande', 'grande', ' GRANDE ', 'Grande ']) {
    assert.equal(esGrande({ tamano: etiqueta }), true, etiqueta);
  }
  for (const etiqueta of ['Pequeño', 'Mediano', 'mediano', '']) {
    assert.equal(esGrande({ tamano: etiqueta }), false, etiqueta);
  }
});

prueba('el desglose explica el precio sin inventar líneas', () => {
  // Un perro mediano: sólo la duración, nada más que explicar.
  const simple = desglosar(TARIFA, 60, [{ tamano: 'Mediano' }]);
  assert.equal(simple.length, 1);
  assert.equal(simple[0]!.montoBs, 40);

  // Dos medianos: duración y el perro extra, sin línea de tamaño.
  const dos = desglosar(TARIFA, 60, [{ tamano: 'Mediano' }, { tamano: 'Mediano' }]);
  assert.deepEqual(dos.map((l) => l.concepto), ['1 h', '1 perro más']);

  // Dos grandes: las tres líneas, y la de tamaño cuenta los dos.
  const grandes = desglosar(TARIFA, 90, [{ tamano: 'Grande' }, { tamano: 'Grande' }]);
  assert.deepEqual(grandes.map((l) => l.concepto), ['1 h 30 min', '1 perro más', '2 perros grandes']);
  assert.equal(grandes.at(-1)!.montoBs, 10);

  // Sin mascotas no hay nada que desglosar.
  assert.deepEqual(desglosar(TARIFA, 60, []), []);
});

console.log('\nEl horario del cuidador (espejo del backend)\n');

const tr = (desdeH: number, hastaH: number): TramoHorario => ({
  desdeMin: desdeH * 60,
  hastaMin: hastaH * 60,
});

prueba('el tramo mínimo es el paseo más corto que se puede pedir', () => {
  // Ancla con `utiles/agenda.ts`. Un tramo más corto que el paseo más corto es
  // disponibilidad que el buscador nunca podría ofrecer.
  assert.equal(TRAMO_MINIMO_MIN, DURACION_MIN);
});

prueba('los tramos que se tocan o se solapan se funden en uno', () => {
  // El borde es el caso que importa: sin fundir, un paseo de 11:30 a 12:30 no
  // cabría entre 08:00–12:00 y 12:00–15:00 aunque el cuidador esté libre.
  assert.deepEqual(normalizarDia([tr(8, 12), tr(12, 15)]), [tr(8, 15)]);
  assert.deepEqual(normalizarDia([tr(8, 12), tr(11, 14)]), [tr(8, 14)]);
  assert.deepEqual(normalizarDia([tr(14, 18), tr(8, 12)]), [tr(8, 12), tr(14, 18)]);
});

prueba('los tramos imposibles dan un motivo, no una excepción a medio render', () => {
  // Al contrario que el backend, que lanza: aquí el texto se pinta debajo del
  // campo mientras se escribe. Los mensajes son los mismos a propósito.
  assert.match(problemaDelTramo({ desdeMin: 720, hastaMin: 480 })!, /termina antes de empezar/);
  assert.match(problemaDelTramo({ desdeMin: 480, hastaMin: 495 })!, /al menos 30 minutos/);
  assert.match(problemaDelTramo({ desdeMin: -60, hastaMin: 120 })!, /salirse del día/);
  assert.equal(problemaDelTramo(tr(8, 12)), null);
  // El borde que sí vale: 30 minutos justos.
  assert.equal(problemaDelTramo({ desdeMin: 480, hastaMin: 510 }), null);
});

prueba('restar un paseo parte el hueco, y el margen bloquea a los dos lados', () => {
  // **La misma tabla que `reglas.mts` del backend.** Si los dos cálculos se
  // separan, el simulado y la API dan listas distintas para la misma semana —
  // que es la clase de divergencia que en este proyecto ya escondió fallos.
  assert.deepEqual(restar([tr(8, 14)], [tr(10, 11)]), [tr(8, 10), tr(11, 14)]);
  assert.deepEqual(restar([tr(8, 12)], [tr(15, 16)]), [tr(8, 12)]);
  assert.deepEqual(restar([tr(8, 12)], [tr(6, 8)]), [tr(8, 12)], 'tocarse no es solaparse');
  assert.deepEqual(restar([tr(8, 12)], [tr(7, 13)]), []);
  assert.deepEqual(restar([tr(8, 12)], [tr(7, 9)]), [tr(9, 12)]);
  assert.deepEqual(restar([tr(8, 12), tr(14, 18)], [tr(10, 15)]), [tr(8, 10), tr(15, 18)]);

  // Un paseo de 09:00 a 10:00 no deja empezar otro a las 10:00.
  assert.deepEqual(conMargen(tr(9, 10)), {
    desdeMin: 9 * 60 - MARGEN_ENTRE_PASEOS_MIN,
    hastaMin: 10 * 60 + MARGEN_ENTRE_PASEOS_MIN,
  });
  assert.equal(conMargen({ desdeMin: 0, hastaMin: 60 }).desdeMin, 0, 'recortado al día');

  // El caso completo: libre de 08:00 a 12:00 con un paseo de 09:00 a 10:00.
  const libres = restar([tr(8, 12)], [conMargen(tr(9, 10))]);
  assert.deepEqual(libres, [
    { desdeMin: 480, hastaMin: 510 },
    { desdeMin: 630, hastaMin: 720 },
  ]);
  assert.deepEqual(huecosQueCaben(libres, 90), [{ desdeMin: 630, hastaMin: 720 }]);
  assert.deepEqual(huecosQueCaben(libres, 120), []);
});

prueba('el hueco se ofrece entero y sólo si el paseo cabe', () => {
  const libres = [tr(8, 9), tr(10, 13)];
  assert.deepEqual(huecosQueCaben(libres, 60), libres);
  assert.deepEqual(huecosQueCaben(libres, 90), [tr(10, 13)]);
  assert.deepEqual(huecosQueCaben(libres, 181), []);
  // Entero, no partido en porciones de la duración pedida.
  assert.deepEqual(huecosQueCaben([tr(10, 13)], 60), [tr(10, 13)]);
});

prueba('el buscador contesta "¿puedes empezar a las 10:00?"', () => {
  // **La misma tabla que `reglas.mts` del backend.** Si los dos se separan, el
  // simulado y la API dan listas distintas para la misma pregunta.
  const libres = [tr(9, 12), tr(15, 18)];

  // Lo que queda **desde** la hora pedida, no el bloque entero: la hora de
  // inicio ya la eligió el dueño.
  assert.deepEqual(huecoDesdeLaHora(libres, 10 * 60, 60), { desdeMin: 600, hastaMin: 720 });
  assert.deepEqual(huecoDesdeLaHora(libres, 16 * 60, 60), { desdeMin: 960, hastaMin: 1080 });

  assert.equal(huecoDesdeLaHora(libres, 13 * 60, 60), null, 'entre los dos bloques');
  assert.equal(huecoDesdeLaHora(libres, 12 * 60, 30), null, 'justo al cerrar');
  assert.equal(huecoDesdeLaHora(libres, 11 * 60 + 45, 30), null, 'quedan 15 min');
  assert.deepEqual(
    huecoDesdeLaHora(libres, 11 * 60 + 30, 30),
    { desdeMin: 690, hastaMin: 720 },
    'media hora justa sí entra',
  );
  assert.equal(huecoDesdeLaHora([], 10 * 60, 30), null);
});

prueba('recortar sigue sirviendo para quitar el pasado de hoy', () => {
  assert.deepEqual(recortar(tr(8, 20), tr(12, 18)), { desdeMin: 720, hastaMin: 1080 });
  assert.equal(recortar(tr(8, 11), tr(12, 18)), null);
});

prueba('el tramo de un paseo sale de su hora, recortado a medianoche', () => {
  const paseo = tramoDelPaseo(new Date(2026, 9, 20, 10, 0), 90);
  assert.deepEqual(paseo, { diaSemana: 2, desdeMin: 600, hastaMin: 690 });

  // Las 23:00 más tres horas se quedan en 24:00 en vez de desbordar.
  const nocturno = tramoDelPaseo(new Date(2026, 9, 20, 23, 0), 180);
  assert.equal(nocturno.hastaMin, MINUTOS_POR_DIA);
});

console.log('\nEl QR del cobro (espejo del backend)\n');

prueba('el lector acepta el QR de PetGo y le saca el monto', () => {
  // **La misma tabla que `reglas.mts` del backend.** El lector vive en la app
  // porque la cámara dispara varias veces por segundo y no puede preguntarle al
  // servidor; si los dos se separan, la pantalla rechazaría códigos que el
  // servidor acepta, o al revés.
  assert.deepEqual(leerQr('petgo-sim://pago/s-1?monto=50&nonce=abc123&v=1'), {
    solicitudId: 's-1',
    monto: 50,
    nonce: 'abc123',
  });
});

prueba('un código que no es de PetGo se ignora en silencio', () => {
  // La cámara va a leer el código de barras de un producto o el QR de una
  // factura. Nada de eso es un error del usuario, así que `null` y a seguir.
  assert.equal(leerQr('https://www.google.com'), null);
  assert.equal(leerQr('00020101021226580014BR.GOV.BCB.PIX'), null, 'ni un payload real');
  assert.equal(leerQr('no es ni una url'), null);
  assert.equal(leerQr(''), null);
  assert.equal(leerQr('petgo-sim://pago/s-1?monto=50'), null, 'sin nonce');
  assert.equal(leerQr('petgo-sim://pago/?monto=50&nonce=x'), null, 'sin solicitud');
  assert.equal(leerQr('petgo-sim://pago/s-1?monto=0&nonce=x'), null, 'monto cero');
  assert.equal(leerQr('petgo-sim://pago/s-1?monto=-50&nonce=x'), null, 'monto negativo');
  assert.equal(leerQr('petgo-sim://otra/s-1?monto=50&nonce=x'), null, 'otra acción');
});

prueba('el esquema es el propio de PetGo, no uno bancario', () => {
  assert.equal(ESQUEMA_QR, 'petgo-sim');
  // Ninguna app de banco puede actuar sobre esto, y la garantía está en el dato
  // y no en un cartel: el usuario no lee nada de esto.
  assert.equal(leerQr('petgo://pago/s-1?monto=50&nonce=x'), null, 'ni el esquema sin sufijo');
});

console.log('\nLa calificación del cuidador\n');

prueba('el umbral y la escala son los mismos que en el servidor', () => {
  // Si el espejo se separa del backend, el simulado da promedios que la API no
  // daría — y la demostración pasa en uno y falla en el otro. El backend tiene
  // la misma tabla de casos en su propia suite.
  assert.equal(ESTRELLAS_MIN, 1);
  assert.equal(ESTRELLAS_MAX, 5);
  assert.equal(CALIFICACIONES_MINIMAS, 3);
  assert.equal(COMENTARIO_MAX, 300);

  assert.equal(promedio(5, 1), null, 'una sola opinión no es una nota');
  assert.equal(promedio(10, 2), null);
  assert.equal(promedio(14, 3), 4.7);
  assert.equal(promedio(29, 6), 4.8, 'se redondea a un decimal');

  assert.equal(promedioEtiqueta(4.7), '4,7', 'coma decimal, la convención boliviana');
  assert.equal(promedioEtiqueta(5), '5,0');

  assert.equal(estrellasDibujadas(4), '★★★★☆');
  for (let n = ESTRELLAS_MIN; n <= ESTRELLAS_MAX; n += 1) {
    assert.equal([...estrellasDibujadas(n)].length, ESTRELLAS_MAX, 'la fila no cambia de largo');
  }
});

console.log(`\n${ok} comprobaciones pasaron.\n`);
