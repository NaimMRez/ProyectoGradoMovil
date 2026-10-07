import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../src/components/Button';
import Campo from '../src/components/Campo';
import Icono from '../src/components/Icono';
import Mapa, { MarcaPunto, regionCercana } from '../src/components/Mapa';
import { Skeleton } from '../src/components/Skeleton';
import Texto from '../src/components/Texto';
import { useActualizarPerfil } from '../src/api/hooks';
import { useUbicacion } from '../src/estado/ubicacion';
import { inicioSegunRol, useUsuario } from '../src/estado/sesion';
import { useToast } from '../src/estado/toast';
import { borde, superficie, texto, verde } from '../src/theme/colors';
import { espacio, radio } from '../src/theme/layout';
import { CENTRO_CERCADO, estaEnElCercado, type Punto } from '../src/utiles/geo';

/** Alto del mapa. Lo que queda tras la explicación, el campo y los botones. */
const ALTO_MAPA = 280;

/**
 * Dónde vives, al crear la cuenta.
 *
 * Se pide una vez y se guarda, para no volver a pedirla en cada publicación.
 * Para el dueño es el punto de recogida por defecto; para el cuidador, el
 * origen de búsqueda cuando el GPS está denegado o falla — hasta ahora en ese
 * caso se caía al centro del Cercado, que no es la casa de nadie.
 *
 * **Se puede saltar.** Es una comodidad, no un requisito: bloquear la entrada
 * de alguien que en ese momento no quiere dar su domicilio cuesta una cuenta a
 * cambio de ahorrarle tres toques más adelante. Quien la salte verá el
 * asistente de publicación exactamente como era antes.
 *
 * El mapa es el mismo que el del punto de recogida: el punto se queda quieto
 * en el centro y lo que se mueve es el mapa.
 */
export default function UbicacionInicial() {
  const insets = useSafeAreaInsets();
  const usuario = useUsuario();
  const { mostrar } = useToast();
  const guardar = useActualizarPerfil();

  const dispositivo = useUbicacion();
  const [punto, setPunto] = useState<Punto | null>(null);
  const [direccion, setDireccion] = useState('');

  const esDueno = usuario.rol === 'dueno';

  // Dónde arranca el mapa: la posición del teléfono si la hay, y si no el
  // centro del Cercado. Se fija una vez; después sólo lo mueve el dedo.
  const propuesto =
    dispositivo.estado === 'pidiendo' ? null : (dispositivo.punto ?? CENTRO_CERCADO);
  const inicial = useRef<Punto | null>(null);
  if (inicial.current == null && propuesto != null) inicial.current = propuesto;

  const elegido = punto ?? inicial.current;
  const fuera = elegido != null && !estaEnElCercado(elegido);
  const completo = elegido != null && direccion.trim().length > 0;

  const alInicio = () => router.replace(inicioSegunRol(usuario.rol));

  const confirmar = () => {
    if (!completo) return;
    guardar.mutate(
      {
        nombre: usuario.nombre,
        correo: usuario.correo,
        telefono: usuario.telefono,
        zona: usuario.zona,
        fotoUrl: usuario.fotoUrl,
        ubicacion: { lat: elegido.lat, lng: elegido.lng, direccion: direccion.trim() },
      },
      { onSuccess: alInicio },
    );
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: superficie.app }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: insets.top + espacio['6xl'],
          paddingBottom: espacio['5xl'],
          gap: espacio['4xl'],
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: espacio.lg }}>
          <Texto variante="tituloL" color={texto.principal}>
            ¿Dónde te encontramos?
          </Texto>
          {/* El motivo cambia con el rol, así que el texto también: a cada uno
              se le dice para qué le sirve, no una frase que valga para los dos
              y no signifique nada para ninguno. */}
          <Texto variante="cuerpo" color={texto.secundario} style={{ lineHeight: 22 }}>
            {esDueno
              ? 'Marca tu casa o el sitio desde donde saldrán tus paseos. La usaremos como punto de recogida, y podrás cambiarla en cada solicitud.'
              : 'Marca tu casa o la zona donde sueles estar. Buscaremos paseos cerca de ahí cuando no podamos usar el GPS.'}
          </Texto>
        </View>

        {inicial.current == null ? (
          <Skeleton alto={ALTO_MAPA} radioForma={radio.xl} />
        ) : (
          <View
            style={{
              height: ALTO_MAPA,
              borderRadius: radio.xl,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: borde.input,
            }}
          >
            <Mapa
              region={regionCercana(inicial.current.lat, inicial.current.lng)}
              onRegionChangeComplete={(region) =>
                setPunto({ lat: region.latitude, lng: region.longitude })
              }
            />
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { alignItems: 'center', justifyContent: 'center' },
              ]}
            >
              <MarcaPunto />
            </View>
          </View>
        )}

        {fuera ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.lg }}>
            <Icono nombre="error_outline" tamano={18} color={texto.terciario} />
            <Texto variante="meta" color={texto.terciario} style={{ flex: 1, lineHeight: 17 }}>
              Este punto queda fuera del Cercado. PetGo funciona ahí, pero por
              ahora hay pocos usuarios.
            </Texto>
          </View>
        ) : null}

        <Campo
          etiqueta="Dirección de referencia"
          value={direccion}
          onChangeText={setDireccion}
          placeholder="Ej. Av. América #1204, timbre 2B"
          ayuda="Lo que le dirías a alguien para que te encuentre."
        />
      </ScrollView>

      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['5xl'],
          paddingTop: espacio.md,
          gap: espacio.lg,
        }}
      >
        <Button
          titulo="Guardar mi ubicación"
          completo
          haptico="exito"
          cargando={guardar.isPending}
          disabled={!completo}
          onPress={confirmar}
        />
        <Button
          titulo="Lo haré más tarde"
          variante="fantasma"
          completo
          onPress={() => {
            mostrar('Puedes guardarla cuando quieras desde tu perfil', {
              sobreTabs: false,
            });
            alInicio();
          }}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
