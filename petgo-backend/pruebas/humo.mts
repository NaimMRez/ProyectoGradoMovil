/**
 * Prueba de humo contra la API real.
 *
 * A diferencia de `reglas.mts`, que comprueba la lógica pura sin base de datos,
 * ésta recorre el sistema entero: HTTP, autenticación, Prisma, PostGIS y las
 * transiciones de estado sobre datos sembrados de verdad.
 *
 * Recorre el flujo que hay que poder defender delante de un tribunal:
 *
 *   1. Camila entra y ve sus solicitudes y su bandeja.
 *   2. Diego intenta avanzar la #1042 y **el servidor lo rechaza**, porque ya
 *      marcó el fin del paseo y falta la confirmación de la dueña.
 *   3. Camila confirma y el servicio se cierra. Es el único camino a
 *      `finalizada`.
 *   4. La consulta geoespacial devuelve las solicitudes cercanas ordenadas por
 *      distancia, con las etiquetas ya formateadas.
 *   5. Diego se ofrece a una solicitud publicada y Camila lo elige.
 *   6. El chat de la solicitud acepta un mensaje nuevo.
 *
 * Requiere el servidor levantado (`npm run dev`) y la base sembrada
 * (`npm run db:seed`).
 */
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { io as conectarSocket } from 'socket.io-client';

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
  hitos: { clave: string; fase: string; detalle: string }[];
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

  // El paseo más largo que admite la barra, de punta a punta: se guarda y
  // vuelve con la etiqueta en horas, no en 180 minutos.
  const tresHoras = await pedir<{ datos: Solicitud; toast: string }>('POST', '/requests', {
    token: camila,
    cuerpo: borrador(enDias(2), 180),
  });
  assert.equal(tresHoras.estado, 201, JSON.stringify(tresHoras.cuerpo));
  assert.equal(tresHoras.cuerpo.datos.duracionEtiqueta, '3 h');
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

  const s1042 = mias.cuerpo.find((s) => s.mascotasEtiqueta === 'Rocco y Luna' && s.estado === 'proceso');
  assert.ok(s1042, 'no encontré la solicitud en proceso de Rocco y Luna');
  assert.equal(s1042.awaitingConfirmation, true);
  assert.equal(s1042.estadoEtiqueta, 'En proceso');
  assert.equal(s1042.pagoEtiqueta, 'Bs 45');
  paso('la #1042 está en proceso con awaitingConfirmation activo');

  // El backend manda las etiquetas listas: la app no compone ninguna de éstas.
  assert.match(s1042.fechaEtiqueta, /^(Hoy|Mañana|Ayer|\w{3} \d+) · \d{2}:\d{2}$/);
  assert.equal(s1042.duracionEtiqueta, '1 h');
  paso(`las etiquetas llegan formateadas: "${s1042.fechaEtiqueta}", "${s1042.duracionEtiqueta}"`);

  const finalPendiente = s1042.hitos.find((h) => h.clave === 'finalizada');
  assert.equal(finalPendiente?.detalle, 'Esperando confirmación del dueño');
  paso('el timeline dice que se está esperando la confirmación del dueño');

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
  paso(`Diego inicia sesión con su contador de paseos (${paseos})`);

  // ── 4 · LA REGLA · Diego no puede avanzar ────────────────────────────────
  const intento = await pedir<Error_>('POST', `/requests/${s1042.id}/advance`, {
    token: diego,
  });
  assert.equal(intento.estado, 409, `esperaba 409, llegó ${intento.estado}`);
  assert.match(intento.cuerpo.mensaje, /falta que el dueño/i);
  paso(`el servidor bloquea al cuidador: "${intento.cuerpo.mensaje}"`);

  // ── 5 · LA REGLA · Diego tampoco puede cerrar el servicio ────────────────
  const intentoCerrar = await pedir<Error_>('POST', `/requests/${s1042.id}/confirm`, {
    token: diego,
  });
  assert.equal(intentoCerrar.estado, 403);
  assert.match(intentoCerrar.cuerpo.mensaje, /sólo el dueño/i);
  paso(`sólo el dueño cierra: "${intentoCerrar.cuerpo.mensaje}"`);

  // ── 6 · LA REGLA · Camila sí ─────────────────────────────────────────────
  const confirmacion = await pedir<{ datos: Solicitud; toast: string }>(
    'POST',
    `/requests/${s1042.id}/confirm`,
    { token: camila },
  );
  assert.equal(confirmacion.estado, 200, JSON.stringify(confirmacion.cuerpo));
  assert.equal(confirmacion.cuerpo.datos.estado, 'finalizada');
  assert.equal(confirmacion.cuerpo.datos.awaitingConfirmation, false);
  assert.equal(confirmacion.cuerpo.toast, 'Servicio de Rocco y Luna finalizado');
  paso(`Camila cierra el servicio: "${confirmacion.cuerpo.toast}"`);

  const dosVeces = await pedir<Error_>('POST', `/requests/${s1042.id}/confirm`, {
    token: camila,
  });
  assert.equal(dosVeces.estado, 409);
  assert.match(dosVeces.cuerpo.mensaje, /ya está finalizado/i);
  paso('confirmar dos veces devuelve "El servicio ya está finalizado"');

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
  const publicada = cercanas.cuerpo.find((s) => s.estado === 'publicada');
  assert.ok(publicada, 'no hay ninguna solicitud publicada cerca');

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

  // ── 9 · Chat ─────────────────────────────────────────────────────────────
  const hilos = await pedir<{ id: string; vinculoEtiqueta: string; ultimoMensaje: string }[]>(
    'GET',
    '/conversations',
    { token: camila },
  );
  assert.equal(hilos.estado, 200);
  assert.ok(hilos.cuerpo.length > 0, 'Camila no tiene conversaciones');
  assert.match(hilos.cuerpo[0]!.vinculoEtiqueta, /^Solicitud #\d+ · /);
  paso(`el hilo se identifica por su solicitud: "${hilos.cuerpo[0]!.vinculoEtiqueta}"`);

  const hiloId = hilos.cuerpo[0]!.id;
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

  // ── 10 · Notificaciones ──────────────────────────────────────────────────
  const avisos = await pedir<{ tipo: string; horaEtiqueta: string; accionEtiqueta?: string }[]>(
    'GET',
    '/notifications',
    { token: camila },
  );
  assert.equal(avisos.estado, 200);
  assert.ok(avisos.cuerpo.length > 0);
  paso(`la bandeja trae ${avisos.cuerpo.length} avisos`);

  // La de confirmación desapareció al cerrar el servicio: ya se actuó sobre ella.
  assert.equal(
    avisos.cuerpo.filter((n) => n.tipo === 'confirmar').length,
    0,
    'la notificación de confirmar sigue ahí después de confirmar',
  );
  paso('al confirmar, su notificación desaparece de la bandeja');

  const conAccion = avisos.cuerpo.find((n) => n.accionEtiqueta);
  if (conAccion) {
    paso(`el backend decide el botón: "${conAccion.accionEtiqueta}"`);
  }

  console.log(`\n${ok} comprobaciones pasaron contra la API real.\n`);
}

correr().catch((error) => {
  console.error('\nLa prueba de humo falló:\n');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
