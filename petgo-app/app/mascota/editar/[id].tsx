import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../../src/components/Button';
import ErrorState from '../../../src/components/ErrorState';
import {
  FotoMascota,
  TarjetaCuidado,
  TarjetaIdentidad,
  useFormularioMascota,
} from '../../../src/components/FormularioMascota';
import { CabeceraDetalle } from '../../../src/components/Pantalla';
import { ListaSkeleton, Skeleton } from '../../../src/components/Skeleton';
import { useActualizarMascota, useMascotas } from '../../../src/api/hooks';
import type { Mascota } from '../../../src/api/tipos';
import { useToast } from '../../../src/estado/toast';
import { superficie } from '../../../src/theme/colors';
import { espacio, radio } from '../../../src/theme/layout';

/**
 * Editar una mascota.
 *
 * **No es un asistente.** El alta reparte los campos en dos pasos porque quien
 * registra una mascota los está dando todos por primera vez y conviene no
 * abrumarle; quien edita viene a cambiar una cosa concreta, y obligarle a
 * pasar por un paso que no quiere tocar sería trabajo de más. Por eso aquí van
 * las dos tarjetas seguidas y un solo botón.
 *
 * Los campos los pone `FormularioMascota`, el mismo módulo que usa el alta:
 * añadir un campo o cambiar una unidad se hace una vez y aparece en las dos.
 *
 * La mascota sale de la lista que ya está en caché — es la pantalla desde la
 * que se llega — en vez de pedir `GET /pets/:id`, que no existe. Si alguien
 * entra por enlace directo sin la lista cargada, el hook la trae.
 */
function Formulario({ mascota }: { mascota: Mascota }) {
  const insets = useSafeAreaInsets();
  const { mostrar } = useToast();
  const actualizar = useActualizarMascota();
  const form = useFormularioMascota(mascota);

  const { valores } = form;
  const completo = form.identidadCompleta && form.cuidadoCompleto;

  const guardar = () => {
    if (!completo || !valores.sexo || !valores.tamano) return;

    actualizar.mutate(
      {
        id: mascota.id,
        datos: { ...valores, sexo: valores.sexo, tamano: valores.tamano },
      },
      { onSuccess: () => router.back() },
    );
  };

  return (
    <>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: espacio['6xl'],
          paddingBottom: espacio['5xl'],
          gap: espacio['6xl'],
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <FotoMascota
          form={form}
          onSinPermiso={() =>
            mostrar('PetGo necesita permiso para ver tus fotos', {
              tono: 'aviso',
              sobreTabs: false,
            })
          }
        />
        <TarjetaIdentidad form={form} />
        <TarjetaCuidado form={form} />
      </ScrollView>

      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['5xl'],
          paddingTop: espacio.md,
        }}
      >
        {/* Apagado también cuando no hay nada que guardar: pulsar "Guardar
            cambios" sin haber cambiado nada mandaría una petición para dejar
            todo igual, y el toast de éxito diría que pasó algo que no pasó. */}
        <Button
          titulo="Guardar cambios"
          completo
          haptico="exito"
          cargando={actualizar.isPending}
          disabled={!completo || !form.hayCambios}
          onPress={guardar}
        />
      </View>
    </>
  );
}

export default function EditarMascota() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const mascotas = useMascotas();

  const mascota = mascotas.data?.find((m) => m.id === id);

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
          titulo="Editar mascota"
          subtitulo={mascota?.nombre}
          iconoAtras="close"
          onAtras={() => router.back()}
        />
      </View>

      {mascotas.isPending ? (
        <View style={{ paddingHorizontal: espacio['4xl'], paddingTop: espacio['6xl'] }}>
          <ListaSkeleton cuantos={2} separacion={espacio['6xl']}>
            <Skeleton alto={200} radioForma={radio.tarjeta} />
          </ListaSkeleton>
        </View>
      ) : mascotas.isError ? (
        <ErrorState clave="red" onAccion={() => void mascotas.refetch()} />
      ) : !mascota ? (
        // Puede pasar si se llega por enlace directo a una mascota borrada, o
        // de otro dueño: la lista sólo trae las propias.
        <ErrorState clave="mascotaNoEncontrada" onAccion={() => router.back()} />
      ) : (
        // `key` fuerza un formulario nuevo si cambia la mascota: el hook fija
        // los valores de partida al montarse y si no, al pasar de una a otra
        // se quedaría con los de la anterior.
        <Formulario key={mascota.id} mascota={mascota} />
      )}
    </KeyboardAvoidingView>
  );
}
