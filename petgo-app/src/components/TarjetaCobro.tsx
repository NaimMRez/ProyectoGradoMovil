import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';

import Button from './Button';
import Card from './Card';
import Icono from './Icono';
import PressableScale from './PressableScale';
import Sheet from './Sheet';
import Skeleton from './Skeleton';
import Texto from './Texto';
import { useAbrirCobro, useRegistrarPago } from '../api/hooks';
import type { Solicitud } from '../api/tipos';
import { borde, intencion, superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';

/** Lado del QR en pantalla. Cómodo de leer a un palmo, sin comerse la tarjeta. */
const LADO_QR = 200;

/**
 * El cobro del servicio, en la pantalla de las dos partes.
 *
 * Al **cuidador** le muestra su QR con el monto dentro. Al **dueño** le ofrece
 * pagarlo. En los dos casos aparece sólo cuando toca —el servidor lo decide en
 * `cobro.puedeCobrar` y `cobro.puedePagar`— y desaparece en cuanto está pagado,
 * donde la cuenta la da la fila de `viaEtiqueta` del detalle.
 *
 * ── Por qué el dueño escanea en vez de pulsar ───────────────────────────────
 *
 * Porque es como funciona el QR en Bolivia: el que cobra muestra y el que paga
 * escanea. Y porque convierte el pago en la **segunda prueba de presencia** del
 * servicio: para escanear, el dueño tiene que tener delante la pantalla del
 * cuidador, igual que el cuidador tuvo que teclear el código de cuatro dígitos
 * del dueño para empezar el paseo. Una prueba en cada traspaso del perro.
 *
 * El botón de "ya pagué" existe porque **los simuladores de iOS no tienen
 * cámara** y sin él no habría forma de recorrer el flujo en uno. Queda
 * disponible pero en segundo plano: el camino que la pantalla propone es
 * escanear.
 */
export function TarjetaCobro({
  solicitud,
  papel,
}: {
  solicitud: Solicitud;
  papel: 'cuidador' | 'dueno';
}) {
  const abrir = useAbrirCobro(solicitud.id);
  const pagar = useRegistrarPago(solicitud.id);
  const [abierto, setAbierto] = useState(false);

  const { cobro } = solicitud;
  const enEfectivo = cobro.metodo === 'efectivo';

  // El cobro se abre al montar la tarjeta y no con un toque previo. El cuidador
  // llega aquí porque va a cobrar: un botón de "generar QR" sería un paso que
  // sólo existe para decir que ya se puede dar el siguiente.
  useEffect(() => {
    if (papel === 'cuidador' && !enEfectivo && !abrir.data && !abrir.isPending) {
      abrir.mutate();
    }
    // `abrir` cambia de identidad en cada render, así que no entra en las
    // dependencias: lo que decide si hay que abrir es el papel y el método.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [papel, enEfectivo]);

  // ── El cuidador: su QR ────────────────────────────────────────────────
  if (papel === 'cuidador') {
    if (enEfectivo) {
      return (
        <Card
          nivel="raised"
          radioTarjeta={radio.xxl}
          style={{
            marginTop: espacio.xxl,
            padding: espacio['4xl'],
            flexDirection: 'row',
            gap: espacio.xl,
          }}
        >
          <Icono nombre="paid" tamano={22} color={verde.texto} />
          <View style={{ flex: 1, gap: espacio.xs }}>
            <Texto variante="tituloDenso" color={texto.fuerte}>
              {`Cobra ${cobro.montoEtiqueta} en efectivo`}
            </Texto>
            <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
              Este paseo se acordó en efectivo. Cuando el dueño te pague, él lo
              anota desde su teléfono.
            </Texto>
          </View>
        </Card>
      );
    }

    return (
      <Card
        nivel="raised"
        radioTarjeta={radio.xxl}
        style={{ marginTop: espacio.xxl, padding: espacio['4xl'], gap: espacio.xxl }}
      >
        <View style={{ gap: espacio.xs }}>
          <Texto variante="tituloDenso" color={texto.fuerte}>
            {`Cobra ${cobro.montoEtiqueta}`}
          </Texto>
          <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
            {/* Se dice quién escanea a quién, porque es lo que nadie adivina la
                primera vez al ver un QR en pantalla. */}
            Muéstrale esta pantalla al dueño para que la escanee con su PetGo.
          </Texto>
        </View>

        <View style={{ alignItems: 'center', gap: espacio.lg }}>
          {abrir.data ? (
            <View
              style={{
                // Fondo claro fijo y no un token del tema: un QR necesita
                // módulos oscuros sobre claro para que cualquier cámara lo lea,
                // y en tema oscuro un fondo del tema lo volvería ilegible.
                backgroundColor: '#ffffff',
                padding: espacio.xl,
                borderRadius: radio.lg,
                borderWidth: 1,
                borderColor: borde.divisor,
              }}
            >
              <QRCode value={abrir.data.carga} size={LADO_QR} backgroundColor="#ffffff" />
            </View>
          ) : (
            <Skeleton
              alto={LADO_QR + espacio.xl * 2}
              ancho={LADO_QR + espacio.xl * 2}
              radioForma={radio.lg}
            />
          )}

          <Texto variante="cifraGrande" color={texto.fuerte}>
            {abrir.data?.montoEtiqueta ?? cobro.montoEtiqueta}
          </Texto>
        </View>
      </Card>
    );
  }

  // ── El dueño: pagarlo ─────────────────────────────────────────────────
  return (
    <>
      <Card
        nivel="raised"
        radioTarjeta={radio.xxl}
        style={{ marginTop: espacio.xxl, padding: espacio['4xl'], gap: espacio.xxl }}
      >
        <View style={{ flexDirection: 'row', gap: espacio.xl }}>
          <Icono nombre={enEfectivo ? 'paid' : 'qr_code_scanner'} tamano={22} color={verde.texto} />
          <View style={{ flex: 1, gap: espacio.xs }}>
            <Texto variante="tituloDenso" color={texto.fuerte}>
              {`Paga ${cobro.montoEtiqueta} a ${solicitud.cuidador?.primerNombre ?? 'el cuidador'}`}
            </Texto>
            <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
              {enEfectivo
                ? 'Este paseo se acordó en efectivo. Págale en mano y anótalo acá.'
                : 'Escanea el QR que el cuidador tiene en su pantalla.'}
            </Texto>
          </View>
        </View>

        {enEfectivo ? (
          <Button
            titulo="Ya le pagué en efectivo"
            completo
            tamano="medio"
            haptico="exito"
            cargando={pagar.isPending}
            onPress={() => pagar.mutate({ via: 'efectivo' })}
          />
        ) : (
          <View style={{ gap: espacio.md }}>
            <Button
              titulo="Escanear el QR"
              icono="qr_code_scanner"
              completo
              tamano="medio"
              haptico="ligero"
              onPress={() => router.push(`/solicitud/${solicitud.id}/escanear`)}
            />

            {/* El respaldo, al final y sin fondo: existe porque los simuladores
                de iOS no tienen cámara, y porque un teléfono con la cámara
                rota no debería dejar el servicio sin cerrar. No invita a
                pulsarlo, pero está. */}
            <PressableScale
              fuerza="fuerte"
              accessibilityRole="button"
              accessibilityLabel="Marcar el pago sin escanear"
              disabled={pagar.isPending}
              onPress={() => setAbierto(true)}
              style={{ alignSelf: 'center', paddingVertical: espacio.lg }}
            >
              <Texto variante="enlace" color={texto.terciario}>
                No puedo escanear
              </Texto>
            </PressableScale>
          </View>
        )}
      </Card>

      <Sheet abierto={abierto} onCerrar={() => setAbierto(false)}>
        <Texto
          variante="tituloSheet"
          color={texto.principal}
          style={{ marginBottom: espacio.lg }}
        >
          Marcar el pago sin escanear
        </Texto>

        <Texto
          variante="cuerpoS"
          color={texto.secundario}
          style={{ marginBottom: espacio['4xl'], lineHeight: 21 }}
        >
          {`Vas a registrar que pagaste ${cobro.montoEtiqueta} a ` +
            `${solicitud.cuidador?.primerNombre ?? 'el cuidador'}. Hazlo sólo si ya ` +
            'le transferiste: él lo va a ver desde su teléfono.'}
        </Texto>

        <View style={{ gap: espacio.lg }}>
          <Button
            titulo={`Ya pagué ${cobro.montoEtiqueta}`}
            completo
            haptico="exito"
            cargando={pagar.isPending}
            onPress={() =>
              pagar.mutate({ via: 'boton' }, { onSuccess: () => setAbierto(false) })
            }
          />
          <Button
            titulo="Volver"
            variante="fantasma"
            completo
            onPress={() => setAbierto(false)}
          />
        </View>
      </Sheet>
    </>
  );
}

/** La línea que cuenta un pago ya hecho, para el detalle del servicio. */
export function LineaPagado({ solicitud }: { solicitud: Solicitud }) {
  const { cobro } = solicitud;
  if (!cobro.pagado) return null;

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: espacio.lg,
        backgroundColor: superficie.aviso,
        borderRadius: radio.lg,
        paddingVertical: espacio.xl,
        paddingHorizontal: espacio.xxl,
        marginTop: espacio.xxl,
      }}
    >
      <Icono nombre="paid" tamano={18} color={verde.texto} />
      <Texto variante="meta" color={texto.secundario} style={{ flex: 1, lineHeight: 17 }}>
        {`${cobro.viaEtiqueta} · ${cobro.montoEtiqueta}`}
        {cobro.pagadoEnEtiqueta ? ` · ${cobro.pagadoEnEtiqueta}` : ''}
      </Texto>
    </View>
  );
}

/** El aviso de que el cierre está esperando el pago, para el dueño. */
export function AvisoFaltaPagar() {
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: espacio.lg,
        backgroundColor: superficie.aviso,
        borderRadius: radio.lg,
        paddingVertical: espacio.xl,
        paddingHorizontal: espacio.xxl,
        marginTop: espacio.lg,
      }}
    >
      <Icono nombre="error_outline" tamano={18} color={intencion.destructivoTexto} />
      <Texto variante="meta" color={texto.secundario} style={{ flex: 1, lineHeight: 17 }}>
        Paga el paseo antes de cerrar el servicio.
      </Texto>
    </View>
  );
}

export default TarjetaCobro;
