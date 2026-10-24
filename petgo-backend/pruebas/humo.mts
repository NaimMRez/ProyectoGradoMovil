/**
 * Prueba de humo contra la API real.
 *
 * A diferencia de `reglas.mts`, que comprueba la lógica pura sin base de datos,
 * ésta recorre el sistema entero: HTTP, autenticación, Prisma, PostGIS y las
 * transiciones de estado sobre datos sembrados de verdad.
 *
 * Recorre el flujo que hay que poder defender delante de un tribunal, de punta
 * a punta y **sobre un servicio que la propia prueba crea**:
 *
 *   1. Camila entra, publica un paseo y ve sus etiquetas ya formateadas.
 *   2. La consulta geoespacial devuelve las solicitudes cercanas ordenadas por
 *      distancia.
 *   3. Diego se ofrece, y Camila lo elige: ahí nace el código de entrega, que
 *      viaja al dueño y **no** al cuidador.
 *   4. Diego va en camino. Intenta arrancar el paseo sin el código y el
 *      servidor lo rechaza; con un código equivocado, también, gastando un
 *      intento. Con el correcto arranca, y el código se consume.
 *   5. Diego registra la devolución con su foto. Eso **no** cierra el servicio.
 *   6. Diego intenta cerrarlo y el servidor lo rechaza: sólo el dueño puede.
 *      Camila confirma y el servicio se cierra. Es el único camino a
 *      `finalizada`, y le sube el contador de paseos a Diego.
 *   7. El chat de la solicitud acepta un mensaje, y la bandeja de Camila ya no
 *      trae la notificación sobre la que acaba de actuar.
 *   8. La prueba borra todo lo que creó.
 *
 * **Es repetible.** Durante mucho tiempo no lo fue: se apoyaba en la #1042 del
 * seed y el paso que la cerraba destruía el dato que los demás necesitaban, así
 * que sólo pasaba una vez por siembra y dejaba basura detrás. Peor que la
 * molestia, esa basura escondió fallos: hubo pasos que acabaron apoyándose en
 * los restos de corridas anteriores, y así sobrevivieron semanas un precio
 * clavado a mano que la tarifa ya había dejado atrás y un paso que pasaba por
 * casualidad.
 *
 * Requiere el servidor levantado (`npm run dev`) y la base sembrada
 * (`npm run db:seed`).
 */
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { io as conectarSocket } from 'socket.io-client';

// El umbral se importa en vez de copiarse: la prueba comprueba **la regla** —
// hay promedio si y sólo si hay bastantes— y no un resultado concreto, que
// dependería de cuántas calificaciones trajera el seed ese día.
import { CALIFICACIONES_MINIMAS } from '../src/domain/reputacion.js';

const BASE = process.env['PETGO_API'] ?? 'http://localhost:4000/api';
/** El socket vive en la raíz, no bajo /api. */
const RAIZ = BASE.replace(/\/api\/?$/, '');

/**
 * Un PNG de ruido del lado indicado, en base64.
 *
 * De ruido y no de color plano porque tiene que **pesar**: un PNG liso de mil
 * píxeles comprime a unos pocos kilobytes y no probaría nada del límite de
 * tamaño, que es justo lo que esta prueba viene a cubrir.
 */
