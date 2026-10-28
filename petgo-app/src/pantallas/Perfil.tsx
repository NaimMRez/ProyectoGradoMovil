import { View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../components/Button';
import Card from '../components/Card';
import Icono, { type NombreIcono } from '../components/Icono';
import Pantalla, { Divisor } from '../components/Pantalla';
import { Avatar } from '../components/PhotoPlaceholder';
import PressableScale from '../components/PressableScale';
import Texto from '../components/Texto';
import { useHorario, useMascotas } from '../api/hooks';
import { plural } from '../api/mock/formato';
import { useSesion, useUsuario } from '../estado/sesion';
import { ambar, borde, superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';

/** Fila de dato: icono, etiqueta y valor a la derecha. */
function FilaDato({
  icono,
  etiqueta,
  valor,
  ultima,
}: {
  icono: NombreIcono;
  etiqueta: string;
  valor: string;
  ultima?: boolean;
}) {
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: espacio.xl,
          paddingVertical: espacio.xxl,
        }}
      >
        <Icono nombre={icono} tamano={19} color={texto.terciario} />
        <Texto variante="meta" color={texto.terciario} style={{ flex: 1 }}>
          {etiqueta}
        </Texto>
        <Texto variante="cuerpoS" color={texto.medio} style={{ fontFamily: 'DMSans_500Medium' }}>
          {valor}
        </Texto>
      </View>
      {!ultima ? <Divisor style={{ backgroundColor: borde.divisorTenue }} /> : null}
    </View>
  );
}

/** Fila de acción: pulsable, con chevron. */
function FilaAccion({
  icono,
  etiqueta,
  onPress,
  pendiente = false,
  ultima,
}: {
  icono: NombreIcono;
  etiqueta: string;
  onPress: () => void;
  /** Marca la fila como algo que al usuario le falta hacer. */
  pendiente?: boolean;
  ultima?: boolean;
}) {
  return (
    <View>
      <PressableScale
        onPress={onPress}
        fuerza="suave"
        accessibilityRole="button"
        accessibilityLabel={etiqueta}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: espacio.xl,
          paddingVertical: espacio['3xl'],
        }}
      >
        <Icono nombre={icono} tamano={20} color={verde.heroe} />
        <Texto variante="cuerpo" color={texto.fuerte} style={{ flex: 1, fontFamily: 'DMSans_500Medium' }}>
          {etiqueta}
        </Texto>
        {/* Un pendiente que no se ve no es un pendiente: quien se saltó el
            paso al registrarse no tiene forma de acordarse si nada se lo
            recuerda donde puede arreglarlo. */}
        {pendiente ? (
          <Icono nombre="error_outline" tamano={19} color={ambar.icono} />
        ) : null}
        <Icono nombre="chevron_right" tamano={19} color={texto.inactivo} />
      </PressableScale>
      {!ultima ? <Divisor style={{ backgroundColor: borde.divisorTenue }} /> : null}
    </View>
  );
}

/**
 * Perfil.
 *
 * Mismo layout para ambos roles, con contenido distinto: el dueño ve cuántas
 * mascotas tiene registradas; el cuidador, cuántos paseos completó y qué tal
 * los hizo.
 *
 * **Los dos números del cuidador no se sustituyen el uno al otro.** El
 * contador de paseos dice cuánto ha trabajado y la nota dice cómo: treinta
 * paseos con 3,2 y treinta con 4,8 son el mismo contador y dos cuidadores
 * distintos. Por eso el perfil enseña los dos, y no el promedio solo.
 */
