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
  // Sin valor por defecto: un chip ya marcado es una respuesta que el usuario
  // no ha dado, y se publica tal cual si no se fija en que estaba ahí.
  const [sexo, setSexo] = useState<Sexo | null>(null);
  const [tamano, setTamano] = useState<Tamano | null>(null);
  const [peso, setPeso] = useState('');
  const [notas, setNotas] = useState('');
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);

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

  /**
   * Si cada paso está completo.
   *
   * **La foto no cuenta.** No es un campo del formulario sino una ayuda para
   * que el cuidador reconozca a la mascota, y exigirla bloquearía el registro
   * a quien no tenga una a mano en ese momento.
   *
   * Lo demás sí, incluidas las observaciones: cada dato de aquí es algo que el
   * cuidador lee antes de aceptar un paseo, así que un registro a medias le
   * llega a él, no se queda en el formulario.
   */
  const paso1Completo = Boolean(
    nombre.trim() && raza.trim() && edad.trim() && sexo && tamano,
  );
  const paso2Completo = Boolean(peso.trim() && notas.trim());

  const guardar = () => {
    // No se llega aquí a medias — el botón está apagado hasta que no lo está —,
    // pero los tipos admiten nulos y un registro incompleto sería un dato roto.
    if (!paso1Completo || !paso2Completo || !sexo || !tamano) return;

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
                onChangeText={setNombre}
                placeholder="Ej. Rocco"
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
                  etiqueta="Edad (años)"
                  value={edad}
                  onChangeText={setEdad}
                  placeholder="3"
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
                {/* `?? ''` no coincide con ninguna opción, así que ningún
                    chip sale marcado hasta que el usuario elija. */}
                <GrupoChips
                  opciones={SEXOS}
                  valor={sexo ?? ''}
                  onCambio={(v) => setSexo(v as Sexo)}
                />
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
                  valor={tamano ?? ''}
                  onCambio={(v) => setTamano(v as Tamano)}
                />
              </View>
            </Card>
          </>
        ) : (
          <>
            {/* ── Lo que el cuidador necesita saber ──────────────────────── */}
            <Card style={{ padding: espacio['4xl'], gap: espacio.xxl }}>
              {/* Decir para qué sirve el paso, no que es un trámite: los dos
                  campos son obligatorios y conviene que se entienda por qué. */}
              <Texto variante="meta" color={texto.terciario} style={{ lineHeight: 18 }}>
                Esto es lo que el cuidador lee antes de aceptar el paseo.
              </Texto>

              <Campo
                etiqueta="Peso aproximado (kg)"
                value={peso}
                onChangeText={setPeso}
                placeholder="18"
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
          disabled={paso === 0 ? !paso1Completo : !paso2Completo}
          onPress={avanzar}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
