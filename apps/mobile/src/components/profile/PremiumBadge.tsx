import React, { useEffect, useState } from 'react'
import { Animated, Easing, View } from 'react-native'
import { makeStyles } from '../../theme'
import { Text } from '../../ui'
import { useNativeDriver, useReducedMotion } from '../../ui/motion'

// Mismo ritmo que la web: la franja descansa 2,4 s y cruza en 1,6 s (ciclo de 4 s)
const REST = 2400
const SWEEP = 1600

/** Insignia de Premium de un perfil: bloque dorado con borde y una franja de brillo que la cruza, como en la web. */
export function PremiumBadge() {
  const styles = useStyles()
  const reduce = useReducedMotion()
  const [width, setWidth] = useState(0)
  const [progress] = useState(() => new Animated.Value(0))

  useEffect(() => {
    if (reduce || width === 0) return
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(REST),
        Animated.timing(progress, {
          toValue: 1,
          duration: SWEEP,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver,
        }),
        Animated.timing(progress, { toValue: 0, duration: 0, useNativeDriver }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [progress, reduce, width])

  const stripe = width * 0.4
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-stripe * 1.5, width + stripe] })

  return (
    <View style={styles.badge} accessibilityLabel="Premium" onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      <Text variant="label" style={styles.text}>
        ✦ premium/
      </Text>
      {!reduce && width > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[styles.shine, { width: stripe, transform: [{ translateX }, { skewX: '-20deg' }] }]}
        />
      )}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  badge: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    paddingHorizontal: t.space[2],
    borderWidth: 1,
    borderColor: t.colors.premiumLine,
    backgroundColor: t.colors.premium,
  },
  text: { color: t.colors.onPremium },
  // Sin librería de gradientes: una franja blanca translúcida inclinada hace de brillo
  shine: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    left: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
}))
