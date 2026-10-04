import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button, { BotonIcono } from '../../src/components/Button';
import Campo from '../../src/components/Campo';
import Card from '../../src/components/Card';
import { GrupoChips } from '../../src/components/Chip';
import Icono from '../../src/components/Icono';
import PhotoPlaceholder from '../../src/components/PhotoPlaceholder';
import { CabeceraDetalle } from '../../src/components/Pantalla';
import PressableScale from '../../src/components/PressableScale';
import Texto from '../../src/components/Texto';
import { useCrearMascota } from '../../src/api/hooks';
import type { Sexo, Tamano } from '../../src/api/tipos';
import { useToast } from '../../src/estado/toast';
import { elegirFoto } from '../../src/utiles/foto';
import { borde, superficie, texto, verde } from '../../src/theme/colors';
import { espacio, profundidad, radio } from '../../src/theme/layout';
import { curvaCSS, duracion as duracionMotion } from '../../src/theme/motion';

const SEXOS: Sexo[] = ['Macho', 'Hembra'];
const TAMANOS: Tamano[] = ['Pequeño', 'Mediano', 'Grande'];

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

  const [paso, setPaso] = useState(0);
  const [nombre, setNombre] = useState('');
  const [raza, setRaza] = useState('');
  const [edad, setEdad] = useState('');
  const [sexo, setSexo] = useState<Sexo>('Macho');
  const [tamano, setTamano] = useState<Tamano>('Mediano');
  const [peso, setPeso] = useState('');
  const [notas, setNotas] = useState('');
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [errorNombre, setErrorNombre] = useState<string | null>(null);

  const escogerFoto = async () => {
    const resultado = await elegirFoto();

    if (resultado.estado === 'elegida') {
      setFotoUrl(resultado.uri);
      return;
    }
    if (resultado.estado === 'sinPermiso') {
      mostrar('PetGo necesita permiso para ver tus fotos', {
        tono: 'aviso',
        sobreTabs: false,
      });
    }
    // Cancelar es una decisión normal del usuario: no se le avisa de nada.
  };

  const guardar = () => {
    // No se llega aquí sin nombre — el primer paso no deja pasar sin él —,
    // pero el tipo lo permite y una mascota sin nombre sería un registro roto.
    if (!nombre.trim()) return;

    crear.mutate(
      { nombre, raza, edad, sexo, tamano, peso, notas, fotoUrl },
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
   * El botón del primer paso **no se apaga** cuando falta el nombre, al revés
   * que el del asistente de publicación. La diferencia está en si el usuario
   * puede saber qué falta sin tocarlo: allí el aviso lo dice en pantalla, y
   * aquí nada marca que el nombre sea obligatorio. Un toque deja el error en
   * el propio campo, que señala el sitio exacto mejor que un botón gris.
   */
  const avanzar = () => {
    if (paso === 0) {
      // El nombre es lo único obligatorio. Los demás campos se guardan con
      // respaldo ("Mestizo", "—") en el backend.
      if (!nombre.trim()) {
        setErrorNombre('Ingresa el nombre de tu mascota');
        mostrar('Ingresa el nombre de tu mascota', { tono: 'aviso', sobreTabs: false });
        return;
      }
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
            {/* ── Foto ───────────────────────────────────────────────────── */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: espacio['3xl'],
              }}
            >
              {/* El contenedor existe para anclar la ✕: va fuera del recorte
                  circular de la foto, que si no la dejaría a medias. */}
              <View>
                <PressableScale
                  onPress={() => void escogerFoto()}
                  fuerza="fuerte"
                  accessibilityRole="button"
                  accessibilityLabel={
                    fotoUrl ? 'Cambiar la foto de tu mascota' : 'Agregar foto de tu mascota'
                  }
                  style={{
                    width: 92,
                    height: 92,
                    borderRadius: radio.pastilla,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: superficie.pildora,
                    borderWidth: 1,
                    borderColor: borde.suave,
                  }}
                >
                  {fotoUrl ? (
                    <PhotoPlaceholder fotoUrl={fotoUrl} tamano={92} circulo />
                  ) : (
                    <Icono nombre="add_a_photo" tamano={28} color={verde.enlace} />
                  )}
                </PressableScale>

                {/* Quitar no es lo mismo que cambiar: tocar la foto abre la
                    galería otra vez, pero quien se equivocó de imagen y no
                    quiere ninguna no tenía salida. Va sobre el verde profundo
                    porque debajo puede haber cualquier foto. */}
                {fotoUrl ? (
                  <BotonIcono
                    icono="close"
                    lado={28}
                    tamanoIcono={16}
                    color={texto.sobrePrimario}
                    fondo={verde.profundo}
                    colorBorde={superficie.tarjeta}
                    onPress={() => setFotoUrl(null)}
                    accessibilityLabel="Quitar la foto"
                    sombra={profundidad.marcador}
                    style={{ position: 'absolute', top: -2, right: -2 }}
                  />
                ) : null}
              </View>

              <View style={{ flex: 1, gap: espacio.xs }}>
                <Texto variante="nombreS" color={texto.fuerte}>
                  {fotoUrl ? 'Foto elegida' : 'Foto de tu mascota'}
                </Texto>
                <Texto variante="meta" color={texto.terciario} style={{ lineHeight: 18 }}>
                  {fotoUrl
                    ? 'Toca la foto para cambiarla, o la ✕ para quitarla.'
                    : 'Una foto clara ayuda al cuidador a reconocerla.'}
                </Texto>
              </View>
            </View>

            {/* ── Quién es ───────────────────────────────────────────────── */}
            <Card
              style={{
                marginTop: espacio['6xl'],
                padding: espacio['4xl'],
                gap: espacio.xxl,
              }}
            >
              <Campo
                etiqueta="Nombre"
                value={nombre}
                onChangeText={(v) => {
                  setNombre(v);
                  setErrorNombre(null);
                }}
                placeholder="Ej. Rocco"
                error={errorNombre ?? undefined}
              />

              <View style={{ flexDirection: 'row', gap: espacio.xl }}>
                <Campo
                  etiqueta="Raza"
                  value={raza}
                  onChangeText={setRaza}
                  placeholder="Ej. Border collie"
                  style={{ flex: 1.4 }}
                />
                <Campo
                  etiqueta="Edad"
                  value={edad}
                  onChangeText={setEdad}
                  placeholder="3 años"
                  style={{ flex: 1 }}
                />
              </View>

              <View>
                <Texto
                  variante="etiqueta"
                  color={texto.etiqueta}
                  style={{ marginBottom: espacio.sm + 1 }}
                >
                  Sexo
                </Texto>
                <GrupoChips opciones={SEXOS} valor={sexo} onCambio={(v) => setSexo(v as Sexo)} />
              </View>

              <View>
                <Texto
                  variante="etiqueta"
                  color={texto.etiqueta}
                  style={{ marginBottom: espacio.sm + 1 }}
                >
                  Tamaño
                </Texto>
                <GrupoChips
                  opciones={TAMANOS}
                  valor={tamano}
                  onCambio={(v) => setTamano(v as Tamano)}
                />
              </View>
            </Card>
          </>
        ) : (
          <>
            {/* ── Lo que el cuidador necesita saber ──────────────────────── */}
            <Card style={{ padding: espacio['4xl'], gap: espacio.xxl }}>
              {/* Ninguno de los dos campos es obligatorio, y conviene decirlo:
                  si no, el paso parece un trámite más antes de guardar. */}
              <Texto variante="meta" color={texto.terciario} style={{ lineHeight: 18 }}>
                Nada de esto es obligatorio, pero le ahorra sorpresas a quien la
                vaya a pasear.
              </Texto>

              <Campo
                etiqueta="Peso aproximado"
                value={peso}
                onChangeText={setPeso}
                placeholder="18 kg"
              />

              <Campo
                etiqueta="Observaciones o cuidados especiales"
                value={notas}
                onChangeText={setNotas}
                placeholder="Ej. no tolera otros perros grandes, usa arnés"
                filas={3}
              />
            </Card>
          </>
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
          onPress={avanzar}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
