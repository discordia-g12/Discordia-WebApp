import React from 'react'
import { Pressable, View } from 'react-native'
import { BANNED_WORD_MAX_LENGTH, BANNED_WORDS_MAX, type BannedWordsAdminState } from '@discordia/core'
import { makeStyles } from '../../../theme'
import { ActionLink, BlockButton, EmptyState, Skeleton, Text, UnderlineInput } from '../../../ui'
import { Feedback, SettingsCell } from '../SettingsScreen'

/** Con más palabras que estas se ofrece el buscador (con pocas, se ven todas de un vistazo). */
const SEARCH_FROM = 8

/**
 * PALABRAS: la lista de palabras y frases prohibidas del servidor, como las "palabras clave" del filtro
 * automático de Discord: se agregan escribiendo y se quitan con la × de su etiqueta. Los mensajes que las
 * contienen no se publican y el autor ve el motivo (Chat Engine + Server-Roles). Rige para los mensajes que
 * se envíen desde que se guarda el cambio. Sin permiso, un vacío que lo explica.
 */
export function BannedWordsSection({ words: w }: { words: BannedWordsAdminState }) {
  const styles = useStyles()
  const busy = w.addMutation.isPending || w.removeMutation.isPending
  const counter = w.wordsQuery.isSuccess ? ` — ${w.words.length} / ${BANNED_WORDS_MAX}` : ''

  return (
    <SettingsCell title={`Palabras bloqueadas${counter}`}>
      <Text variant="meta" tone="muted">
        / Los mensajes con alguna de estas palabras o frases no se publican, y quien los escribe ve el motivo. No distingue mayúsculas ni acentos.
      </Text>

      {w.wordsQuery.isLoading ? (
        <Skeleton lines={3} label="Cargando palabras bloqueadas" />
      ) : w.isForbidden ? (
        <EmptyState title="no podés ver la lista" hint='hace falta el permiso "Gestionar mensajes" o "Gestionar servidor"' />
      ) : w.wordsQuery.isError ? (
        <View style={styles.links}>
          <Feedback tone="error">No se pudo cargar la lista.</Feedback>
          <ActionLink onPress={() => w.wordsQuery.refetch()}>reintentar</ActionLink>
        </View>
      ) : (
        <>
          <UnderlineInput
            label="agregar palabra o frase"
            value={w.draft}
            onChangeText={w.setDraft}
            maxLength={BANNED_WORD_MAX_LENGTH}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => {
              void w.handleAdd()
            }}
            editable={!w.addMutation.isPending}
          />
          <View style={styles.addRow}>
            <BlockButton onPress={() => void w.handleAdd()} loading={w.addMutation.isPending} disabled={!w.draft.trim() || busy}>
              Agregar
            </BlockButton>
          </View>
          {w.error && <Feedback tone="error">{w.error}</Feedback>}

          {w.words.length === 0 ? (
            <EmptyState title="no hay palabras bloqueadas" hint="las que agregues aparecen acá" />
          ) : (
            <>
              {w.words.length >= SEARCH_FROM && <UnderlineInput label="buscar" value={w.search} onChangeText={w.setSearch} autoCapitalize="none" />}
              {w.filteredWords.length === 0 ? (
                <EmptyState title="sin resultados" hint="ninguna palabra de la lista coincide" />
              ) : (
                <View style={styles.chips} accessibilityLabel="Palabras bloqueadas">
                  {w.filteredWords.map(item => (
                    <View key={item.id} style={styles.chip}>
                      <Text variant="meta">{item.word}</Text>
                      <Pressable onPress={() => void w.handleRemove(item)} disabled={busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Quitar ${item.word}`}>
                        <Text variant="meta">×</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </>
      )}
    </SettingsCell>
  )
}

const useStyles = makeStyles(t => ({
  addRow: { flexDirection: 'row' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] },
  chip: { flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingHorizontal: t.space[2], paddingVertical: t.space[1], borderWidth: t.lines.hairline, borderColor: t.colors.line },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.space[5], rowGap: t.space[2] },
}))