export function Perfil() {
  const usuario = useUsuario();
  const { salir } = useSesion();
  const insets = useSafeAreaInsets();
  const mascotas = useMascotas();
  // Se llama siempre y el propio hook se desactiva cuando el rol no es
  // cuidador: llamarlo dentro de un `if` rompería el orden de los hooks.
  const { data: horario } = useHorario();

  const esDueno = usuario.rol === 'dueno';

  const cerrarSesion = async () => {
    await salir();
    // Se limpia la pila entera: volver atrás desde el login a una pantalla
    // autenticada sería una fuga de sesión.
    //
    // El `canDismiss` es el mismo guardia que usa `TabBarDetalle`, y por el
    // motivo simétrico: aquí se cierra sesión desde Perfil, que es la raíz de
    // una pestaña y no tiene nada apilado encima. Sin el guardia, `dismissAll`
    // no encuentra navegador que atienda el `POP_TO_TOP` y avisa por consola
    // en cada cierre de sesión.
    if (router.canDismiss()) router.dismissAll();
    router.replace('/login');
  };

  return (
    <Pantalla conTabs contentContainerStyle={{ paddingTop: insets.top + espacio.xl }}>
      <Texto variante="tituloM" color={texto.principal}>
        Mi perfil
      </Texto>

      {/* ── Identidad ────────────────────────────────────────────────────── */}
      <Card
        nivel="elevated"
        radioTarjeta={radio.xxl}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: espacio['3xl'],
          padding: espacio['4xl'],
          marginTop: espacio['4xl'],
        }}
      >
        <Avatar nombre={usuario.nombre} fotoUrl={usuario.fotoUrl} tamano={72} />
        <View style={{ flex: 1, gap: espacio.md }}>
          <Texto variante="tituloDetalle" color={texto.principal} numberOfLines={1}>
            {usuario.nombre}
          </Texto>
          <View
            style={{
              alignSelf: 'flex-start',
              backgroundColor: superficie.pildora,
              borderRadius: radio.xs,
              paddingVertical: 5,
              paddingHorizontal: espacio.lg,
            }}
          >
            <Texto variante="badge" color={verde.texto}>
              {usuario.rolEtiqueta}
            </Texto>
          </View>
        </View>
      </Card>

      {/* ── Datos ────────────────────────────────────────────────────────── */}
      <Card
        nivel="raised"
        radioTarjeta={radio.xxl}
        style={{ paddingHorizontal: espacio['3xl'], marginTop: espacio.xxl }}
      >
        <FilaDato icono="mail" etiqueta="Correo" valor={usuario.correo} />
        <FilaDato icono="call" etiqueta="Teléfono" valor={usuario.telefono} />
        {esDueno ? (
          <FilaDato
            icono="pets"
            etiqueta="Mascotas"
            valor={
              mascotas.data
                ? `${plural(mascotas.data.length, 'registrada', 'registradas')}`
                : '—'
            }
            ultima
          />
        ) : (
          <>
            <FilaDato
              icono="directions_walk"
              etiqueta="Paseos"
              valor={`${usuario.paseosCompletados ?? 0} completados`}
            />
            {/* Su propia nota. El cuidador tiene que poder verla sin ir a
                mirarse en el buscador: es la que los dueños leen al elegir, y
                la única forma de enterarse de que está bajando. El texto
                —incluido el "Todavía sin calificaciones" de quien empieza— lo
                redacta el servidor. */}
            <FilaDato
              icono="star"
              etiqueta="Calificación"
              valor={usuario.calificacion?.resumenEtiqueta ?? '—'}
              ultima
            />
          </>
        )}
      </Card>

      {/* ── Acciones ─────────────────────────────────────────────────────── */}
      <Card
        nivel="raised"
        radioTarjeta={radio.xxl}
        style={{ paddingHorizontal: espacio['3xl'], marginTop: espacio.xxl }}
      >
        <FilaAccion
          icono="edit"
          etiqueta="Editar perfil"
          onPress={() => router.push('/perfil/editar')}
        />
        <FilaAccion
          icono="place"
          etiqueta="Ubicación de referencia"
          onPress={() => router.push('/perfil/ubicacion')}
          pendiente={!usuario.ubicacion}
        />
        {/* Sólo para el dueño: un cuidador no tiene mascota que nadie reciba
            por él. Sin este filtro, la fila sería una pregunta sin sentido en
            la mitad de los perfiles. */}
        {usuario.rol === 'dueno' ? (
          <FilaAccion
            icono="person_add"
            etiqueta="Quién puede recibir a mi mascota"
            onPress={() => router.push('/perfil/autorizado')}
          />
        ) : null}
        {/* Y sólo para el cuidador, por el motivo simétrico: un dueño no tiene
            horas que ofrecer. La fila marca "pendiente" mientras no haya
            horario, porque sin él no le llega ningún pedido directo y eso no se
            adivina desde fuera. */}
        {usuario.rol === 'cuidador' ? (
          <FilaAccion
            icono="schedule"
            etiqueta="Mi horario de la semana"
            onPress={() => router.push('/perfil/horario')}
            pendiente={!horario?.configurado}
          />
        ) : null}
        <FilaAccion
          icono="lock"
          etiqueta="Cambiar contraseña"
          onPress={() => router.push('/perfil/clave')}
          ultima
        />
      </Card>

      <Button
        titulo="Cerrar sesión"
        variante="destructivo"
        completo
        icono="logout"
        onPress={() => void cerrarSesion()}
        style={{ marginTop: espacio['6xl'] }}
      />
    </Pantalla>
  );
}

export default Perfil;
