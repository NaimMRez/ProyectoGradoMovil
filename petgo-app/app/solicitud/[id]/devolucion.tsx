import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../../src/components/Button';
import Campo from '../../../src/components/Campo';
import Card from '../../../src/components/Card';
import Chip from '../../../src/components/Chip';
import ErrorState from '../../../src/components/ErrorState';
import Icono from '../../../src/components/Icono';
import { CabeceraDetalle } from '../../../src/components/Pantalla';
import PressableScale from '../../../src/components/PressableScale';
import { Skeleton } from '../../../src/components/Skeleton';
import Texto from '../../../src/components/Texto';
import { useRegistrarDevolucion, useSolicitud, useSubirFoto } from '../../../src/api/hooks';
import { cuidadorDebeDevolver } from '../../../src/api/estados';
import type { ReceptorDevolucion } from '../../../src/api/tipos';
import { tomarFoto } from '../../../src/utiles/foto';
import { ambar, borde, superficie, texto, verde } from '../../../src/theme/colors';
import { espacio, radio } from '../../../src/theme/layout';

const ALTO_FOTO = 230;

/**
 * Registrar la devolución del perro.
 *
 * Es el segundo traspaso, y el simétrico del primero: la entrega la prueba el
 * código del dueño y la devolución la prueba esta foto. Lo que cambia es quién
 * aporta la prueba, porque cambia quién tiene algo que demostrar — al empezar,
 * que el perro salió de casa; al terminar, que volvió.
 *
 * Antes esto era un botón, "Marcar como terminado", que no dejaba constancia de
 * nada: ni de que el perro hubiera vuelto ni de a quién. Y lo segundo importa
 * porque el dueño puede no estar: si se fue a trabajar y el perro vuelve a las
 * seis, alguien tiene que poder recibirlo.
 *
 * **No cierra el servicio.** Deja al dueño pendiente de confirmar, y que su
 * confirmación sea asíncrona es lo que hace que su ausencia no bloquee nada.
 */
