import React from 'react'
import { View } from 'react-native'
import { makeStyles } from '../../theme'
import { Text } from '../../ui'

/** Insignia de Premium de un perfil: bloque dorado con borde, como en la web (sin el brillo animado). */
export function PremiumBadge() {
  const styles = useStyles()
  return (
    <View style={styles.badge} accessibilityLabel="Premium">
      <Text variant="label" style={styles.text}>
        ✦ premium/
      </Text>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: t.space[2],
    borderWidth: 1,
    borderColor: t.colors.premiumLine,
    backgroundColor: t.colors.premium,
  },
  text: { color: t.colors.onPremium },
}))
