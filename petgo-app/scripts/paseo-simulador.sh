#!/bin/bash
#
# Hace que el simulador camine, para ver el recorrido del paseo en vivo.
#
# `simctl location start` interpola entre los puntos que se le dan, así que el
# movimiento es continuo y no una serie de saltos. Eso importa: con saltos, el
# filtro de la app los tomaría como lecturas sueltas y la línea saldría a
# trozos.
#
#   npm run simulador:paseo              → paseo real, 1,4 m/s, unos 12 min
#   npm run simulador:paseo -- 4         → la misma vuelta en unos 4 min
#   npm run simulador:paseo -- 1.4 -17.383,-66.175   → arrancando en otro punto
#
# **El paseo tiene que estar EN CURSO antes de lanzar esto.** El cuidador
# comparte su ubicación sólo entre que el código del dueño abre `proceso` y que
# registra la devolución — ni antes, que todavía no tiene al perro, ni después,
# que el paseo acabó. Con el servicio en cualquier otro estado el simulador se
# moverá y no se verá nada, y parecerá que la función no funciona.
#
# Y la app del cuidador tiene que quedarse **en primer plano** en el simulador:
# en Expo Go no hay ubicación en segundo plano, en ninguna de las dos
# plataformas. Si se minimiza, la línea deja de crecer.
set -euo pipefail

VELOCIDAD="${1:-1.4}"
ORIGEN="${2:--17.3935,-66.157}"

if ! xcrun simctl list devices booted | grep -q '(Booted)'; then
  echo "No hay ningún simulador arrancado." >&2
  exit 1
fi

LAT="${ORIGEN%%,*}"
LNG="${ORIGEN##*,}"

# Una vuelta a la manzana: 300 m al este, 200 m al sur, 300 m al oeste y vuelta.
# Un kilómetro en total, que es un paseo de perro creíble.
#
# Los grados salen de la latitud del Cercado y no de una constante redonda: un
# grado de longitud mide 111.320 · cos(17,4°) ≈ 106.240 m aquí, así que usar el
# mismo paso para latitud y longitud daría una manzana rectangular en vez de
# cuadrada. 300 m son 0,00282° de longitud; 200 m, 0,00180° de latitud.
ESTE=$(echo "$LNG + 0.00282" | bc -l)
SUR=$(echo "$LAT - 0.00180" | bc -l)

printf 'Caminando a %s m/s desde %s\n' "$VELOCIDAD" "$ORIGEN"
printf '  una vuelta a la manzana, 1 km · '
# A 1,4 m/s son unos 12 min; la cuenta se hace aquí para no clavar el número.
printf '%.0f min aprox.\n\n' "$(echo "1000 / $VELOCIDAD / 60" | bc -l)"
printf 'Para pararlo:  xcrun simctl location booted clear\n\n'

# `--interval=2` emite una posición cada dos segundos. La app tiene su propio
# filtro de 10 m, así que a velocidad de paseo se queda con una cada ~7 s: el
# intervalo corto es para que la interpolación sea suave, no para subir más
# puntos.
# El `--` no es decoración: las coordenadas del Cercado empiezan por `-`, y sin
# él `simctl` las toma por opciones y falla con un mensaje sobre separadores
# decimales que no tiene nada que ver con lo que pasa.
xcrun simctl location booted start \
  --speed="$VELOCIDAD" \
  --interval=2 \
  -- \
  "$LAT,$LNG" \
  "$LAT,$ESTE" \
  "$SUR,$ESTE" \
  "$SUR,$LNG" \
  "$LAT,$LNG"
