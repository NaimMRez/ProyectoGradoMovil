import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../src/components/Button';
import Campo from '../../src/components/Campo';
import Card from '../../src/components/Card';
import Icono from '../../src/components/Icono';
import { CabeceraDetalle } from '../../src/components/Pantalla';
import PressableScale from '../../src/components/PressableScale';
import Texto from '../../src/components/Texto';
import { useActualizarPerfil } from '../../src/api/hooks';
import { useUsuario } from '../../src/estado/sesion';
import { intencion, superficie, texto, verde } from '../../src/theme/colors';
import { espacio, radio } from '../../src/theme/layout';

/** Lo que el servidor exige de un teléfono. */
const MINIMO_TELEFONO = 6;

/**
 * Quién puede recibir a la mascota si el dueño no está.
 *
 * Nace de un hueco que el flujo tenía sin verlo: resolvimos quién puede
 * **entregar** el perro —el dueño, con su código— pero no quién puede
 * **recibirlo**. Y el caso es de todos los días: el dueño se va a trabajar y el
 * paseo termina a las seis.
 *
 * Vale para todos sus paseos, porque lo normal es que sea estable — la mamá, el
 * portero, el hermano. Cada solicitud puede llevar otro, y entonces gana el de
 * la solicitud.
 *
 * **El teléfono es obligatorio si hay contacto.** Un nombre sin número no le
 * sirve de nada al cuidador que llega y no encuentra a nadie, que es
 * exactamente el momento en que esto tiene que funcionar.
 */
export default function PersonaAutorizada() {
  const insets = useSafeAreaInsets();
  const usuario = useUsuario();
  const guardar = useActualizarPerfil();

  const inicial = usuario.autorizado ?? null;
  const [nombre, setNombre] = useState(inicial?.nombre ?? '');
  const [relacion, setRelacion] = useState(inicial?.relacion ?? '');
  const [telefono, setTelefono] = useState(inicial?.telefono ?? '');

  const nombreLimpio = nombre.trim();
  const telefonoLimpio = telefono.trim();

  const faltaTelefono =
    nombreLimpio.length > 0 && telefonoLimpio.length < MINIMO_TELEFONO;

  const completo =
    nombreLimpio.length >= 2 && telefonoLimpio.length >= MINIMO_TELEFONO;

  const hayCambios =
    nombreLimpio !== (inicial?.nombre ?? '') ||
    relacion.trim() !== (inicial?.relacion ?? '') ||
    telefonoLimpio !== (inicial?.telefono ?? '');

  /** Los demás campos van tal cual: el perfil se guarda entero en una petición. */
  const comun = {
    nombre: usuario.nombre,
    correo: usuario.correo,
    telefono: usuario.telefono,
    zona: usuario.zona,
    fotoUrl: usuario.fotoUrl,
  };

  const enviar = () => {
    if (!completo || !hayCambios) return;
    guardar.mutate(
      {
        ...comun,
        autorizado: {
          nombre: nombreLimpio,
          relacion: relacion.trim(),
          telefono: telefonoLimpio,
        },
      },
      { onSuccess: () => router.back() },
    );
  };

  /** `null` borra el contacto. Omitirlo lo dejaría como está. */
  const quitar = () => {
    guardar.mutate({ ...comun, autorizado: null }, { onSuccess: () => router.back() });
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
          titulo="Quién puede recibir a mi mascota"
          iconoAtras="close"
          onAtras={() => router.back()}
        />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: espacio['5xl'],
          paddingBottom: espacio['5xl'],
          gap: espacio['4xl'],
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Texto variante="cuerpo" color={texto.secundario} style={{ lineHeight: 22 }}>
          Si no estás cuando el cuidador traiga de vuelta a tu mascota, podrá
          entregársela a esta persona. Vale para todos tus paseos, y en cada
          solicitud puedes indicar otra.
        </Texto>

        <Card style={{ padding: espacio['4xl'], gap: espacio.xxl }}>
          <Campo
            etiqueta="Nombre"
            value={nombre}
            onChangeText={setNombre}
            placeholder="Ej. Rosa Vargas"
            autoCapitalize="words"
          />

          <Campo
            etiqueta="¿Quién es? (opcional)"
            value={relacion}
            onChangeText={setRelacion}
            placeholder="Ej. Mi mamá, el portero"
            ayuda="Para que el cuidador sepa a quién busca."
          />

          <Campo
            etiqueta="Teléfono"
            value={telefono}
            onChangeText={setTelefono}
            placeholder="+591 7xx xx xxx"
            keyboardType="phone-pad"
            // El error sale mientras se escribe, no al enviar: enterarse al
            // final de que falta el número es peor.
            error={faltaTelefono ? 'El cuidador necesita poder llamarla' : undefined}
          />
        </Card>

        <View
          style={{
            flexDirection: 'row',
            gap: espacio.lg,
            backgroundColor: superficie.aviso,
            borderRadius: radio.lg,
            paddingVertical: espacio.xl,
            paddingHorizontal: espacio.xxl,
          }}
        >
          <Icono nombre="lock" tamano={18} color={verde.texto} />
          <Texto variante="meta" color={texto.secundario} style={{ flex: 1, lineHeight: 17 }}>
            Sólo lo ve el cuidador que acepte uno de tus paseos. No aparece en
            las solicitudes publicadas.
          </Texto>
        </View>

        {/* Quitar va al final, sin fondo y en rojo apagado: tiene que estar
            disponible sin invitar a pulsarlo. El mismo criterio que cancelar un
            servicio. */}
        {inicial ? (
          <PressableScale
            onPress={quitar}
            disabled={guardar.isPending}
            fuerza="fuerte"
            accessibilityRole="button"
            accessibilityLabel="Quitar la persona autorizada"
            style={{ alignSelf: 'center', paddingVertical: espacio.xxl }}
          >
            {/* `destructivoTexto` y no `destructivo`: aquél es el tono para
                texto —el que usan ErrorState y Campo— y éste da 4,48 sobre el
                fondo, por debajo del 4,5. Es el mismo par que verde.primario
                frente a verde.texto. */}
            <Texto variante="enlace" color={intencion.destructivoTexto}>
              Quitar esta persona
            </Texto>
          </PressableScale>
        ) : null}
      </ScrollView>

      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['5xl'],
          paddingTop: espacio.md,
        }}
      >
        <Button
          titulo="Guardar"
          completo
          haptico="exito"
          cargando={guardar.isPending}
          disabled={!completo || !hayCambios}
          onPress={enviar}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
