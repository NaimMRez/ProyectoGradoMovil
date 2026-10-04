import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../src/components/Button';
import {
  FotoMascota,
  TarjetaCuidado,
  TarjetaIdentidad,
  useFormularioMascota,
} from '../../src/components/FormularioMascota';
import { CabeceraDetalle } from '../../src/components/Pantalla';
import { useCrearMascota } from '../../src/api/hooks';
import { useToast } from '../../src/estado/toast';
import { borde, superficie, verde } from '../../src/theme/colors';
import { espacio, radio } from '../../src/theme/layout';
import { curvaCSS, duracion as duracionMotion } from '../../src/theme/motion';

/**
 * Los dos pasos.
 *
 * El corte no es por cantidad de campos sino por para quién es cada dato: el
 * primero describe a la mascota y el segundo dice lo que el cuidador necesita
 * para manejarla. Son también los dos títulos de la cabecera, así que el
 * usuario siempre sabe qué está rellenando.
 */
const PASOS = ['Datos de la mascota', 'Detalles para el cuidador'] as const;

/** Barra de progreso. Misma mecánica que la del asistente de publicación. */
function Progreso({ paso }: { paso: number }) {
  const reducido = useReducedMotion();

  return (
    <View style={{ flexDirection: 'row', gap: espacio.sm, marginTop: espacio['4xl'] }}>
      {PASOS.map((etiqueta, i) => (
        <Animated.View
          key={etiqueta}
          style={[
            {
              flex: 1,
              height: 4,
              borderRadius: radio.pastilla,
              backgroundColor: i <= paso ? verde.primario : borde.suave,
            },
            // Sólo cambia el color: la barra no crece ni se desliza.
            !reducido && {
              transitionProperty: 'backgroundColor',
              transitionDuration: duracionMotion.progreso,
              transitionTimingFunction: curvaCSS.salida,
            },
          ]}
        />
      ))}
    </View>
  );
}

export default function RegistrarMascota() {
  const insets = useSafeAreaInsets();
  const { mostrar } = useToast();
  const crear = useCrearMascota();
  const form = useFormularioMascota();

  const [paso, setPaso] = useState(0);

  const guardar = () => {
    const { valores } = form;
    // No se llega aquí a medias — el botón está apagado hasta que no lo está —,
    // pero los tipos admiten nulos y un registro incompleto sería un dato roto.
    if (!form.identidadCompleta || !form.cuidadoCompleto) return;
    if (!valores.sexo || !valores.tamano) return;

    crear.mutate(
      { ...valores, sexo: valores.sexo, tamano: valores.tamano },
      {
        onSuccess: () => {
          router.dismissTo('/(dueno)/mascotas');
        },
      },
    );
  };

  /**
   * Avanza o guarda, según el paso.
   *
   * No valida nada ni avisa de nada: el botón del pie está apagado mientras el
   * paso esté incompleto, así que aquí no se llega a medias. Funciona porque
   * **todos** los campos del paso son obligatorios y están a la vista: lo que
   * falta es exactamente lo que se ve vacío, y un aviso diría lo mismo que ya
   * dice la pantalla. Si algún día un campo volviera a ser opcional, un botón
   * gris dejaría de explicarse solo y habría que recuperar el aviso.
   */
  const avanzar = () => {
    if (paso === 0) {
      setPaso(1);
      return;
    }

    guardar();
  };

  const retroceder = () => {
    if (paso === 0) router.back();
    else setPaso(0);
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
          titulo={PASOS[paso]}
          subtitulo={`Paso ${paso + 1} de ${PASOS.length}`}
          iconoAtras={paso === 0 ? 'close' : 'arrow_back'}
          onAtras={retroceder}
        />
        <Progreso paso={paso} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: espacio['6xl'],
          paddingBottom: espacio['5xl'],
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {paso === 0 ? (
          <>
            <FotoMascota
              form={form}
              onSinPermiso={() =>
                mostrar('PetGo necesita permiso para ver tus fotos', {
                  tono: 'aviso',
                  sobreTabs: false,
                })
              }
            />
            <TarjetaIdentidad form={form} style={{ marginTop: espacio['6xl'] }} />
          </>
        ) : (
          <TarjetaCuidado
            form={form}
            ayuda="Esto es lo que el cuidador lee antes de aceptar el paseo."
          />
        )}
      </ScrollView>

      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['5xl'],
          paddingTop: espacio.md,
        }}
      >
        <Button
          titulo={paso === 0 ? 'Continuar' : 'Guardar mascota'}
          completo
          haptico={paso === 0 ? false : 'exito'}
          cargando={crear.isPending}
          disabled={paso === 0 ? !form.identidadCompleta : !form.cuidadoCompleto}
          onPress={avanzar}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