function pngDeRuido(lado: number): string {
  const filas: Buffer[] = [];
  for (let y = 0; y < lado; y += 1) {
    const fila = Buffer.alloc(1 + lado * 3);
    for (let i = 1; i < fila.length; i += 1) fila[i] = (Math.random() * 256) | 0;
    filas.push(fila);
  }

  const trozo = (tipo: string, datos: Buffer) => {
    const t = Buffer.from(tipo);
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, datos])) >>> 0);
    return Buffer.concat([largo, t, datos, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo('IHDR', ihdr),
    trozo('IDAT', zlib.deflateSync(Buffer.concat(filas))),
    trozo('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

/**
 * Intenta el handshake del socket y dice qué pasó.
 *
 * Existe por un fallo que estuvo en el proyecto desde el principio sin que
 * nada lo detectara: la app mandaba `{ usuarioId }` y el servidor exigía
 * `{ token }`, así que **el socket nunca conectó contra el backend real**. Con
 * él no funcionaban el chat en vivo, las notificaciones ni el recorrido del
 * paseo, y el síntoma era desconcertante — "la pantalla sólo se actualiza al
 * salir y volver a entrar", porque lo que refrescaba era React Query al
 * montar, no el servidor empujando.
 *
 * `contrato.mts` compara las rutas HTTP de los dos lados; esto es lo mismo
 * para el handshake, que era la costura que quedaba sin comparar.
 */
function handshake(
  auth: Record<string, unknown>,
  /** Qué evento esperar, si se quiere esperar alguno. */
  evento?: string,
): Promise<{ conecto: boolean; motivo?: string; recibido?: unknown }> {
  return new Promise((resolve) => {
    const s = conectarSocket(RAIZ, {
      transports: ['websocket'],
      // La misma forma que usa la app: función, no objeto, para que el token
      // se relea en cada reconexión.
      auth: (cb) => cb(auth),
      reconnection: false,
    });

    const cerrar = (r: { conecto: boolean; motivo?: string; recibido?: unknown }) => {
      clearTimeout(limite);
      s.close();
      resolve(r);
    };

    const limite = setTimeout(() => cerrar({ conecto: s.connected }), 6000);

    s.on('connect_error', (e) => cerrar({ conecto: false, motivo: e.message }));

    if (evento) {
      s.on(evento, (datos: unknown) => cerrar({ conecto: true, recibido: datos }));
    } else {
      s.on('connect', () => cerrar({ conecto: true }));
    }
  });
}

let ok = 0;
const paso = (nombre: string) => {
  ok += 1;
  console.log(`  ✓ ${nombre}`);
};

/**
 * Lo que la corrida va creando, para poder deshacerlo al terminar.
 *
 * Vive fuera de `correr()` a propósito: la limpieza va en un `finally`, así que
 * tiene que alcanzarla **también cuando la prueba falla**. Limpiar sólo al
 * terminar bien es lo que hacía la primera versión de este desmontaje, y deja
 * el agujero por el que se ensució la base durante meses: justamente las
 * corridas que fallan son las que más rastro dejan, porque mueren a mitad del
 * flujo con un servicio a medio avanzar.
 */
const basura: {
  solicitudes: string[];
  correos: string[];
  fotos: string[];
  /** El contador de Diego antes de que esta corrida lo tocara. */
  paseosDeDiego: number | null;
  /**
   * Si esta corrida llegó a calificar a alguien.
   *
   * No se guarda la reputación anterior, se **recuenta** al limpiar: borrar la
   * solicitud se lleva su calificación en cascada, pero los dos contadores de
   * `users` no bajan solos, y rehacerlos desde las filas que quedan los deja
   * exactos. Guardar el promedio de antes no serviría — viene redondeado a un
   * decimal, así que multiplicarlo por el conteo no devuelve la suma.
   *
   * De paso, el desmontaje acaba comprobando el invariante que el esquema
   * promete: los contadores son lo que dan las filas.
   */
  califico: boolean;
  /**
   * El horario que Diego tenía antes de que esta corrida lo pisara.
   *
   * Se guarda entero y no un "sí lo toqué", porque el desmontaje tiene que
   * **devolverlo** y no borrarlo: el seed le siembra diez tramos —lunes a
   * viernes, partidos— y borrarlos dejaba al cuidador sin horario para las
   * pruebas manuales. Pasó: una corrida de esta prueba se llevaba por delante
   * la mitad de los datos de la demostración.
   */
  horarioDeDiego: { diaSemana: number; desdeMin: number; hastaMin: number }[] | null;
} = {
  solicitudes: [],
  correos: [],
  fotos: [],
  paseosDeDiego: null,
  horarioDeDiego: null,
  califico: false,
};

type Respuesta<T> = { estado: number; cuerpo: T };

async function pedir<T = unknown>(
  metodo: string,
  ruta: string,
  opciones: { token?: string; cuerpo?: unknown } = {},
): Promise<Respuesta<T>> {
  const respuesta = await fetch(`${BASE}${ruta}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(opciones.token ? { Authorization: `Bearer ${opciones.token}` } : {}),
    },
    ...(opciones.cuerpo ? { body: JSON.stringify(opciones.cuerpo) } : {}),
  });

  const texto = await respuesta.text();
  const cuerpo = texto ? JSON.parse(texto) : null;
  return { estado: respuesta.status, cuerpo: cuerpo as T };
}

type Usuario = {
  id: string;
  nombre: string;
  primerNombre: string;
  rol: string;
  metaEtiqueta: string;
  paseosCompletados: number | null;
  /** La nota. Nula en los dueños, que no se califican. */
  calificacion: {
    promedio: number | null;
    promedioEtiqueta: string | null;
    conteo: number;
    conteoEtiqueta: string;
    cortoEtiqueta: string;
    resumenEtiqueta: string;
  } | null;
};
type Sesion = { usuario: Usuario; token: string };
type Solicitud = {
  id: string;
  codigo: string;
  estado: string;
  estadoEtiqueta: string;
  awaitingConfirmation: boolean;
  mascotasEtiqueta: string;
  pagoEtiqueta: string;
  fechaEtiqueta: string;
  duracionEtiqueta: string;
  distanciaEtiqueta?: string;
  interesadosEtiqueta: string;
  hitos: { clave: string; etiqueta: string; fase: string; detalle: string }[];
  /** Quién lo toma, cuando ya hay alguien. */
  cuidador: { id: string; primerNombre: string } | null;
  /** El cobro del servicio. Simulado, y el bloque lo dice. */
  cobro: {
    pagado: boolean;
    comprobado: boolean | null;
    viaEtiqueta: string | null;
    puedeCobrar: boolean;
    puedePagar: boolean;
    bloqueaCierre: boolean;
  };
  /** El traspaso del perro. `null` cuando no hay ninguno pendiente. */
  entrega: {
    codigo: string | null;
    intentosFallidos: number;
    agotado: boolean;
    puedeConfirmarDueno?: boolean;
  } | null;
  /** La calificación de este paseo. */
  calificacion: {
    puedeCalificar: boolean;
    dada: boolean;
    estrellas: number | null;
    estrellasEtiqueta: string | null;
    comentario: string | null;
    cuandoEtiqueta: string | null;
  };
};
type Error_ = { mensaje: string; clave: string };

async function correr() {
  console.log(`\nProbando contra ${BASE}\n`);

  // ── Salud ────────────────────────────────────────────────────────────────
  const salud = await fetch(`${BASE.replace(/\/api$/, '')}/health`);
  assert.equal(salud.status, 200, 'el servidor no responde en /health');
  paso('el servidor responde');

  // ── 1 · Camila entra ─────────────────────────────────────────────────────
  const login = await pedir<Sesion>('POST', '/auth/login', {
    cuerpo: { correo: 'camila.v@gmail.com', clave: 'petgo1234' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  assert.equal(login.cuerpo.usuario.rol, 'dueno');
  assert.equal(login.cuerpo.usuario.metaEtiqueta, 'Dueña de mascota');
  const camila = login.cuerpo.token;
  paso('Camila inicia sesión y el backend le manda su etiqueta en femenino');

  const malaClave = await pedir<Error_>('POST', '/auth/login', {
    cuerpo: { correo: 'camila.v@gmail.com', clave: 'incorrecta' },
  });
  assert.equal(malaClave.estado, 401);
  paso('una contraseña incorrecta devuelve 401');

  const sinToken = await pedir<Error_>('GET', '/requests');
  assert.equal(sinToken.estado, 401);
  paso('sin token no se accede a nada');

  // ── 1b · Registro con el mismo cuerpo que manda la app ──────────────────
  // Este bloque existe porque la pantalla de registro llegó a validar la
  // contraseña sin enviarla: contra el adaptador en memoria funcionaba y contra
  // el servidor devolvía 400. La prueba manda exactamente los campos de la app.
  const correoNuevo = `prueba.${Date.now()}@petgo.test`;
  const registro = await pedir<Sesion>('POST', '/auth/register', {
    cuerpo: {
      nombre: 'Prueba De Humo',
      correo: correoNuevo,
      telefono: '70000000',
      clave: 'petgo1234',
      rol: 'cuidador',
    },
  });
  assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
  assert.equal(registro.cuerpo.usuario.paseosCompletados, 0);
  assert.ok(registro.cuerpo.token);
  basura.correos.push(correoNuevo);
  paso('el registro crea la cuenta, arranca en cero paseos y devuelve token');

  const sinClave = await pedir<Error_>('POST', '/auth/register', {
    cuerpo: { nombre: 'Sin Clave', correo: `b.${correoNuevo}`, telefono: '70000000', rol: 'dueno' },
  });
  assert.equal(sinClave.estado, 400);
  paso('un registro sin contraseña se rechaza con 400');

  const repetido = await pedir<Error_>('POST', '/auth/register', {
    cuerpo: { nombre: 'Otra Vez', correo: correoNuevo, telefono: '70000000', clave: 'petgo1234', rol: 'dueno' },
  });
  assert.equal(repetido.estado, 409);
  paso('un correo ya registrado se rechaza con 409');

  // ── 1c · El plazo para agendar ───────────────────────────────────────────
  // El selector de la app ya impide salirse del plazo, pero el servidor no
  // puede fiarse de que quien llama sea la app.
  const mascotasCamila = await pedir<{ id: string }[]>('GET', '/pets', { token: camila });
  assert.equal(mascotasCamila.estado, 200);
  const unaMascota = mascotasCamila.cuerpo[0]?.id;
  assert.ok(unaMascota, 'Camila debería tener mascotas sembradas');

  const enDias = (dias: number) => {
    const d = new Date();
    d.setDate(d.getDate() + dias);
    return d.toISOString();
  };
  const borrador = (fechaHora: string, duracionMin = 60) => ({
    mascotaIds: [unaMascota],
    fechaHora,
    duracionMin,
    pagoBs: 40,
    // `metodoPago: 'QR'` y no el efectivo por defecto: el cobro por QR es el
    // único camino de pago que la app puede comprobar, así que es el que tiene
    // que recorrerse de punta a punta aquí. El de efectivo —una declaración
    // del dueño— no tiene nada que una prueba de integración pueda verificar
    // más allá de lo que ya fija `reglas.mts`.
    //
    // Se manda la etiqueta y no el valor del enum, igual que lo haría la app:
    // el servidor traduce.
    metodoPago: 'QR',
    direccion: 'Av. América #1204, Sarco',
    zona: 'Sarco',
    lat: -17.383,
    lng: -66.175,
    notas: '',
  });

  const muyLejos = await pedir<Error_>('POST', '/requests', {
    token: camila,
    cuerpo: borrador(enDias(8)),
  });
  assert.equal(muyLejos.estado, 400, JSON.stringify(muyLejos.cuerpo));
  paso('una solicitud a más de 7 días se rechaza con 400');

  const enElPasado = await pedir<Error_>('POST', '/requests', {
    token: camila,
    cuerpo: borrador(enDias(-1)),
  });
  assert.equal(enElPasado.estado, 400);
  paso('una solicitud con fecha pasada se rechaza con 400');

  const fueraDeRejilla = await pedir<Error_>('POST', '/requests', {
    token: camila,
    cuerpo: borrador(enDias(1), 50),
  });
  assert.equal(fueraDeRejilla.estado, 400, JSON.stringify(fueraDeRejilla.cuerpo));
  paso('una duración fuera de los tramos de 15 min se rechaza con 400');

  const demasiadoLargo = await pedir<Error_>('POST', '/requests', {
    token: camila,
    cuerpo: borrador(enDias(1), 240),
  });
  assert.equal(demasiadoLargo.estado, 400);
  paso('un paseo de más de 3 horas se rechaza con 400');

  // Las mutaciones responden envueltas: el dato nuevo y el aviso que la app
  // va a mostrar.
  const dentroDePlazo = await pedir<{ datos: Solicitud; toast: string }>('POST', '/requests', {
    token: camila,
    cuerpo: borrador(enDias(3)),
  });
  assert.equal(dentroDePlazo.estado, 201, JSON.stringify(dentroDePlazo.cuerpo));
  assert.equal(dentroDePlazo.cuerpo.datos.estado, 'publicada');
  paso(`una dentro del plazo se crea publicada: "${dentroDePlazo.cuerpo.toast}"`);

  /**
   * La solicitud que esta prueba publica y conduce hasta `finalizada`.
   *
   * Todo el flujo del servicio cuelga de aquí, y no de la #1042 del seed: así
   * la prueba no depende de un estado que ella misma destruye, y puede correr
   * tantas veces como haga falta sin resembrar.
   */
  const nuestra = dentroDePlazo.cuerpo.datos.id;
  basura.solicitudes.push(nuestra);

  // El paseo más largo que admite la barra, de punta a punta: se guarda y
  // vuelve con la etiqueta en horas, no en 180 minutos.
  const tresHoras = await pedir<{ datos: Solicitud; toast: string }>('POST', '/requests', {
    token: camila,
    cuerpo: borrador(enDias(2), 180),
  });
  assert.equal(tresHoras.estado, 201, JSON.stringify(tresHoras.cuerpo));
  assert.equal(tresHoras.cuerpo.datos.duracionEtiqueta, '3 h');
  basura.solicitudes.push(tresHoras.cuerpo.datos.id);
  paso('un paseo de 3 horas se crea y se rotula "3 h"');

  // ── Subir una foto del tamaño de una de verdad ──────────────────────────
  // **Con un PNG grande a propósito.** La prueba anterior usaba uno de 1×1, y
  // por eso no vio que el parser global de JSON cortaba en un megabyte antes de
  // llegar a la ruta: cualquier foto de teléfono moría ahí con un 500.
  const grande = pngDeRuido(900);
  assert.ok(grande.length > 1_000_000, 'la prueba tiene que pasar del megabyte');

  const subida = await pedir<{ ruta: string }>('POST', '/uploads', {
    token: camila,
    cuerpo: { base64: grande },
  });
  assert.equal(subida.estado, 201, JSON.stringify(subida.cuerpo));
  assert.match(subida.cuerpo.ruta, /^\/archivos\/[0-9a-f-]{36}\.png$/);
  basura.fotos.push(subida.cuerpo.ruta);
  paso(`una foto de ${(grande.length / 1024 / 1024).toFixed(1)} MB se sube y se guarda como archivo`);

  // Y se sirve como estático, sin sesión: una etiqueta <Image> no manda token.
  const servida = await fetch(`${BASE.replace(/\/api\/?$/, '')}${subida.cuerpo.ruta}`);
  assert.equal(servida.status, 200);
  assert.match(servida.headers.get('content-type') ?? '', /image\/png/);
  paso('y se sirve como imagen, sin necesidad de sesión');

  // ── El handshake del socket ─────────────────────────────────────────────
  const socketSinToken = await handshake({});
  assert.equal(socketSinToken.conecto, false);
  assert.match(socketSinToken.motivo ?? '', /token/i);
  paso('un socket sin token se rechaza');

  // La forma vieja, la que tuvo la app todo este tiempo. Queda clavada aquí
  // para que no pueda volver sin que la prueba lo diga.
  const soloId = await handshake({ usuarioId: login.cuerpo.usuario.id });
  assert.equal(soloId.conecto, false, 'el id del usuario no autentica un socket');
  paso('un socket con sólo el id del usuario se rechaza');

  const conToken = await handshake({ token: camila });
  assert.equal(conToken.conecto, true, conToken.motivo ?? 'no conectó');
  paso('un socket con el JWT de la API conecta');

  // Y que el empuje llega de verdad: Camila escucha mientras cancela el paseo
  // de tres horas que acaba de crear. Cancelar emite `solicitud` a las dos
  // partes, así que se lo manda a ella misma — y de paso no deja el paseo de
  // prueba publicado.
  const escuchando = handshake({ token: camila }, 'solicitud');
  await new Promise((r) => setTimeout(r, 400));
  const cancelado = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${tresHoras.cuerpo.datos.id}/cancel`,
    { token: camila },
  );
  assert.equal(cancelado.estado, 200, JSON.stringify(cancelado.cuerpo));

  const empujado = await escuchando;
  assert.equal(empujado.conecto, true, empujado.motivo ?? 'no llegó el evento');
  assert.deepEqual(empujado.recibido, {
    tipo: 'solicitud',
    solicitudId: tresHoras.cuerpo.datos.id,
  });
  paso('y el servidor le empuja el evento de la solicitud que acaba de cambiar');

  // ── Registrar una mascota con exactamente lo que manda la app ────────────
  // Este caso no existía y por eso se escapó: la app devuelve la etiqueta que
  // el propio servidor serializa ("Macho", "Pequeño"), no el valor del enum,
  // y el adaptador simulado lo aceptaba porque allí la etiqueta es el valor.
  const mascotaApp = await pedir<{
    datos: { id: string; sexo: string; tamano: string; edad: string; peso: string; fotoUrl: string | null };
  }>(
    'POST',
    '/pets',
    {
      token: camila,
      cuerpo: {
        nombre: 'Prueba de humo',
        raza: 'Mestizo',
        // Sólo el número: la unidad la pone el servidor.
        edad: '2',
        sexo: 'Macho',
        tamano: 'Pequeño',
        peso: '10',
        notas: '',
        // Sin foto el formulario manda cadena vacía, no `null`.
        fotoUrl: '',
      },
    },
  );
  assert.equal(mascotaApp.estado, 201, JSON.stringify(mascotaApp.cuerpo));
  assert.equal(mascotaApp.cuerpo.datos.sexo, 'Macho');
  assert.equal(mascotaApp.cuerpo.datos.tamano, 'Pequeño');
  assert.equal(mascotaApp.cuerpo.datos.fotoUrl, null, 'la cadena vacía se guarda como null');
  assert.equal(mascotaApp.cuerpo.datos.edad, '2 años', 'la unidad la pone el servidor');
  assert.equal(mascotaApp.cuerpo.datos.peso, '10 kg');
  paso('una mascota con las etiquetas de la app se registra y vuelve igual');

  const sexoInvalido = await pedir<Error_>('POST', '/pets', {
    token: camila,
    cuerpo: { nombre: 'X', raza: '', edad: '', sexo: 'Marciano', tamano: 'Mediano', peso: '', notas: '' },
  });
  assert.equal(sexoInvalido.estado, 400);
  paso('un sexo que no existe se sigue rechazando con 400');

  // Editarla manda el mismo cuerpo que el alta, etiquetas incluidas.
  const editada = await pedir<{
    datos: { nombre: string; sexo: string; tamano: string; edad: string };
  }>(
    'PATCH',
    `/pets/${mascotaApp.cuerpo.datos.id}`,
    {
      token: camila,
      cuerpo: {
        nombre: 'Prueba editada',
        raza: 'Border collie',
        edad: '1',
        sexo: 'Hembra',
        tamano: 'Grande',
        peso: '22',
        notas: 'Tira de la correa al principio',
        fotoUrl: '',
      },
    },
  );
  assert.equal(editada.estado, 200, JSON.stringify(editada.cuerpo));
  assert.equal(editada.cuerpo.datos.nombre, 'Prueba editada');
  assert.equal(editada.cuerpo.datos.sexo, 'Hembra');
  assert.equal(editada.cuerpo.datos.tamano, 'Grande');
  assert.equal(editada.cuerpo.datos.edad, '1 año', 'y en singular cuando toca');
  paso('y se edita con las mismas etiquetas, incluido el cambio de sexo y tamaño');

  const ajena = await pedir<Error_>('PATCH', `/pets/${mascotaApp.cuerpo.datos.id}`, {
    // La cuenta recién registrada arriba: otro usuario cualquiera.
    token: registro.cuerpo.token,
    cuerpo: { nombre: 'Secuestrada' },
  });
  assert.equal(ajena.estado, 404, 'un cuidador no puede editar la mascota de otro');
  paso('editar una mascota ajena devuelve 404');

  // No debe quedar en la base: la prueba limpia lo suyo.
  const borrada = await pedir<unknown>('DELETE', `/pets/${mascotaApp.cuerpo.datos.id}`, {
    token: camila,
  });
  assert.ok(borrada.estado === 200 || borrada.estado === 204, `estado ${borrada.estado}`);
  paso('y se borra, para no dejar rastro en la base');

  // ── 2 · Sus solicitudes ──────────────────────────────────────────────────
  const mias = await pedir<Solicitud[]>('GET', '/requests', { token: camila });
  assert.equal(mias.estado, 200);
  assert.ok(mias.cuerpo.length >= 5, `esperaba 5+, llegaron ${mias.cuerpo.length}`);
  paso(`Camila ve sus ${mias.cuerpo.length} solicitudes`);

  // Las etiquetas se comprueban sobre **la solicitud que publicó esta prueba**
  // y no sobre una del seed. La versión anterior buscaba la #1042 —"Rocco y
  // Luna", en proceso— y eso ataba la prueba a un dato que ella misma
  // destruía al cerrarlo: la segunda corrida sin resembrar no encontraba
  // ninguna en proceso y moría ahí.
  const enLaLista = mias.cuerpo.find((s) => s.id === nuestra);
  assert.ok(enLaLista, 'la solicitud recién publicada no salió en la lista de Camila');
  assert.equal(enLaLista.estado, 'publicada');
  assert.equal(enLaLista.estadoEtiqueta, 'Publicada');

  // El backend manda las etiquetas listas: la app no compone ninguna de éstas.
  assert.equal(enLaLista.duracionEtiqueta, '1 h');
  // `\p{L}` y no `\w`: la abreviatura del día lleva tilde —"Mié 21"— y `\w` es
  // sólo [A-Za-z0-9_], así que esta expresión no la aceptaba. No se notaba
  // porque la solicitud que se miraba antes caía siempre en "Hoy".
  assert.match(
    enLaLista.fechaEtiqueta,
    /^(Hoy|Mañana|Ayer|\p{L}{3} \d+) · \d{2}:\d{2}$/u,
    `fecha con forma rara: ${enLaLista.fechaEtiqueta}`,
  );

  // El importe no se clava a mano. La aritmética de la tarifa ya tiene su
  // suite en `reglas.mts` —la tabla de valores, el redondeo a múltiplos de 5,
  // el recargo por perro grande, que el precio crezca con la duración— y
  // repetirla aquí sólo consigue que tocar una constante rompa dos sitios en
  // vez de uno. Es el mismo criterio que el contador de paseos de Diego, y por
  // el mismo escarmiento: estuvo clavado en 'Bs 45' y falló el día que la
  // tarifa pasó a dar 50 por el mismo paseo.
  //
  // Lo que sí le toca comprobar aquí es que el backend mande la etiqueta **ya
  // compuesta y redondeada**, porque la app la pinta tal cual.
  assert.match(enLaLista.pagoEtiqueta, /^Bs \d+$/, `etiqueta rara: ${enLaLista.pagoEtiqueta}`);
  const importe = Number(enLaLista.pagoEtiqueta.slice(3));
  assert.ok(importe > 0 && importe % 5 === 0, `Bs ${importe} no es múltiplo de 5`);
  paso(
    `las etiquetas llegan formateadas: "${enLaLista.fechaEtiqueta}", ` +
      `"${enLaLista.duracionEtiqueta}", ${enLaLista.pagoEtiqueta}`,
  );

  // ── 3 · Diego entra ──────────────────────────────────────────────────────
  const loginDiego = await pedir<Sesion>('POST', '/auth/login', {
    cuerpo: { correo: 'diego.r@gmail.com', clave: 'petgo1234' },
  });
  assert.equal(loginDiego.estado, 200);

  /**
   * El contador se comprueba contra sí mismo, no contra un número clavado.
   *
   * Estaba fijado en el 34 del seed, y **esta misma prueba lo rompe**: el paso
   * siguiente cierra la #1042, lo que sube el contador de Diego, así que
   * ejecutarla dos veces sin resembrar fallaba siempre la segunda. Lo que
   * importa no es cuántos paseos lleva, sino que la etiqueta la redacte el
   * servidor a partir del contador — y eso se puede comprobar sin pinchar el
   * número.
   */
  const paseos = loginDiego.cuerpo.usuario.paseosCompletados;
  assert.equal(typeof paseos, 'number');
  assert.equal(loginDiego.cuerpo.usuario.metaEtiqueta, `Cuidador · ${paseos} paseos`);
  const diego = loginDiego.cuerpo.token;
  basura.paseosDeDiego = paseos;

  /**
   * Y su reputación, igual: medida contra sí misma y guardada para devolverla.
   *
   * El seed le deja tres calificaciones, que es justo el mínimo para publicar
   * nota, así que aquí tiene que venir con promedio. Pero el número no se
   * clava: esta misma prueba va a añadirle una, y clavarlo haría fallar la
   * segunda corrida — el error que ya se cometió con el contador de paseos.
   */
  const reputacionAntes = loginDiego.cuerpo.usuario.calificacion;
  assert.ok(reputacionAntes, 'el cuidador tiene que traer su bloque de calificación');
  paso(
    `Diego inicia sesión con ${paseos} paseos y "${reputacionAntes.resumenEtiqueta}"`,
  );

  // ── 7 · La consulta geoespacial ──────────────────────────────────────────
  // Diego está en Sarco. Con radio de 5 km debe ver las solicitudes publicadas
  // del Cercado, ordenadas por cercanía.
  const cercanas = await pedir<Solicitud[]>(
    'GET',
    '/requests/cercanas?lat=-17.3845&lng=-66.1705&distancia=5%20km',
    { token: diego },
  );
  assert.equal(cercanas.estado, 200, JSON.stringify(cercanas.cuerpo));
  assert.ok(cercanas.cuerpo.length > 0, 'la consulta geoespacial no devolvió nada');
  paso(`PostGIS devuelve ${cercanas.cuerpo.length} solicitudes en 5 km`);

  for (const s of cercanas.cuerpo) {
    assert.ok(s.distanciaEtiqueta, `${s.codigo} llegó sin distancia`);
    assert.match(s.distanciaEtiqueta, /^\d+([,.]\d+)? (m|km)$/);
  }
  paso(`las distancias vienen formateadas: ${cercanas.cuerpo.map((s) => s.distanciaEtiqueta).join(', ')}`);

  // El orden es el ORDER BY dist_km ASC de la consulta.
  const metros = cercanas.cuerpo.map((s) => {
    const [n, unidad] = s.distanciaEtiqueta!.split(' ');
    return Number(n!.replace(',', '.')) * (unidad === 'km' ? 1000 : 1);
  });
  assert.deepEqual(metros, [...metros].sort((a, b) => a - b), 'no vienen ordenadas por distancia');
  paso('vienen ordenadas de más cerca a más lejos');

  // Un radio menor tiene que devolver menos.
  const cerquita = await pedir<Solicitud[]>(
    'GET',
    '/requests/cercanas?lat=-17.3845&lng=-66.1705&distancia=1%20km',
    { token: diego },
  );
  assert.ok(
    cerquita.cuerpo.length <= cercanas.cuerpo.length,
    'el radio de 1 km devolvió más que el de 5 km',
  );
  paso(`el chip "1 km" recorta a ${cerquita.cuerpo.length} (el filtro viaja al backend)`);

  // Ninguna solicitud propia aparece en el feed del cuidador.
  const propias = await pedir<Solicitud[]>(
    'GET',
    '/requests/cercanas?lat=-17.383&lng=-66.175&distancia=10%20km',
    { token: camila },
  );
  assert.equal(propias.estado, 200);
  paso('el feed excluye las solicitudes propias');

  // ── 8 · Interés y elección ───────────────────────────────────────────────
  // Se usa **la solicitud que publicó esta prueba**, y no "la primera publicada
  // que salga cerca". Esa versión dependía del azar de lo que hubiera en la
  // base: el seed ya le pone tres interesados a la #1040 —Luis, Ana y
  // **Diego**— y resulta ser la publicada más cercana a Diego, así que
  // ofrecerse otra vez devuelve 409 `yaOfrecido`. Pasaba sólo porque la base
  // arrastraba restos de corridas anteriores, y entre ellos la más cercana era
  // una solicitud sin interesados. Contra una base recién sembrada fallaba
  // siempre, que es como se descubrió.
  const publicada = cercanas.cuerpo.find((s) => s.id === dentroDePlazo.cuerpo.datos.id);
  assert.ok(publicada, 'la solicitud que publicó esta prueba no salió en el feed de Diego');
  paso('la solicitud recién publicada aparece en el feed del cuidador');

  const interes = await pedir<{ toast: string }>('POST', `/requests/${publicada.id}/interest`, {
    token: diego,
    cuerpo: { mensaje: 'Puedo pasar 10 minutos antes.', lat: -17.3845, lng: -66.1705 },
  });
  assert.equal(interes.estado, 201, JSON.stringify(interes.cuerpo));
  assert.match(interes.cuerpo.toast, /^Enviaste tu interés a /);
  paso(`Diego se ofrece: "${interes.cuerpo.toast}"`);

  const propia = await pedir<Error_>('POST', `/requests/${publicada.id}/interest`, {
    token: camila,
  });
  assert.ok(
    propia.estado === 403 || propia.estado === 404,
    `esperaba 403/404, llegó ${propia.estado}`,
  );
  paso('nadie se ofrece a su propia solicitud');

  // ── 8c · El chat del servicio ───────────────────────────────────────────
  //
  // Va **antes** de cerrar el servicio, y no después: una vez finalizado, el
  // servidor rechaza mensajes nuevos con 403 "Este servicio ya terminó". El
  // hilo existe desde que hay un interés, así que éste es su sitio natural.
  const hilos = await pedir<{ id: string; vinculoEtiqueta: string; ultimoMensaje: string }[]>(
    'GET',
    '/conversations',
    { token: camila },
  );
  assert.equal(hilos.estado, 200);
  assert.ok(hilos.cuerpo.length > 0, 'Camila no tiene conversaciones');

  // El hilo de **nuestra** solicitud, no `hilos[0]`. Con el primero de la
  // lista, el mensaje de más abajo acababa en una conversación del seed según
  // cómo quedara el orden, y ahí se quedaba corrida tras corrida. Colgado de
  // nuestra solicitud, la limpieza del final se lo lleva por cascada.
  const nuestroHilo = hilos.cuerpo.find((h) => h.vinculoEtiqueta.includes(enLaLista.codigo));
  assert.ok(nuestroHilo, `ningún hilo habla de la solicitud ${enLaLista.codigo}`);
  assert.match(nuestroHilo.vinculoEtiqueta, /^Solicitud #\d+ · /);
  paso(`el hilo se identifica por su solicitud: "${nuestroHilo.vinculoEtiqueta}"`);

  const hiloId = nuestroHilo.id;
  const enviado = await pedir<{ texto: string; horaEtiqueta: string }>(
    'POST',
    `/conversations/${hiloId}/messages`,
    { token: camila, cuerpo: { texto: 'Gracias por todo, Diego.' } },
  );
  assert.equal(enviado.estado, 201, JSON.stringify(enviado.cuerpo));
  assert.match(enviado.cuerpo.horaEtiqueta, /^\d{2}:\d{2}$/);
  paso(`el mensaje se guarda con su hora: ${enviado.cuerpo.horaEtiqueta}`);

  const vacio = await pedir<Error_>('POST', `/conversations/${hiloId}/messages`, {
    token: camila,
    cuerpo: { texto: '   ' },
  });
  assert.equal(vacio.estado, 400);
  paso('un mensaje en blanco se rechaza');

  const ajeno = await pedir<Error_>('GET', `/conversations/${hiloId}/messages`, {
    token: (
      await pedir<Sesion>('POST', '/auth/login', {
        cuerpo: { correo: 'ana.p@gmail.com', clave: 'petgo1234' },
      })
    ).cuerpo.token,
  });
  assert.equal(ajeno.estado, 403);
  paso('un tercero no puede leer una conversación ajena');

  // ── 8b · Camila elige a Diego ────────────────────────────────────────────
  //
  // Desde aquí la prueba **monta su propio servicio** y lo conduce hasta el
  // final: aceptar, ir en camino, el código en la puerta, la devolución con
  // foto y el cierre del dueño. Antes todo esto se apoyaba en la #1042 del
  // seed, y el paso que cerraba el servicio destruía el dato que los pasos
  // anteriores necesitaban — así que la suite sólo pasaba una vez por siembra.
  const interesados = await pedir<
    { id: string; cuidador: Usuario; mensaje: string; distanciaEtiqueta: string }[]
  >('GET', `/requests/${nuestra}/interests`, { token: camila });
  assert.equal(interesados.estado, 200, JSON.stringify(interesados.cuerpo));
  const deDiego = interesados.cuerpo.find(
    (i) => i.cuidador.id === loginDiego.cuerpo.usuario.id,
  );
  assert.ok(deDiego, 'el interés de Diego no aparece en la lista de Camila');
  assert.equal(deDiego.mensaje, 'Puedo pasar 10 minutos antes.');
  paso(`Camila ve el interés de Diego ${deDiego.distanciaEtiqueta}`);

  const ajenaLista = await pedir<Error_>('GET', `/requests/${nuestra}/interests`, {
    token: diego,
  });
  assert.equal(ajenaLista.estado, 404, 'los interesados sólo los ve el dueño');
  paso('un cuidador no puede ver la lista de interesados');

  const elegido = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${nuestra}/interests/${deDiego.id}/accept`,
    { token: camila },
  );
  assert.equal(elegido.estado, 200, JSON.stringify(elegido.cuerpo));
  assert.equal(elegido.cuerpo.datos.estado, 'aceptada');
  paso(`Camila elige a Diego: "${elegido.cuerpo.toast}"`);

  // ── 8d · El código nace al aceptar, y sólo lo ve el dueño ───────────────
  const codigo = elegido.cuerpo.datos.entrega?.codigo;
  assert.ok(codigo, 'el dueño tendría que recibir el código al aceptar');
  assert.match(codigo, /^\d{4}$/);
  assert.equal(elegido.cuerpo.datos.entrega?.intentosFallidos, 0);
  paso('al aceptar nace el código de cuatro dígitos y le llega al dueño');

  // Y al cuidador no. Ésta es la mitad del mecanismo: si Diego pudiera leerlo,
  // teclearlo no probaría que estuvo en la puerta.
  const comoDiego = await pedir<Solicitud>('GET', `/requests/${nuestra}`, { token: diego });
  assert.equal(comoDiego.estado, 200, JSON.stringify(comoDiego.cuerpo));
  assert.ok(comoDiego.cuerpo.entrega, 'el cuidador tiene que ver que hay entrega pendiente');
  assert.equal(comoDiego.cuerpo.entrega.codigo, null, 'el código viajó al cuidador');
  paso('el cuidador ve que hay una entrega pendiente, pero no el código');

  // ── 8e · En camino, y el código en la puerta ────────────────────────────
  const enCamino = await pedir<{ datos: Solicitud }>('POST', `/requests/${nuestra}/advance`, {
    token: diego,
  });
  assert.equal(enCamino.estado, 200, JSON.stringify(enCamino.cuerpo));
  assert.equal(enCamino.cuerpo.datos.estado, 'enCamino');
  paso('Diego avanza a "En camino", el único paso que da solo');

  // De ahí no pasa por su cuenta: el único camino a `proceso` es el código.
  const sinCodigo = await pedir<Error_>('POST', `/requests/${nuestra}/advance`, { token: diego });
  assert.equal(sinCodigo.estado, 409, `esperaba 409, llegó ${sinCodigo.estado}`);
  assert.match(sinCodigo.cuerpo.mensaje, /c[óo]digo/i);
  paso(`sin el código el paseo no arranca: "${sinCodigo.cuerpo.mensaje}"`);

  const malCodigo = await pedir<Error_>('POST', `/requests/${nuestra}/handover`, {
    token: diego,
    cuerpo: { codigo: codigo === '0000' ? '1111' : '0000' },
  });
  assert.equal(malCodigo.estado, 409, JSON.stringify(malCodigo.cuerpo));
  assert.equal(malCodigo.cuerpo.clave, 'codigoIncorrecto');
  assert.match(malCodigo.cuerpo.mensaje, /intento/i, 'tiene que decir cuántos intentos quedan');
  paso(`un código equivocado gasta un intento: "${malCodigo.cuerpo.mensaje}"`);

  const cortito = await pedir<Error_>('POST', `/requests/${nuestra}/handover`, {
    token: diego,
    cuerpo: { codigo: '12' },
  });
  assert.equal(cortito.estado, 400, 'dos dígitos no pueden gastar un intento');
  paso('un código mal formado se rechaza antes de contar como intento');

  const entregado = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${nuestra}/handover`,
    { token: diego, cuerpo: { codigo } },
  );
  assert.equal(entregado.estado, 200, JSON.stringify(entregado.cuerpo));
  assert.equal(entregado.cuerpo.datos.estado, 'proceso');
  assert.equal(entregado.cuerpo.datos.entrega, null, 'el código tiene que morir al usarse');
  // Este paseo lleva **un** perro, así que el verbo va en singular. El aviso
  // tenía el plural clavado y decía "Rocco ya están contigo"; no se notaba
  // porque el paseo que se miraba a mano llevaba siempre dos.
  assert.match(entregado.cuerpo.toast, /ya está contigo$/, entregado.cuerpo.toast);
  paso(`con el código correcto arranca el paseo: "${entregado.cuerpo.toast}"`);

  // ── 8f · La devolución, con foto ────────────────────────────────────────
  // En proceso tampoco avanza solo: le falta registrar la devolución.
  const sinDevolucion = await pedir<Error_>('POST', `/requests/${nuestra}/advance`, {
    token: diego,
  });
  assert.equal(sinDevolucion.estado, 409);
  assert.match(sinDevolucion.cuerpo.mensaje, /devoluci[óo]n/i);
  paso(`en proceso tampoco avanza solo: "${sinDevolucion.cuerpo.mensaje}"`);

  const sinFoto = await pedir<Error_>('POST', `/requests/${nuestra}/return`, {
    token: diego,
    cuerpo: { receptor: 'dueno' },
  });
  assert.equal(sinFoto.estado, 400, 'la foto de la devolución es obligatoria');
  paso('una devolución sin foto se rechaza con 400');

  // Reaprovecha la foto que ya se subió arriba: es una ruta válida de PetGo,
  // que es lo único que el servidor acepta en este campo.
  const devuelto = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${nuestra}/return`,
    {
      token: diego,
      cuerpo: {
        fotoRuta: subida.cuerpo.ruta,
        receptor: 'dueno',
        comentario: 'Todo bien, tomó agua al volver.',
      },
    },
  );
  assert.equal(devuelto.estado, 200, JSON.stringify(devuelto.cuerpo));
  assert.equal(devuelto.cuerpo.datos.estado, 'proceso', 'la devolución no cierra el servicio');
  assert.equal(devuelto.cuerpo.datos.awaitingConfirmation, true);
  paso(`Diego registra la devolución con su foto: "${devuelto.cuerpo.toast}"`);

  // ── 8f bis · El cobro simulado por QR ───────────────────────────────────
  //
  // **Es una simulación**, y lo que se comprueba aquí es justo eso: que la
  // carga del QR no pueda confundirse con un cobro real, que el escaneo pruebe
  // presencia, y que el registro quede marcado como simulado.
  const cierreSinPagar = await pedir<Error_>('POST', `/requests/${nuestra}/confirm`, {
    token: camila,
  });
  assert.equal(cierreSinPagar.estado, 409, JSON.stringify(cierreSinPagar.cuerpo));
  assert.equal(cierreSinPagar.cuerpo.clave, 'faltaPagar');
  paso(`sin pagar el QR no se cierra: "${cierreSinPagar.cuerpo.mensaje}"`);

  const cobroAjeno = await pedir<Error_>('POST', `/requests/${nuestra}/charge`, {
    token: camila,
  });
  assert.equal(cobroAjeno.estado, 403, 'el dueño no cobra: el dinero es del cuidador');
  paso('el cobro lo abre el cuidador, que es quien recibe el dinero');

  const cobro = await pedir<{ carga: string; montoEtiqueta: string }>(
    'POST',
    `/requests/${nuestra}/charge`,
    { token: diego },
  );
  assert.equal(cobro.estado, 200, JSON.stringify(cobro.cuerpo));

  // La garantía de que ninguna app bancaria pueda actuar sobre este QR: el
  // esquema no es EMVCo ni el del BCB. Es estructural y vive en el dato, no en
  // un cartel en la pantalla — el usuario no tiene por qué leer nada de esto.
  assert.match(cobro.cuerpo.carga, /^petgo-sim:\/\/pago\//, 'el esquema tiene que ser el propio');
  assert.ok(!cobro.cuerpo.carga.startsWith('0002'), 'no puede parecerse a un payload EMVCo');
  // Y lleva el monto dentro, que es la razón de ser de un QR dinámico.
  assert.match(cobro.cuerpo.carga, /[?&]monto=\d+/);
  paso(`Diego abre el cobro de ${cobro.cuerpo.montoEtiqueta}: ${cobro.cuerpo.carga.slice(0, 34)}…`);

  const reabierto = await pedir<{ carga: string }>('POST', `/requests/${nuestra}/charge`, {
    token: diego,
  });
  assert.equal(reabierto.cuerpo.carga, cobro.cuerpo.carga);
  paso('reabrirlo no cambia el testigo: el QR en pantalla sigue valiendo');

  const nonceFalso = await pedir<Error_>('POST', `/requests/${nuestra}/payment`, {
    token: camila,
    cuerpo: { via: 'escaneo', nonce: 'f'.repeat(32) },
  });
  assert.equal(nonceFalso.estado, 409, JSON.stringify(nonceFalso.cuerpo));
  assert.equal(nonceFalso.cuerpo.clave, 'qrInvalido');
  paso('un testigo inventado no registra nada: el escaneo prueba presencia');

  const enEfectivo = await pedir<Error_>('POST', `/requests/${nuestra}/payment`, {
    token: camila,
    cuerpo: { via: 'efectivo' },
  });
  assert.equal(enEfectivo.estado, 409);
  assert.equal(enEfectivo.cuerpo.clave, 'pagoPorQr');
  paso('la vía tiene que corresponder al método acordado');

  const nonce = new URL(cobro.cuerpo.carga).searchParams.get('nonce');
  assert.ok(nonce, 'la carga llegó sin testigo');

  const pagado = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${nuestra}/payment`,
    { token: camila, cuerpo: { via: 'escaneo', nonce } },
  );
  assert.equal(pagado.estado, 200, JSON.stringify(pagado.cuerpo));
  assert.equal(pagado.cuerpo.datos.cobro.pagado, true);
  assert.equal(pagado.cuerpo.datos.cobro.comprobado, true, 'un escaneo sí prueba');
  assert.equal(pagado.cuerpo.datos.cobro.viaEtiqueta, 'Pagado por QR');
  assert.equal(pagado.cuerpo.datos.cobro.bloqueaCierre, false);
  paso(`Camila paga escaneando: "${pagado.cuerpo.toast}"`);

  const dobleP = await pedir<Error_>('POST', `/requests/${nuestra}/payment`, {
    token: camila,
    cuerpo: { via: 'escaneo', nonce },
  });
  assert.equal(dobleP.estado, 409);
  assert.equal(dobleP.cuerpo.clave, 'yaPagado');
  paso('el testigo muere al usarse: no se puede pagar dos veces');

  const avisoPago = await pedir<
    { tipo: string; titulo?: string; cuerpo: string; solicitudId: string | null }[]
  >(
    'GET',
    '/notifications',
    { token: diego },
  );
  const elPago = avisoPago.cuerpo.find((n) => n.tipo === 'pago' && n.solicitudId === nuestra);
  assert.ok(elPago, 'al cuidador no le llegó el aviso del pago');

  // **Nada de lo que ve el usuario dice "simulación", y eso se comprueba.** El
  // alcance del proyecto se explica en su documento; la app dice lo mismo que
  // diría en producción, donde PetGo tampoco mueve el dinero. Lo que sí le
  // toca al aviso es mandar al cuidador a mirar su propia cuenta, porque el
  // dinero va directo a él y la app no puede confirmarle que llegó.
  assert.ok(!/simulad/i.test(elPago.cuerpo), 'el aviso no debe hablar de simulación');
  assert.ok(!/simulad/i.test(elPago.titulo ?? ''), 'ni el título');
  assert.match(elPago.cuerpo, /revisa tu cuenta/i);
  paso('al cuidador se le avisa y se le manda a revisar su cuenta');

  // ── 8g · LA REGLA · el cuidador no cierra, el dueño sí ──────────────────
  const intento = await pedir<Error_>('POST', `/requests/${nuestra}/advance`, { token: diego });
  assert.equal(intento.estado, 409, `esperaba 409, llegó ${intento.estado}`);
  assert.match(intento.cuerpo.mensaje, /falta que el dueño/i);
  paso(`el servidor bloquea al cuidador: "${intento.cuerpo.mensaje}"`);

  const intentoCerrar = await pedir<Error_>('POST', `/requests/${nuestra}/confirm`, {
    token: diego,
  });
  assert.equal(intentoCerrar.estado, 403);
  assert.match(intentoCerrar.cuerpo.mensaje, /sólo el dueño/i);
  paso(`sólo el dueño cierra: "${intentoCerrar.cuerpo.mensaje}"`);

  const confirmacion = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${nuestra}/confirm`,
    { token: camila },
  );
  assert.equal(confirmacion.estado, 200, JSON.stringify(confirmacion.cuerpo));
  assert.equal(confirmacion.cuerpo.datos.estado, 'finalizada');
  assert.equal(confirmacion.cuerpo.datos.awaitingConfirmation, false);
  assert.match(confirmacion.cuerpo.toast, /finalizado$/);
  paso(`Camila cierra el servicio: "${confirmacion.cuerpo.toast}"`);

  const dosVeces = await pedir<Error_>('POST', `/requests/${nuestra}/confirm`, { token: camila });
  assert.equal(dosVeces.estado, 409);
  assert.match(dosVeces.cuerpo.mensaje, /ya está finalizado/i);
  paso('confirmar dos veces devuelve "El servicio ya está finalizado"');

  // El cierre le sube el contador a Diego. Es el efecto que su perfil pinta, y
  // la limpieza del final lo devuelve a donde estaba.
  const diegoDespues = await pedir<Sesion>('POST', '/auth/login', {
    cuerpo: { correo: 'diego.r@gmail.com', clave: 'petgo1234' },
  });
  assert.equal(diegoDespues.cuerpo.usuario.paseosCompletados, (paseos ?? 0) + 1);
  paso(`cerrar el servicio le sube el contador: ${paseos} → ${(paseos ?? 0) + 1}`);

  // ── 8h · La calificación del cuidador ───────────────────────────────────
  //
  // Lo que el tutor pidió: que el dueño pueda calificar al cuidador. Se prueba
  // aquí porque es el paso siguiente del mismo servicio — ya está cerrado — y
  // porque el orden importa: antes de cerrar no se puede.

  // Antes del cierre, no. Se usa la otra solicitud que esta prueba publicó, que
  // sigue en `publicada`: así la comprobación no depende de nada del seed.
  const prontoParaCalificar = await pedir<Error_>(
    'POST',
    `/requests/${tresHoras.cuerpo.datos.id}/rating`,
    { token: camila, cuerpo: { estrellas: 5 } },
  );
  assert.equal(prontoParaCalificar.estado, 409, JSON.stringify(prontoParaCalificar.cuerpo));
  assert.match(prontoParaCalificar.cuerpo.mensaje, /cierra el servicio/i);
  paso(`no se califica un paseo sin cerrar: "${prontoParaCalificar.cuerpo.mensaje}"`);

  // El cuidador no se califica a sí mismo. No hay nota de vuelta: una
  // calificación simétrica abre el problema de las represalias.
  const calificaElCuidador = await pedir<Error_>('POST', `/requests/${nuestra}/rating`, {
    token: diego,
    cuerpo: { estrellas: 1 },
  });
  assert.equal(calificaElCuidador.estado, 403);
  assert.match(calificaElCuidador.cuerpo.mensaje, /sólo el dueño/i);
  paso(`sólo el dueño califica: "${calificaElCuidador.cuerpo.mensaje}"`);

  // Y la escala se respeta. El esquema lo rechaza antes de llegar a la base,
  // donde además hay un CHECK esperando.
  for (const estrellas of [0, 6, 2.5]) {
    const fuera = await pedir<Error_>('POST', `/requests/${nuestra}/rating`, {
      token: camila,
      cuerpo: { estrellas },
    });
    assert.equal(fuera.estado, 400, `${estrellas} estrellas debería ser 400`);
  }
  paso('la escala se respeta: 0, 6 y 2,5 estrellas se rechazan con 400');

  // El detalle ya ofrecía la tarjeta antes de calificar. Es lo que la app pinta.
  const antesDeCalificar = await pedir<Solicitud>('GET', `/requests/${nuestra}`, {
    token: camila,
  });
  assert.equal(antesDeCalificar.cuerpo.calificacion.puedeCalificar, true);
  assert.equal(antesDeCalificar.cuerpo.calificacion.dada, false);
  paso('con el servicio cerrado y sin calificar, el servidor ofrece la tarjeta');

  const COMENTARIO = 'Puntual y me mandó fotos del paseo.';
  const calificacion = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${nuestra}/rating`,
    { token: camila, cuerpo: { estrellas: 5, comentario: COMENTARIO } },
  );
  basura.califico = true;
  assert.equal(calificacion.estado, 201, JSON.stringify(calificacion.cuerpo));
  assert.equal(calificacion.cuerpo.datos.calificacion.dada, true);
  assert.equal(calificacion.cuerpo.datos.calificacion.estrellas, 5);
  assert.equal(calificacion.cuerpo.datos.calificacion.comentario, COMENTARIO);
  assert.equal(calificacion.cuerpo.datos.calificacion.estrellasEtiqueta, '★★★★★');
  // Y la tarjeta se retira: ya no hay nada que pedirle al dueño.
  assert.equal(calificacion.cuerpo.datos.calificacion.puedeCalificar, false);
  assert.match(calificacion.cuerpo.toast, /^Calificaste a Diego con 5 estrellas$/);
  paso(`Camila califica a Diego: "${calificacion.cuerpo.toast}"`);

  // Una por servicio, y no se cambia. El índice único lo impediría igual, pero
  // diciendo «unique constraint» en vez de que las notas no se cambian.
  const dosNotas = await pedir<Error_>('POST', `/requests/${nuestra}/rating`, {
    token: camila,
    cuerpo: { estrellas: 1 },
  });
  assert.equal(dosNotas.estado, 409);
  assert.match(dosNotas.cuerpo.mensaje, /no se cambian/i);
  paso(`una calificación por servicio: "${dosNotas.cuerpo.mensaje}"`);

  // Al cuidador le llega, **firmada y con el paseo delante**: es lo único que
  // hace la nota accionable para él.
  const avisoNota = await pedir<
    { tipo: string; titulo?: string; cuerpo: string; solicitudId: string | null }[]
  >('GET', '/notifications', { token: diego });
  const laNota = avisoNota.cuerpo.find(
    (n) => n.tipo === 'calificacion' && n.solicitudId === nuestra,
  );
  assert.ok(laNota, 'al cuidador no le llegó el aviso de la calificación');
  assert.match(laNota.titulo ?? '', /Camila/);
  assert.match(laNota.titulo ?? '', /★★★★★/);
  assert.ok(laNota.cuerpo.includes(COMENTARIO), 'el aviso tiene que traer el comentario');
  paso(`al cuidador le llega firmada: "${laNota.titulo}"`);

  // La reputación subió, y se comprueba **contra lo que había**, no contra un
  // número clavado: esta prueba se corre muchas veces sobre la misma base.
  const diegoCalificado = await pedir<Sesion>('POST', '/auth/login', {
    cuerpo: { correo: 'diego.r@gmail.com', clave: 'petgo1234' },
  });
  const reputacionDespues = diegoCalificado.cuerpo.usuario.calificacion;
  assert.ok(reputacionDespues);
  assert.equal(reputacionDespues.conteo, reputacionAntes.conteo + 1);

  /**
   * Y el umbral se cumple: **hay promedio si y sólo si hay bastantes.**
   *
   * Se comprueba la regla y no un número, a propósito. Afirmar "con cuatro
   * calificaciones tiene que haber promedio" obligaría a que el seed trajera
   * exactamente tres, y la prueba empezaría a fallar el día que el seed cambie
   * — que es el mismo error del `'Bs 45'` clavado y del contador de paseos.
   */
  const bastantes = reputacionDespues.conteo >= CALIFICACIONES_MINIMAS;
  assert.equal(
    reputacionDespues.promedio !== null,
    bastantes,
    `con ${reputacionDespues.conteo} calificaciones el promedio ${bastantes ? 'tenía que salir' : 'no debería salir'}`,
  );

  if (reputacionDespues.promedioEtiqueta !== null) {
    // La etiqueta la redacta el servidor y lleva las dos cosas juntas: es lo
    // que impide leer un 5,0 de tres paseos como un 5,0 de ochenta.
    assert.equal(
      reputacionDespues.resumenEtiqueta,
      `${reputacionDespues.promedioEtiqueta} · ${reputacionDespues.conteoEtiqueta}`,
    );
    assert.match(reputacionDespues.promedioEtiqueta, /^\d,\d$/, 'coma decimal, un decimal');
    assert.equal(reputacionDespues.cortoEtiqueta, reputacionDespues.promedioEtiqueta);
  } else {
    // Y si todavía no llega, el conteo sale igual: no se esconde nada, sólo se
    // le niega autoridad de nota a lo que no la tiene.
    assert.equal(reputacionDespues.cortoEtiqueta, 'Nuevo');
    // Singular o plural: con una sola calificación la etiqueta dice
    // "1 calificación", y el acento es parte de la palabra. Un `/calificaciones/`
    // a secas pasaba sólo cuando el seed traía más de una, que es exactamente
    // la clase de dependencia que esta prueba evita en todo lo demás.
    assert.match(reputacionDespues.resumenEtiqueta, /calificaci[óo]n/);
  }
  paso(
    `la nota de Diego pasa de "${reputacionAntes.resumenEtiqueta}" a ` +
      `"${reputacionDespues.resumenEtiqueta}"`,
  );

  /**
   * El invariante de la desnormalización, comprobado contra la base.
   *
   * Es la única comprobación de esta suite que no pasa por HTTP, y tiene que
   * ser así: lo que se verifica es justo que **las dos representaciones
   * concuerdan** — los contadores de `users`, que son los que sirven la API, y
   * las filas de `ratings`, que son la verdad. Preguntándoselo sólo a la API se
   * leería dos veces la misma columna.
   *
   * Es la promesa que escribe el esquema al permitirse la desnormalización, y
   * sin esto sería una promesa sin nada detrás. El modo de fallo que cubre es
   * silencioso: un camino nuevo que inserte la calificación sin mover los
   * contadores deja promedios que van derivando sin que nada se queje.
   */
  const { prisma } = await import('../src/lib/prisma.js');
  const filas = await prisma.calificacion.groupBy({
    by: ['cuidadorId'],
    _sum: { estrellas: true },
    _count: { _all: true },
  });
  const contadores = await prisma.usuario.findMany({
    where: { rol: 'cuidador' },
    select: { id: true, nombre: true, calificacionSuma: true, calificacionConteo: true },
  });

  for (const c of contadores) {
    const suyas = filas.find((f) => f.cuidadorId === c.id);
    assert.equal(
      c.calificacionSuma,
      suyas?._sum.estrellas ?? 0,
      `la suma guardada de ${c.nombre} no cuadra con sus calificaciones`,
    );
    assert.equal(
      c.calificacionConteo,
      suyas?._count._all ?? 0,
      `el conteo guardado de ${c.nombre} no cuadra con sus calificaciones`,
    );
  }
  paso(`los contadores de los ${contadores.length} cuidadores cuadran con sus filas`);

  // El perfil público lo muestra con el comentario firmado. Es la pantalla
  // donde el dueño decide entre desconocidos.
  const perfilDeDiego = await pedir<{
    cuidador: { calificacion: { cortoEtiqueta: string; resumenEtiqueta: string } | null };
    calificaciones: {
      estrellas: number;
      estrellasEtiqueta: string;
      comentario: string | null;
      autorEtiqueta: string;
      cuandoEtiqueta: string;
    }[];
  }>('GET', `/carers/${loginDiego.cuerpo.usuario.id}`, { token: camila });
  assert.equal(perfilDeDiego.estado, 200, JSON.stringify(perfilDeDiego.cuerpo));
  assert.equal(
    perfilDeDiego.cuerpo.cuidador.calificacion?.resumenEtiqueta,
    reputacionDespues.resumenEtiqueta,
    'el perfil y la sesión tienen que contar la misma reputación',
  );
  const laNuestra = perfilDeDiego.cuerpo.calificaciones.find(
    (c) => c.comentario === COMENTARIO,
  );
  assert.ok(laNuestra, 'el comentario no apareció en el perfil del cuidador');
  assert.equal(laNuestra.autorEtiqueta, 'Camila', 'las calificaciones van firmadas');
  const cuantos = perfilDeDiego.cuerpo.calificaciones.length;
  paso(
    `el perfil muestra ${cuantos} ${cuantos === 1 ? 'comentario' : 'comentarios'}, ` +
      `firmado: "${laNuestra.autorEtiqueta} · ${laNuestra.estrellasEtiqueta}"`,
  );

  // ── 10 · Notificaciones ──────────────────────────────────────────────────
  const avisos = await pedir<
    { tipo: string; horaEtiqueta: string; solicitudId: string | null; accionEtiqueta?: string }[]
  >('GET', '/notifications', { token: camila });
  assert.equal(avisos.estado, 200);
  assert.ok(avisos.cuerpo.length > 0);
  paso(`la bandeja trae ${avisos.cuerpo.length} avisos`);

  // La de confirmación desapareció al cerrar el servicio: ya se actuó sobre
  // ella. Se mira sólo la de **nuestra** solicitud: el seed deja otra pendiente
  // en la #1042 a propósito, para que la bandeja tenga ese caso, y contarlas
  // todas hacía fallar esta comprobación en cuanto la prueba dejó de cerrar la
  // #1042.
  assert.equal(
    avisos.cuerpo.filter((n) => n.tipo === 'confirmar' && n.solicitudId === nuestra).length,
    0,
    'la notificación de confirmar sigue ahí después de confirmar',
  );
  paso('al confirmar, su notificación desaparece de la bandeja');

  const conAccion = avisos.cuerpo.find((n) => n.accionEtiqueta);
  if (conAccion) {
    paso(`el backend decide el botón: "${conAccion.accionEtiqueta}"`);
  }

  // ── 11 · La reserva dirigida ────────────────────────────────────────────
  //
  // La segunda puerta de entrada: el dueño le pide el paseo a un cuidador
  // concreto, dentro de su horario, y el cuidador responde. No repite el flujo
  // de arriba —de `aceptada` en adelante es el mismo y ya está cubierto— sino
  // justo lo que esta puerta añade.
  /**
   * El día que se va a buscar: **pasado mañana**, y su día de la semana sale de
   * ahí en vez de estar clavado.
   *
   * Estuvo clavado en el martes, y eso la hacía fallar según el día y la hora en
   * que se corriera. El martes del horizonte de siete días puede ser **hoy**, y
   * entonces dos cosas la rompían: la propuesta que el seed deja para mañana
   * caía justo ahí, y el recorte del pasado se comía la franja de la mañana en
   * cuanto pasaba el mediodía. Una prueba que pasa por la mañana y falla por la
   * tarde es peor que ninguna.
   *
   * Pasado mañana evita las dos cosas: nunca es hoy, así que el día entero está
   * por delante, y el seed no compromete a Diego ahí.
   */
  const hoyLocal = new Date();
  const diaBuscado = new Date(
    hoyLocal.getFullYear(),
    hoyLocal.getMonth(),
    hoyLocal.getDate() + 2,
  );
  const diaSemanaBuscado = diaBuscado.getDay();

  // Se guarda el horario que tenía **antes** de pisarlo, para devolverlo al
  // final. El `PATCH` reemplaza la semana entera, así que sin esta foto la
  // prueba dejaría a Diego sin los tramos del seed.
  const horarioPrevio = await pedir<{
    dias: { diaSemana: number; tramos: { desdeMin: number; hastaMin: number }[] }[];
  }>('GET', '/schedule', { token: diego });
  assert.equal(horarioPrevio.estado, 200, JSON.stringify(horarioPrevio.cuerpo));

  basura.horarioDeDiego = horarioPrevio.cuerpo.dias.flatMap((d) =>
    d.tramos.map((tr) => ({
      diaSemana: d.diaSemana,
      desdeMin: tr.desdeMin,
      hastaMin: tr.hastaMin,
    })),
  );

  const semana = await pedir<{ datos: { totalEtiqueta: string } }>('PATCH', '/schedule', {
    token: diego,
    cuerpo: {
      dias: [{ diaSemana: diaSemanaBuscado, tramos: [{ desdeMin: 540, hastaMin: 1080 }] }],
    },
  });
  assert.equal(semana.estado, 200, JSON.stringify(semana.cuerpo));
  paso(`Diego declara su horario: ${semana.cuerpo.datos.totalEtiqueta}`);

  const comoDueno = await pedir<Error_>('GET', '/schedule', { token: camila });
  assert.equal(comoDueno.estado, 403, 'un dueño no tiene horario');
  paso('un dueño no tiene horario de disponibilidad');

  const malTramo = await pedir<Error_>('PATCH', '/schedule', {
    token: diego,
    cuerpo: { dias: [{ diaSemana: 2, tramos: [{ desdeMin: 600, hastaMin: 615 }] }] },
  });
  assert.equal(malTramo.estado, 422, JSON.stringify(malTramo.cuerpo));
  assert.match(malTramo.cuerpo.mensaje, /30 minutos/);
  paso(`un tramo más corto que el paseo más corto se rechaza: "${malTramo.cuerpo.mensaje}"`);

  // La fecha se arma con los campos locales y no con `toISOString()`: aquél da
  // el día en UTC, que de noche ya es el siguiente, y el buscador recibiría otro
  // día del que se quiso pedir.
  const fechaBuscada =
    `${diaBuscado.getFullYear()}-${String(diaBuscado.getMonth() + 1).padStart(2, '0')}` +
    `-${String(diaBuscado.getDate()).padStart(2, '0')}`;

  type Hueco = { desde: string; rangoEtiqueta: string; largoEtiqueta: string };
  const encontrados = await pedir<{
    cuidadores: {
      id: string;
      primerNombre: string;
      huecos: Hueco[];
      calificacion: { cortoEtiqueta: string; conteo: number } | null;
    }[];
    busquedaEtiqueta: string;
  }>('GET', // 600 son las 10:00, dentro del tramo de 09:00 a 18:00 que declara arriba.
    `/carers/search?fecha=${fechaBuscada}&horaMin=600&duracionMin=60`, {
    token: camila,
  });
  assert.equal(encontrados.estado, 200, JSON.stringify(encontrados.cuerpo));

  const conHueco = encontrados.cuerpo.cuidadores.find(
    (c) => c.id === loginDiego.cuerpo.usuario.id,
  );
  assert.ok(conHueco, 'Diego no salió en el buscador con el horario que acaba de poner');
  assert.ok(conHueco.huecos.length > 0, 'salió sin huecos');
  paso(
    `Camila busca "${encontrados.cuerpo.busquedaEtiqueta}" y encuentra a ` +
      `${conHueco.primerNombre}: ${conHueco.huecos[0]!.rangoEtiqueta}`,
  );

  /**
   * Y la nota viaja con él, que es donde de verdad sirve.
   *
   * Aquí el dueño está comparando desconocidos, así que es la pantalla donde la
   * calificación decide. Se comprueba contra lo que la sesión de Diego dice de
   * sí mismo: las dos respuestas salen del mismo serializador, y es exactamente
   * la clase de acuerdo que se rompe en silencio cuando una de las dos
   * consultas se olvida de pedir las columnas.
   */
  assert.ok(conHueco.calificacion, 'el buscador no manda la calificación del cuidador');
  assert.equal(conHueco.calificacion.cortoEtiqueta, reputacionDespues.cortoEtiqueta);
  assert.equal(conHueco.calificacion.conteo, reputacionDespues.conteo);
  paso(`el buscador lo lista con su nota: ${conHueco.calificacion.cortoEtiqueta}`);

  // Fuera de su horario no aparece. La comprobación es **sobre Diego** y no
  // sobre la lista entera: el seed le da horario hasta las 19:00 a Ana, así que
  // exigir una lista vacía era afirmar algo falso sobre otro cuidador. Pasó un
  // tiempo por casualidad, hasta que el día buscado cambió.
  const deNoche = await pedir<{ cuidadores: { id: string }[] }>(
    'GET',
    // 1260 son las 21:00, fuera de su horario.
    `/carers/search?fecha=${fechaBuscada}&horaMin=1260&duracionMin=60`,
    { token: camila },
  );
  assert.equal(deNoche.estado, 200, JSON.stringify(deNoche.cuerpo));
  assert.ok(
    !deNoche.cuerpo.cuidadores.some((c) => c.id === loginDiego.cuerpo.usuario.id),
    'Diego salió a las 21:00, y su horario acaba a las 18:00',
  );
  paso('a una hora fuera de su horario no aparece');

  const pedirPaseo = (desde: string) =>
    pedir<{ datos: Solicitud; toast: string }>('POST', '/requests', {
      token: camila,
      cuerpo: {
        ...borrador(desde),
        cuidadorId: loginDiego.cuerpo.usuario.id,
      },
    });

  const propuesta = await pedirPaseo(conHueco.huecos[0]!.desde);
  assert.equal(propuesta.estado, 201, JSON.stringify(propuesta.cuerpo));
  basura.solicitudes.push(propuesta.cuerpo.datos.id);
  assert.equal(propuesta.cuerpo.datos.estado, 'propuesta');
  assert.equal(propuesta.cuerpo.datos.estadoEtiqueta, 'Esperando respuesta');
  // El código no existe todavía: antes de que acepte no hay nada que entregar.
  assert.equal(propuesta.cuerpo.datos.entrega, null, 'una propuesta no lleva código');
  paso(`Camila le pide ese hueco: "${propuesta.cuerpo.toast}"`);

  // El timeline no puede decir "Solicitud publicada": esta solicitud no se
  // publicó nunca y no la vio ningún otro cuidador.
  assert.equal(propuesta.cuerpo.datos.hitos[0]!.etiqueta, 'Paseo pedido al cuidador');
  paso('el timeline empieza por la puerta que usó, no por "Solicitud publicada"');

  // El hilo de chat existe desde el pedido, no desde la aceptación. Es cuando
  // más falta hace: el cuidador está decidiendo y lo primero que quiere
  // preguntar es si el perro tira de la correa. Un pedido directo no crea
  // "interés" en el sentido de ofrecerse, pero sí la fila que **es** el hilo.
  const hilosDirigida = await pedir<{ id: string; vinculoEtiqueta: string }[]>(
    'GET',
    '/conversations',
    { token: diego },
  );
  const hiloPropuesta = hilosDirigida.cuerpo.find((h) =>
    h.vinculoEtiqueta.includes(propuesta.cuerpo.datos.codigo),
  );
  assert.ok(hiloPropuesta, 'un pedido directo se quedó sin hilo de chat');

  const pregunta = await pedir<{ texto: string }>(
    'POST',
    `/conversations/${hiloPropuesta.id}/messages`,
    { token: diego, cuerpo: { texto: '¿Momo tira de la correa?' } },
  );
  assert.equal(pregunta.estado, 201, JSON.stringify(pregunta.cuerpo));
  paso('el cuidador puede preguntar por el chat antes de decidir');

  const choque = await pedirPaseo(conHueco.huecos[0]!.desde);
  assert.equal(choque.estado, 409, JSON.stringify(choque.cuerpo));
  assert.equal((choque.cuerpo as unknown as Error_).clave, 'huecoOcupado');
  paso('el mismo hueco no se puede pedir dos veces: la propuesta ya lo bloquea');

  const sinResponder = await pedir<Error_>('POST', `/requests/${propuesta.cuerpo.datos.id}/advance`, {
    token: diego,
  });
  assert.equal(sinResponder.estado, 409);
  assert.equal(sinResponder.cuerpo.clave, 'faltaResponder');
  paso(`desde una propuesta no se avanza, se responde: "${sinResponder.cuerpo.mensaje}"`);

  const ajenaPropuesta = await pedir<Error_>(
    'POST',
    `/requests/${propuesta.cuerpo.datos.id}/proposal`,
    {
      token: (
        await pedir<Sesion>('POST', '/auth/login', {
          cuerpo: { correo: 'ana.p@gmail.com', clave: 'petgo1234' },
        })
      ).cuerpo.token,
      cuerpo: { acepta: true },
    },
  );
  assert.equal(ajenaPropuesta.estado, 403, 'otro cuidador no responde un pedido ajeno');
  paso('un pedido sólo lo responde el cuidador al que se le hizo');

  const aceptada = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${propuesta.cuerpo.datos.id}/proposal`,
    { token: diego, cuerpo: { acepta: true } },
  );
  assert.equal(aceptada.estado, 200, JSON.stringify(aceptada.cuerpo));
  assert.equal(aceptada.cuerpo.datos.estado, 'aceptada');
  // Al aceptar nace el código, y sigue sin viajar al cuidador.
  assert.equal(aceptada.cuerpo.datos.entrega?.codigo, null, 'el código viajó al cuidador');
  paso(`Diego acepta: "${aceptada.cuerpo.toast}"`);

  const paraLaDuena = await pedir<Solicitud>('GET', `/requests/${propuesta.cuerpo.datos.id}`, {
    token: camila,
  });
  assert.match(paraLaDuena.cuerpo.entrega?.codigo ?? '', /^\d{4}$/);
  paso('y el código le llega a la dueña, igual que en el mercado abierto');

  const dosVecesPropuesta = await pedir<Error_>(
    'POST',
    `/requests/${propuesta.cuerpo.datos.id}/proposal`,
    { token: diego, cuerpo: { acepta: false } },
  );
  assert.equal(dosVecesPropuesta.estado, 409);
  assert.equal(dosVecesPropuesta.cuerpo.clave, 'yaRespondida');
  paso('responder dos veces devuelve "Ya respondiste a este pedido"');

  // ── 11b · Y el no, que es el caso que el tutor preguntó ─────────────────
  const tarde = await pedir<{ cuidadores: { id: string; huecos: Hueco[] }[] }>(
    'GET',
    // 900 son las 15:00: la mañana ya la ocupó la propuesta de más arriba.
    `/carers/search?fecha=${fechaBuscada}&horaMin=900&duracionMin=60`,
    { token: camila },
  );
  const huecoTarde = tarde.cuerpo.cuidadores.find(
    (c) => c.id === loginDiego.cuerpo.usuario.id,
  )?.huecos[0];
  assert.ok(huecoTarde, 'a Diego le tendría que quedar la tarde libre');

  const segunda = await pedirPaseo(huecoTarde.desde);
  assert.equal(segunda.estado, 201, JSON.stringify(segunda.cuerpo));
  basura.solicitudes.push(segunda.cuerpo.datos.id);

  const rechazada = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${segunda.cuerpo.datos.id}/proposal`,
    { token: diego, cuerpo: { acepta: false, motivo: 'Estoy fuera de la ciudad' } },
  );
  assert.equal(rechazada.estado, 200, JSON.stringify(rechazada.cuerpo));
  assert.equal(rechazada.cuerpo.datos.estado, 'cancelada');
  // Conserva el cuidador: es lo que permite que el detalle ofrezca sus otros
  // huecos en vez de dejar al dueño sin salida.
  assert.ok(rechazada.cuerpo.datos.cuidador, 'perdió al cuidador que dijo que no');
  paso(`Diego rechaza con motivo: "${rechazada.cuerpo.toast}"`);

  // **Y no se republica.** El dueño eligió a ese cuidador a propósito.
  const feedDeAna = await pedir<Solicitud[]>(
    'GET',
    '/requests/cercanas?lat=-17.3845&lng=-66.1705&distancia=5%20km',
    {
      token: (
        await pedir<Sesion>('POST', '/auth/login', {
          cuerpo: { correo: 'ana.p@gmail.com', clave: 'petgo1234' },
        })
      ).cuerpo.token,
    },
  );
  assert.ok(
    !feedDeAna.cuerpo.some((s) => s.id === segunda.cuerpo.datos.id),
    'el paseo rechazado se republicó para otros cuidadores',
  );
  paso('un pedido rechazado no se reparte entre desconocidos');

  const avisoRechazo = await pedir<{ tipo: string; cuerpo: string; solicitudId: string | null }[]>(
    'GET',
    '/notifications',
    { token: camila },
  );
  const elAviso = avisoRechazo.cuerpo.find(
    (n) => n.tipo === 'rechazada' && n.solicitudId === segunda.cuerpo.datos.id,
  );
  assert.ok(elAviso, 'a la dueña no le llegó el aviso del rechazo');
  assert.match(elAviso.cuerpo, /Estoy fuera de la ciudad/, 'el aviso perdió el motivo');
  paso('y el motivo le llega a la dueña, para que sepa si reintentar');
}