export default function RegistrarDevolucion() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();

  const consulta = useSolicitud(id);
  const subir = useSubirFoto();
  const registrar = useRegistrarDevolucion();

  /** La URI local, para enseñarla de inmediato mientras sube. */
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);
  /** La ruta en el servidor. Hasta que exista, no hay nada que registrar. */
  const [fotoRuta, setFotoRuta] = useState<string | null>(null);
  const [sinPermiso, setSinPermiso] = useState(false);

  const [receptor, setReceptor] = useState<ReceptorDevolucion>('dueno');
  const [nombre, setNombre] = useState('');
  const [comentario, setComentario] = useState('');

  const solicitud = consulta.data;

  const capturar = async () => {
    const resultado = await tomarFoto();

    if (resultado.estado === 'sinPermiso') {
      setSinPermiso(true);
      return;
    }
    if (resultado.estado === 'cancelada') return;

    setSinPermiso(false);
    // La local primero: la foto aparece al instante y la subida va por detrás.
    setVistaPrevia(resultado.uri);
    setFotoRuta(null);

    const subida = await subir.mutateAsync(resultado.base64).catch(() => null);
    if (subida) setFotoRuta(subida.ruta);
  };

  if (consulta.isError) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top + espacio['7xl'] }}>
        <ErrorState clave="noEncontrada" onAccion={() => router.back()} />
      </View>
    );
  }

  /**
   * Sólo "otra persona" pide escribir el nombre.
   *
   * Con el autorizado no hace falta: el nombre lo pone el servidor, que es
   * quien sabe cuál es el contacto vigente. Así el registro no depende de que
   * la app mandara el nombre correcto.
   */
  const nombreHaceFalta = receptor === 'otro';
  const completo =
    fotoRuta != null && (!nombreHaceFalta || nombre.trim().length >= 2);

  const enviar = () => {
    if (!completo || !fotoRuta) return;

    registrar.mutate(
      {
        solicitudId: id,
        datos: {
          fotoRuta,
          receptor,
          ...(nombreHaceFalta ? { nombreReceptor: nombre.trim() } : {}),
          ...(comentario.trim() ? { comentario: comentario.trim() } : {}),
        },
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
          titulo="Devolver la mascota"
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
        {!solicitud ? (
          <Skeleton alto={ALTO_FOTO} radioForma={radio.xxl} />
        ) : !cuidadorDebeDevolver(solicitud) ? (
          // Llegar aquí con el paseo ya devuelto o sin empezar sólo pasa por un
          // enlace viejo o por volver atrás tras registrarla. Mejor decirlo que
          // dejar un formulario que el servidor va a rechazar.
          <Card nivel="flat" style={{ padding: espacio['4xl'], gap: espacio.lg }}>
            <Icono nombre="check_circle" tamano={22} color={verde.texto} />
            <Texto variante="tituloDenso" color={texto.fuerte}>
              {solicitud.awaitingConfirmation
                ? 'Ya registraste la devolución'
                : 'Este paseo todavía no ha empezado'}
            </Texto>
            <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
              {solicitud.awaitingConfirmation
                ? 'Falta que el dueño la confirme para cerrar el servicio.'
                : 'Tienes que empezarlo con el código del dueño antes de poder devolver la mascota.'}
            </Texto>
          </Card>
        ) : (
          <>
            {/* ── La foto ────────────────────────────────────────────────── */}
            {/* Primero, y obligatoria: es lo que convierte esto en una
                constancia. Con la cámara y no con la galería, porque una foto
                elegida podría ser de cualquier día y entonces no prueba nada. */}
            <View style={{ gap: espacio.lg }}>
              <Texto variante="tituloDenso" color={texto.fuerte}>
                {`Foto de ${solicitud.mascotasEtiqueta} ya entregado`}
              </Texto>

              <PressableScale
                onPress={() => void capturar()}
                fuerza="suave"
                accessibilityRole="button"
                accessibilityLabel={vistaPrevia ? 'Tomar otra foto' : 'Tomar la foto'}
                style={{
                  height: ALTO_FOTO,
                  borderRadius: radio.xxl,
                  overflow: 'hidden',
                  backgroundColor: superficie.hundida,
                  borderWidth: vistaPrevia ? 0 : 1.5,
                  borderColor: borde.discontinuo,
                  borderStyle: vistaPrevia ? 'solid' : 'dashed',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: espacio.lg,
                }}
              >
                {vistaPrevia ? (
                  <Image
                    source={{ uri: vistaPrevia }}
                    style={{ width: '100%', height: '100%' }}
                    contentFit="cover"
                    accessibilityLabel="La foto que acabas de tomar"
                  />
                ) : (
                  <>
                    <Icono nombre="photo_camera" tamano={30} color={verde.texto} />
                    <Texto variante="boton" color={verde.texto}>
                      Tomar la foto
                    </Texto>
                  </>
                )}
              </PressableScale>

              {/* El estado de la subida: sin esto, una foto tomada con mala
                  cobertura se ve en pantalla y el botón sigue apagado sin que
                  nada explique por qué. */}
              {vistaPrevia && !fotoRuta ? (
                <Texto variante="meta" color={texto.terciario}>
                  {subir.isPending
                    ? 'Subiendo la foto…'
                    : 'La foto no se pudo subir. Tócala para tomarla otra vez.'}
                </Texto>
              ) : null}

              {vistaPrevia && fotoRuta ? (
                <PressableScale
                  onPress={() => void capturar()}
                  fuerza="suave"
                  accessibilityRole="button"
                  accessibilityLabel="Tomar otra foto"
                  style={{ alignSelf: 'flex-start' }}
                >
                  <Texto variante="enlace" color={verde.enlace}>
                    Tomar otra
                  </Texto>
                </PressableScale>
              ) : null}

              {sinPermiso ? (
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
                    Sin permiso de cámara no se puede registrar la devolución.
                    Actívalo en los ajustes del teléfono.
                  </Texto>
                </View>
              ) : null}
            </View>

            {/* ── Quién recibió ──────────────────────────────────────────── */}
            {/* El dueño puede no estar, así que el registro dice quién recibió
                al perro de verdad y no quién estaba previsto. */}
            <View style={{ gap: espacio.lg }}>
              <Texto variante="tituloDenso" color={texto.fuerte}>
                ¿Quién recibió a la mascota?
              </Texto>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: espacio.lg }}>
                <Chip
                  etiqueta="El dueño"
                  activo={receptor === 'dueno'}
                  onPress={() => setReceptor('dueno')}
                />
                {/* Sólo si el dueño configuró a alguien. Sin contacto, la
                    opción sería una promesa vacía — y el servidor la rechaza
                    por lo mismo: "se lo entregué a la persona autorizada" sin
                    persona autorizada no dice nada. */}
                {solicitud.autorizado ? (
                  <Chip
                    etiqueta={solicitud.autorizado.nombre}
                    activo={receptor === 'autorizado'}
                    onPress={() => setReceptor('autorizado')}
                  />
                ) : null}
                <Chip
                  etiqueta="Otra persona"
                  activo={receptor === 'otro'}
                  onPress={() => setReceptor('otro')}
                />
              </View>

              {/* El contacto, cuando se eligió: el cuidador puede necesitar
                  llamarlo desde aquí mismo si no lo encuentra en la puerta. */}
              {receptor === 'autorizado' && solicitud.autorizado ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: espacio.lg,
                    backgroundColor: superficie.aviso,
                    borderRadius: radio.lg,
                    paddingVertical: espacio.xl,
                    paddingHorizontal: espacio.xxl,
                  }}
                >
                  <Icono nombre="call" tamano={18} color={verde.texto} />
                  <Texto variante="meta" color={texto.secundario} style={{ flex: 1, lineHeight: 17 }}>
                    {[
                      solicitud.autorizado.relacion,
                      solicitud.autorizado.telefono,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Texto>
                </View>
              ) : null}

              {nombreHaceFalta ? (
                <Card style={{ padding: espacio['4xl'] }}>
                  <Campo
                    etiqueta="¿Quién la recibió?"
                    value={nombre}
                    onChangeText={setNombre}
                    placeholder="Ej. Rosa, la vecina"
                    ayuda="Para que el dueño sepa con quién quedó su mascota."
                  />
                </Card>
              ) : null}
            </View>

            {/* ── Comentario ─────────────────────────────────────────────── */}
            <Card style={{ padding: espacio['4xl'] }}>
              <Campo
                etiqueta="¿Algo que contarle al dueño? (opcional)"
                value={comentario}
                onChangeText={setComentario}
                placeholder="Ej. Max comió bien y durmió en el camino"
                multiline
                numberOfLines={3}
              />
            </Card>

            {/* ── Qué cobrar ─────────────────────────────────────────────── */}
            {/* Es el momento en que el dinero cambia de manos, así que el
                recordatorio va aquí y no en una pantalla que ya pasó. */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: espacio.xl,
                backgroundColor: superficie.aviso,
                borderRadius: radio.lg,
                paddingVertical: espacio.xxl,
                paddingHorizontal: espacio['3xl'],
              }}
            >
              <Icono nombre="handshake" tamano={20} color={verde.texto} />
              <Texto variante="meta" color={texto.secundario} style={{ flex: 1, lineHeight: 18 }}>
                {/* Decía "mándale tu QR por el chat", y eso era cierto
                    cuando PetGo no tenía cobro propio: el cuidador abría su app
                    bancaria. Ahora la app le da el QR al registrar la
                    devolución, así que el consejo viejo mandaba al usuario por
                    un camino que ya no es el de la app. */}
                {solicitud.metodoPago === 'qr'
                  ? `Cobra ${solicitud.pagoEtiqueta} por QR. Al registrar la devolución te aparece tu QR para que el dueño lo escanee.`
                  : `Cobra ${solicitud.pagoEtiqueta} en efectivo. El dueño lo anota desde su teléfono cuando te pague.`}
              </Texto>
            </View>
          </>
        )}
      </ScrollView>

      {solicitud && cuidadorDebeDevolver(solicitud) ? (
        <View
          style={{
            paddingHorizontal: espacio['4xl'],
            paddingBottom: insets.bottom + espacio['5xl'],
            paddingTop: espacio.md,
          }}
        >
          <Button
            titulo="Registrar la devolución"
            completo
            haptico="exito"
            cargando={registrar.isPending}
            disabled={!completo}
            onPress={enviar}
          />
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
