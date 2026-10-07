import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../src/components/Button';
import Campo from '../../src/components/Campo';
import Card from '../../src/components/Card';
import Icono from '../../src/components/Icono';
import Mapa, { PinUbicacion, regionCercana } from '../../src/components/Mapa';
import { CabeceraDetalle } from '../../src/components/Pantalla';
import PressableScale from '../../src/components/PressableScale';
import { useSelectorUbicacion } from '../../src/components/SelectorUbicacion';
import Texto from '../../src/components/Texto';
import { useActualizarPerfil } from '../../src/api/hooks';
import { useUsuario } from '../../src/estado/sesion';
import { ambar, borde, superficie, texto, verde } from '../../src/theme/colors';
import { espacio, radio } from '../../src/theme/layout';
import type { Punto } from '../../src/utiles/geo';

/**
 * La ubicación de referencia, desde el perfil.
 *
 * Es su propia pantalla y no una tarjeta más del formulario de perfil porque
 * no es un campo de texto: son unas coordenadas que se eligen en un mapa, y
 * meterlas en un formulario que ya tiene foto y cuatro campos lo volvía largo
 * de recorrer para cambiar una sola cosa.
 *
 * Sustituye a la vieja fila "Zona", que guardaba "Cercado, Cochabamba" por
 * defecto y que nadie llegaba a cambiar: un dato que es siempre el mismo no
 * informa de nada.
 *
 * Se llega aquí desde el perfil, y el botón lleva un aviso mientras no haya
 * nada guardado — quien se saltó el paso al registrarse no tiene otra forma de
 * acordarse.
 */
export default function UbicacionDePerfil() {
  const insets = useSafeAreaInsets();
  const usuario = useUsuario();
  const guardar = useActualizarPerfil();

  const inicial = usuario.ubicacion ?? null;
  const [punto, setPunto] = useState<Punto | null>(
    inicial ? { lat: inicial.lat, lng: inicial.lng } : null,
  );
  const [direccion, setDireccion] = useState(inicial?.direccion ?? '');
  const selector = useSelectorUbicacion(punto, setPunto);

  const esDueno = usuario.rol === 'dueno';
  const completo = punto != null && direccion.trim().length > 0;
  const hayCambios =
    punto?.lat !== inicial?.lat ||
    punto?.lng !== inicial?.lng ||
    direccion.trim() !== (inicial?.direccion ?? '');

  /** Los demás campos van tal cual: el perfil se guarda entero en una petición. */
  const enviar = () => {
    if (!completo || !hayCambios) return;
    guardar.mutate(
      {
        nombre: usuario.nombre,
        correo: usuario.correo,
        telefono: usuario.telefono,
        zona: usuario.zona,
        fotoUrl: usuario.fotoUrl,
        ubicacion: { lat: punto.lat, lng: punto.lng, direccion: direccion.trim() },
      },
      { onSuccess: () => router.back() },
    );
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: superficie.app }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: insets.top + espacio.xl,
        }}
      >
        <CabeceraDetalle
          titulo="Ubicación de referencia"
          iconoAtras="close"
          onAtras={() => router.back()}
        />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: espacio['6xl'],
          paddingBottom: espacio['5xl'],
          gap: espacio['4xl'],
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* El motivo cambia con el rol, así que el texto también. */}
        <Texto variante="cuerpo" color={texto.secundario} style={{ lineHeight: 22 }}>
          {esDueno
            ? 'Tu casa o el sitio desde donde saldrán tus paseos. La usamos como punto de recogida al publicar, y puedes cambiarla en cada solicitud.'
            : 'Tu casa o la zona donde sueles estar. Buscamos paseos cerca de ahí cuando no podemos usar el GPS.'}
        </Texto>

        {!inicial ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: espacio.lg,
              backgroundColor: ambar.fondo,
              borderRadius: radio.lg,
              paddingVertical: espacio.xl,
              paddingHorizontal: espacio.xxl,
            }}
          >
            <Icono nombre="error_outline" tamano={18} color={ambar.icono} />
            <Texto variante="meta" color={ambar.cuerpo} style={{ flex: 1, lineHeight: 17 }}>
              Todavía no la has guardado.
            </Texto>
          </View>
        ) : null}

        {punto ? (
          <PressableScale
            fuerza="suave"
            accessibilityRole="button"
            accessibilityLabel="Cambiar el punto en el mapa"
            onPress={selector.abrir}
            style={{
              backgroundColor: superficie.tarjeta,
              borderWidth: 1,
              borderColor: borde.input,
              borderRadius: radio.xl + 2,
              overflow: 'hidden',
            }}
          >
            <View style={{ height: 190 }}>
              <Mapa interactivo={false} region={regionCercana(punto.lat, punto.lng)}>
                <PinUbicacion latitude={punto.lat} longitude={punto.lng} />
              </Mapa>
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: espacio.lg,
                borderTopWidth: 1,
                borderTopColor: borde.sutil,
                paddingVertical: espacio.xxl,
                paddingHorizontal: espacio['3xl'],
              }}
            >
              <Icono nombre="my_location" tamano={18} color={verde.primario} />
              <Texto variante="boton" color={verde.texto} style={{ flex: 1 }}>
                Cambiar en el mapa
              </Texto>
              <Icono nombre="chevron_right" tamano={18} color={texto.inactivo} />
            </View>
          </PressableScale>
        ) : (
          <PressableScale
            fuerza="suave"
            accessibilityRole="button"
            accessibilityLabel="Marcar mi ubicación en el mapa"
            onPress={selector.abrir}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: espacio.lg,
              borderStyle: 'dashed',
              borderWidth: 1.5,
              borderColor: borde.discontinuo,
              borderRadius: radio.xl + 2,
              backgroundColor: superficie.aviso,
              paddingVertical: espacio['6xl'],
              paddingHorizontal: espacio['4xl'],
            }}
          >
            <Icono nombre="place" tamano={20} color={verde.primario} />
            <Texto variante="boton" color={verde.texto}>
              Marcar en el mapa
            </Texto>
          </PressableScale>
        )}

        <Card style={{ padding: espacio['4xl'] }}>
          <Campo
            etiqueta="Dirección de referencia"
            value={direccion}
            onChangeText={setDireccion}
            placeholder="Ej. Av. América #1204, timbre 2B"
            ayuda="Lo que le dirías a alguien para que te encuentre."
          />
        </Card>
      </ScrollView>

      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['5xl'],
          paddingTop: espacio.md,
        }}
      >
        <Button
          titulo="Guardar ubicación"
          completo
          haptico="exito"
          cargando={guardar.isPending}
          disabled={!completo || !hayCambios}
          onPress={enviar}
        />
      </View>

      {selector.sheet}
    </KeyboardAvoidingView>
  );
}