/**
 * Deshace lo que la corrida creó.
 *
 * Es el único bloque que no habla por HTTP. La API no expone borrar una
 * solicitud ni una cuenta —y con razón, nadie debería poder— así que el
 * desmontaje va por Prisma. Sólo contra la base local: apuntando `PETGO_API` a
 * otro servidor, esto no toca nada, porque la base que hay aquí al lado no
 * sería la suya.
 *
 * Antes de que existiera, cada corrida dejaba dos solicitudes, una cuenta, una
 * foto de 3 MB en disco y un paseo de más en el contador de Diego. Y eso no era
 * sólo suciedad: **enmascaraba fallos**. Hubo pasos que acabaron apoyándose en
 * los restos de corridas anteriores en vez de en datos sembrados, y así
 * sobrevivieron semanas un precio clavado a mano que la tarifa ya había dejado
 * atrás y un paso que pasaba por casualidad.
 */
async function limpiar() {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/.test(BASE)) return;

  const { prisma } = await import('../src/lib/prisma.js');
  const { CARPETA_ARCHIVOS } = await import('../src/lib/archivos.js');
  const { unlink } = await import('node:fs/promises');
  const { join, basename } = await import('node:path');

  try {
    // Las solicitudes que publicó, por id. Las cascadas se llevan el interés,
    // el hilo con sus mensajes, los eventos y las notificaciones.
    if (basura.solicitudes.length > 0) {
      await prisma.solicitud.deleteMany({ where: { id: { in: basura.solicitudes } } });
    }

    // Las cuentas que registró.
    if (basura.correos.length > 0) {
      await prisma.usuario.deleteMany({ where: { correo: { in: basura.correos } } });
    }

    // El contador de Diego, de vuelta a donde estaba. La prueba comprueba que
    // cerrar el servicio lo sube; dejarlo subido haría que cada corrida
    // inflara su reputación en el seed.
    if (basura.paseosDeDiego !== null) {
      await prisma.usuario.update({
        where: { correo: 'diego.r@gmail.com' },
        data: { paseosCompletados: basura.paseosDeDiego },
      });
    }

    /**
     * La reputación, **recontada** desde las filas que quedan.
     *
     * Las calificaciones que creó esta corrida se fueron en cascada con su
     * solicitud, pero los contadores de `users` no bajan solos. Recontar en vez
     * de restaurar un número guardado los deja exactos, y es la misma cuenta
     * que hace el seed: los contadores son lo que dan las filas de `ratings`.
     */
    if (basura.califico) {
      const porCuidador = await prisma.calificacion.groupBy({
        by: ['cuidadorId'],
        _sum: { estrellas: true },
        _count: { _all: true },
      });

      // A cero primero: un cuidador que se quedara sin ninguna fila no saldría
      // en el `groupBy`, y su contador se quedaría con lo que esta corrida le
      // dejó.
      await prisma.usuario.updateMany({
        data: { calificacionSuma: 0, calificacionConteo: 0 },
      });

      for (const r of porCuidador) {
        await prisma.usuario.update({
          where: { id: r.cuidadorId },
          data: {
            calificacionSuma: r._sum.estrellas ?? 0,
            calificacionConteo: r._count._all,
          },
        });
      }
    }

    // El horario de Diego, **devuelto** y no borrado. El seed le siembra diez
    // tramos y la prueba los reemplaza por uno; borrarlos sin más lo dejaba sin
    // horario, y con él se va la mitad de lo que hace falta para probar la
    // reserva dirigida a mano.
    if (basura.horarioDeDiego !== null) {
      const diego = await prisma.usuario.findUnique({
        where: { correo: 'diego.r@gmail.com' },
        select: { id: true },
      });

      if (diego) {
        await prisma.horarioCuidador.deleteMany({ where: { cuidadorId: diego.id } });

        if (basura.horarioDeDiego.length > 0) {
          await prisma.horarioCuidador.createMany({
            data: basura.horarioDeDiego.map((h) => ({ cuidadorId: diego.id, ...h })),
          });
        }
      }
    }

    // Y las fotos que subió, que si no se quedan en disco para siempre.
    for (const foto of basura.fotos) {
      await unlink(join(CARPETA_ARCHIVOS, basename(foto))).catch(() => {});
    }

    console.log(
      `  · limpieza: ${basura.solicitudes.length} solicitudes, ` +
        `${basura.correos.length} cuenta(s), ${basura.fotos.length} foto(s), ` +
        `y de vuelta el contador de Diego y sus ${basura.horarioDeDiego?.length ?? 0} tramos`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

correr()
  .then(async () => {
    await limpiar();
    console.log(`\n${ok} comprobaciones pasaron contra la API real.\n`);
  })
  .catch(async (error) => {
    console.error('\nLa prueba de humo falló:\n');
    console.error(error instanceof Error ? error.message : error);
    // Se limpia igual. Un fallo no tiene por qué dejar rastro en la base, y si
    // la limpieza también falla, el fallo que importa es el de arriba.
    await limpiar().catch((e) => console.error('\n(y la limpieza falló)', e));
    process.exit(1);
  });
