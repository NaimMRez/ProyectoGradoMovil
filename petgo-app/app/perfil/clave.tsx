import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../src/components/Button';
import Campo from '../../src/components/Campo';
import Card from '../../src/components/Card';
import { CabeceraDetalle } from '../../src/components/Pantalla';
import Texto from '../../src/components/Texto';
import { useCambiarClave } from '../../src/api/hooks';
import { superficie, texto } from '../../src/theme/colors';
import { espacio } from '../../src/theme/layout';

/** Lo mismo que exige el registro y que valida el backend. */
const MINIMO = 8;

/**
 * Cambiar la contraseña.
 *
 * Va aparte de la edición de perfil y no como un campo más, porque **pide la
 * actual**: sin esa comprobación, cualquiera que agarre un teléfono
 * desbloqueado se queda con la cuenta. Es la única pantalla del perfil que
 * verifica algo antes de guardar.
 *
 * La confirmación es cosa de aquí y no del servidor: comprobar que las dos
 * copias coinciden sólo sirve para que nadie se cambie la contraseña por una
 * que escribió mal, y eso se ve sin salir del teléfono.
 */
export default function CambiarClave() {
  const insets = useSafeAreaInsets();
  const cambiar = useCambiarClave();

  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');

  const cortaDeMas = nueva.length > 0 && nueva.length < MINIMO;
  const noCoinciden = repetida.length > 0 && nueva !== repetida;
  const completo =
    actual.length > 0 && nueva.length >= MINIMO && nueva === repetida;

  const enviar = () => {
    if (!completo) return;
    cambiar.mutate({ actual, nueva }, { onSuccess: () => router.back() });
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
          titulo="Cambiar contraseña"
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
        <Card style={{ padding: espacio['4xl'], gap: espacio.xxl }}>
          <Campo
            etiqueta="Contraseña actual"
            value={actual}
            onChangeText={setActual}
            placeholder="La que usas ahora"
            secureTextEntry
            autoCapitalize="none"
            textContentType="password"
          />
        </Card>

        <Card style={{ padding: espacio['4xl'], gap: espacio.xxl }}>
          <Campo
            etiqueta="Contraseña nueva"
            value={nueva}
            onChangeText={setNueva}
            placeholder={`Al menos ${MINIMO} caracteres`}
            secureTextEntry
            autoCapitalize="none"
            textContentType="newPassword"
            // El error sale mientras se escribe, no al enviar: enterarse de
            // que es corta después de rellenar las tres casillas es peor.
            error={cortaDeMas ? `Tiene que tener al menos ${MINIMO} caracteres` : undefined}
          />

          <Campo
            etiqueta="Repite la contraseña nueva"
            value={repetida}
            onChangeText={setRepetida}
            placeholder="La misma otra vez"
            secureTextEntry
            autoCapitalize="none"
            textContentType="newPassword"
            error={noCoinciden ? 'Las dos no coinciden' : undefined}
          />
        </Card>

        <Texto variante="caption" color={texto.terciario} style={{ lineHeight: 17 }}>
          Después del cambio no tienes que volver a entrar en este teléfono, pero
          sí en cualquier otro donde hayas iniciado sesión.
        </Texto>
      </ScrollView>

      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['5xl'],
          paddingTop: espacio.md,
        }}
      >
        <Button
          titulo="Cambiar contraseña"
          completo
          haptico="exito"
          cargando={cambiar.isPending}
          disabled={!completo}
          onPress={enviar}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
