import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button, { BotonIcono } from '../../src/components/Button';
import Campo from '../../src/components/Campo';
import Card from '../../src/components/Card';
import { CabeceraDetalle } from '../../src/components/Pantalla';
import { Avatar } from '../../src/components/PhotoPlaceholder';
import PressableScale from '../../src/components/PressableScale';
import Texto from '../../src/components/Texto';
import { useActualizarPerfil } from '../../src/api/hooks';
import { useUsuario } from '../../src/estado/sesion';
import { useToast } from '../../src/estado/toast';
import { elegirFoto } from '../../src/utiles/foto';
import { useSubirFoto } from '../../src/api/hooks';
import { superficie, texto, verde } from '../../src/theme/colors';
import { espacio, profundidad, radio } from '../../src/theme/layout';

/** Lado del avatar editable. */
const AVATAR = 92;

/**
 * Editar el perfil.
 *
 * **No están el rol ni la contraseña.** El rol se elige en el registro y
 * determina toda la navegación — no es un ajuste, es una bifurcación de
 * permisos —, y cambiar la contraseña pide la actual, que es otro flujo y no
 * un campo más de un formulario que se guarda entero.
 *
 * El correo sí se puede cambiar, porque es un dato del perfil que la app
 * enseña. Pero es además con el que se inicia sesión, así que el campo lo
 * avisa: quien lo cambie y no se entere no podrá volver a entrar.
 */
export default function EditarPerfil() {
  const insets = useSafeAreaInsets();
  const usuario = useUsuario();
  const { mostrar } = useToast();
  const guardar = useActualizarPerfil();

  const [inicial] = useState(() => ({
    nombre: usuario.nombre,
    correo: usuario.correo,
    telefono: usuario.telefono,
    zona: usuario.zona,
    /**
     * Una foto vieja se descarta al cargar.
     *
     * Antes se guardaba la ruta del propio teléfono (`file:///…`), que no valía
     * para nadie más. Ahora el servidor sólo acepta las que subió, así que una
     * vieja sería rechazada al guardar: mejor arrancar sin foto y que el
     * usuario la vuelva a elegir una vez.
     */
    fotoUrl: usuario.fotoUrl?.startsWith('/archivos/') ? usuario.fotoUrl : null,
  }));
  const [valores, setValores] = useState(inicial);
  const subir = useSubirFoto();
  /** La local, para enseñarla mientras sube. */
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);

  const poner = <C extends keyof typeof valores>(campo: C, valor: (typeof valores)[C]) =>
    setValores((previos) => ({ ...previos, [campo]: valor }));

  const completo = Boolean(
    valores.nombre.trim() &&
      valores.correo.trim() &&
      valores.telefono.trim() &&
      valores.zona.trim(),
  );
  const hayCambios = (Object.keys(valores) as (keyof typeof valores)[]).some(
    (campo) => valores[campo] !== inicial[campo],
  );

  const escogerFoto = async () => {
    const resultado = await elegirFoto();

    if (resultado.estado === 'sinPermiso') {
      mostrar('PetGo necesita permiso para ver tus fotos', {
        tono: 'aviso',
        sobreTabs: false,
      });
      return;
    }
    if (resultado.estado === 'cancelada') return;

    // Se enseña al instante y la subida va por detrás; lo que se guarda es la
    // ruta del servidor, así que hasta que llegue el campo queda vacío.
    setVistaPrevia(resultado.uri);
    poner('fotoUrl', null);

    const subida = await subir.mutateAsync(resultado.base64).catch(() => null);
    if (subida) {
      poner('fotoUrl', subida.ruta);
      setVistaPrevia(null);
    }
  };

  const enviar = () => {
    if (!completo || !hayCambios) return;
    guardar.mutate(valores, { onSuccess: () => router.back() });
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
          titulo="Editar perfil"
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
          gap: espacio['6xl'],
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Foto ─────────────────────────────────────────────────────── */}
        <View style={{ alignItems: 'center', gap: espacio.lg }}>
          {/* El contenedor ancla la ✕ fuera del recorte circular del avatar. */}
          <View>
            <PressableScale
              onPress={() => void escogerFoto()}
              fuerza="fuerte"
              accessibilityRole="button"
              accessibilityLabel={
                valores.fotoUrl ? 'Cambiar tu foto de perfil' : 'Agregar una foto de perfil'
              }
              style={{ borderRadius: radio.pastilla }}
            >
              <Avatar
                nombre={valores.nombre}
                fotoUrl={vistaPrevia ?? valores.fotoUrl}
                tamano={AVATAR}
              />
            </PressableScale>

            {valores.fotoUrl ? (
              <BotonIcono
                icono="close"
                lado={28}
                tamanoIcono={16}
                color={texto.sobrePrimario}
                fondo={verde.profundo}
                colorBorde={superficie.tarjeta}
                onPress={() => poner('fotoUrl', null)}
                accessibilityLabel="Quitar la foto"
                sombra={profundidad.marcador}
                style={{ position: 'absolute', top: -2, right: -2 }}
              />
            ) : null}
          </View>

          <Texto variante="meta" color={texto.terciario}>
            {valores.fotoUrl ? 'Toca la foto para cambiarla' : 'Toca para agregar una foto'}
          </Texto>
        </View>

        {/* ── Datos ────────────────────────────────────────────────────── */}
        <Card style={{ padding: espacio['4xl'], gap: espacio.xxl }}>
          <Campo
            etiqueta="Nombre completo"
            value={valores.nombre}
            onChangeText={(v) => poner('nombre', v)}
            placeholder="Ej. Camila Vargas"
          />

          <Campo
            etiqueta="Correo"
            value={valores.correo}
            onChangeText={(v) => poner('correo', v)}
            placeholder="tucorreo@gmail.com"
            keyboardType="email-address"
            autoCapitalize="none"
            ayuda="Con este correo inicias sesión."
          />

          <Campo
            etiqueta="Teléfono"
            value={valores.telefono}
            onChangeText={(v) => poner('telefono', v)}
            placeholder="70000000"
            keyboardType="phone-pad"
          />

          <Campo
            etiqueta="Zona"
            value={valores.zona}
            onChangeText={(v) => poner('zona', v)}
            placeholder="Ej. Sarco, Cercado"
          />
        </Card>

        {/* El rol no se edita y no se esconde: verlo aquí en gris explica por
            qué no está, mejor que su ausencia sin más. */}
        <Texto variante="caption" color={texto.terciario} style={{ lineHeight: 17 }}>
          Entraste como {usuario.rolEtiqueta.toLowerCase()}. El rol se elige al crear la
          cuenta y no se puede cambiar.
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
          titulo="Guardar cambios"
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
