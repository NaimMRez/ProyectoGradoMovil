import { useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button, { BotonIcono } from '../../../src/components/Button';
import Icono from '../../../src/components/Icono';
import { CabeceraDetalle } from '../../../src/components/Pantalla';
import Texto from '../../../src/components/Texto';
import { useRegistrarPago, useSolicitud } from '../../../src/api/hooks';
import { leerQr } from '../../../src/utiles/pago';
import { borde, intencion, superficie, texto, verde } from '../../../src/theme/colors';
import { espacio, radio } from '../../../src/theme/layout';

/** Lado del recuadro que guía el encuadre. */
const LADO_MIRA = 240;

/**
 * El dueño escanea el QR del cuidador para pagar el paseo.
 *
 * Es como funciona el QR en Bolivia —el que cobra muestra y el que paga
 * escanea— y es lo que convierte el pago en la **segunda prueba de presencia**
 * del servicio: para leer el código, el dueño tiene que tener delante la
 * pantalla del cuidador, igual que el cuidador tuvo que teclear los cuatro
 * dígitos del dueño para empezar el paseo.
 *
 * La pantalla no pide confirmación después de leer. Encuadrar un QR ya es un
 * acto deliberado —hay que apuntar— y un "¿seguro?" encima convierte un gesto
 * en dos. Lo que sí hace es decir qué leyó antes de que el toast lo confirme.
 */
export default function Escanear() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: solicitud } = useSolicitud(id);
  const pagar = useRegistrarPago(id);
  const [permiso, pedirPermiso] = useCameraPermissions();

  /**
   * Lo que ya se procesó, para no registrarlo dos veces.
   *
   * `onBarcodeScanned` dispara varias veces por segundo mientras el código
   * siga en cuadro, así que sin esta guarda el primer QR válido lanzaría una
   * ráfaga de peticiones. Va en un ref y no en estado porque tiene que ser
   * cierto **en el mismo tick** en que llega el segundo disparo; un `setState`
   * no se ve hasta el render siguiente.
   */
  const procesado = useRef(false);

  /** Lo último que la cámara leyó y que no servía, para poder decir por qué. */
  const [ajeno, setAjeno] = useState<string | null>(null);

  const alLeer = ({ data }: BarcodeScanningResult) => {
    if (procesado.current || pagar.isPending) return;

    const leido = leerQr(data);

    // Un código que no es de PetGo no es un error: la cámara lee lo que haya
    // en cuadro. Se ignora en silencio y se sigue escaneando.
    if (!leido) return;

    // Uno de PetGo pero de otro paseo sí merece decirse, porque el dueño está
    // apuntando a algo y hay que explicarle por qué no pasa nada.
    if (leido.solicitudId !== id) {
      setAjeno('Ese QR es de otro paseo.');
      return;
    }

    procesado.current = true;
    setAjeno(null);

    pagar.mutate(
      { via: 'escaneo', nonce: leido.nonce },
      {
        onSuccess: () => router.back(),
        // Si el servidor lo rechaza —un testigo viejo, un cobro ya pagado— se
        // vuelve a permitir escanear: el dueño puede pedirle al cuidador que
        // muestre el QR otra vez, y dejarlo bloqueado lo obligaría a salir y
        // volver a entrar para intentarlo.
        onError: () => {
          procesado.current = false;
        },
      },
    );
  };

  const cabecera = (
    <View
      style={{
        paddingHorizontal: espacio['4xl'],
        paddingTop: insets.top + espacio.xl,
      }}
    >
      <CabeceraDetalle
        titulo="Escanear para pagar"
        iconoAtras="close"
        onAtras={() => router.back()}
      />
    </View>
  );

  // ── Sin permiso todavía ───────────────────────────────────────────────
  if (!permiso) {
    // El hook devuelve `null` en el primer render, mientras consulta el estado.
    // No es "denegado": pintar aquí el mensaje de rechazo haría parpadear una
    // negativa que nadie dio.
    return <View style={{ flex: 1, backgroundColor: superficie.app }}>{cabecera}</View>;
  }

  if (!permiso.granted) {
    return (
      <View style={{ flex: 1, backgroundColor: superficie.app }}>
        {cabecera}

        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: espacio['5xl'],
            gap: espacio.xxl,
          }}
        >
          <Icono nombre="qr_code_scanner" tamano={40} color={texto.inactivo} />

          <Texto
            variante="cuerpo"
            color={texto.secundario}
            style={{ textAlign: 'center', lineHeight: 22 }}
          >
            PetGo necesita la cámara para leer el QR del cuidador.
          </Texto>

          {/* `canAskAgain` en falso significa que el sistema ya no va a
              preguntar: insistir con un botón que no hace nada es peor que
              decir dónde se cambia. */}
          {permiso.canAskAgain ? (
            <Button titulo="Permitir la cámara" onPress={() => void pedirPermiso()} />
          ) : (
            <Texto
              variante="meta"
              color={texto.terciario}
              style={{ textAlign: 'center', lineHeight: 17 }}
            >
              Actívala en los ajustes del teléfono, en los permisos de PetGo.
            </Texto>
          )}

          {/* La salida sin cámara. El dueño no puede quedarse sin poder cerrar
              su servicio porque la cámara no funcione. */}
          <Button
            titulo="Volver y marcar sin escanear"
            variante="fantasma"
            onPress={() => router.back()}
          />
        </View>
      </View>
    );
  }

  // ── Escaneando ────────────────────────────────────────────────────────
  return (
    <View style={{ flex: 1, backgroundColor: '#000000' }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        // Sólo QR. Sin acotarlo, la cámara lee códigos de barras de productos y
        // dispara el lector por cada uno.
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={alLeer}
      >
        {/* Un botón flotante y no la cabecera de siempre, igual que en la
            pantalla del recorrido: la vista de la cámara ocupa todo, y una
            barra sólida arriba taparía parte de lo que se está encuadrando.
            Además `CabeceraDetalle` pinta su texto con la tinta del tema, que
            sobre negro no se lee. */}
        <View
          style={{
            position: 'absolute',
            top: insets.top + espacio.xl,
            left: espacio['3xl'],
            zIndex: 1,
          }}
        >
          <BotonIcono
            icono="close"
            lado={42}
            radioBoton={radio.md}
            fondo={superficie.tarjeta}
            colorBorde={borde.suave}
            color={texto.medio}
            onPress={() => router.back()}
            accessibilityLabel="Cerrar el escáner"
          />
        </View>

        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          {/* La mira. Un recuadro y no un marco completo: las cuatro esquinas
              dicen dónde apuntar sin tapar lo que hay dentro. */}
          <View
            style={{
              width: LADO_MIRA,
              height: LADO_MIRA,
              borderRadius: radio.xl,
              borderWidth: 3,
              borderColor: pagar.isPending ? verde.primario : 'rgba(255,255,255,0.9)',
            }}
          />
        </View>

        <View
          style={{
            paddingHorizontal: espacio['5xl'],
            paddingBottom: insets.bottom + espacio['5xl'],
            gap: espacio.lg,
            alignItems: 'center',
          }}
        >
          <Texto
            variante="cuerpo"
            color="#ffffff"
            style={{ textAlign: 'center', lineHeight: 22 }}
          >
            {pagar.isPending
              ? 'Registrando el pago…'
              : ajeno
                ? ajeno
                : `Apunta al QR que ${solicitud?.cuidador?.primerNombre ?? 'el cuidador'} tiene en su pantalla.`}
          </Texto>

          {solicitud ? (
            <Texto variante="cifra" color="#ffffff">
              {solicitud.cobro.montoEtiqueta}
            </Texto>
          ) : null}

          {ajeno ? (
            <Texto variante="meta" color={intencion.destructivoTexto}>
              Pídele que abra el cobro de este paseo.
            </Texto>
          ) : null}
        </View>
      </CameraView>
    </View>
  );
}
