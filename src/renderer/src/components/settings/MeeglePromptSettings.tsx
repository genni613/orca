import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { translate as t } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { DEFAULT_MEEGLE_PROMPT, meeglePrompt } from '../meegle-prompt'

export function MeeglePromptSettings() {
  const saved = useAppStore((s) => meeglePrompt(s.settings?.meegleHandoffPrompt))
  const update = useAppStore((s) => s.updateSettingsOrThrow)
  const [edit, setEdit] = useState<string>()
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const value = edit ?? saved
  const saving = state === 'saving'
  const title = t('meegle.prompt', 'Default Bot handoff prompt')

  async function save(next: string) {
    setState('saving')
    try {
      await update({ meegleHandoffPrompt: next === DEFAULT_MEEGLE_PROMPT ? '' : next })
      setEdit(undefined)
      setState('saved')
    } catch {
      setState('error')
    }
  }

  return (
    <li className="space-y-2 py-3">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-muted-foreground">
        {t(
          'meegle.promptHint',
          'Applies to new drafts in all spaces. Requirement details, your schedule and PRD links are appended automatically.'
        )}
      </p>
      <Textarea
        aria-label={title}
        rows={4}
        maxLength={4000}
        value={value}
        disabled={saving}
        onChange={(event) => {
          setEdit(event.target.value)
          setState('idle')
        }}
      />
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          size="sm"
          disabled={saving || !value.trim() || saved === value.trim()}
          onClick={() => void save(value.trim())}
        >
          {t('meegle.promptSave', 'Save prompt')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={saving || (saved === DEFAULT_MEEGLE_PROMPT && value === saved)}
          onClick={() => void save(DEFAULT_MEEGLE_PROMPT)}
        >
          {t('meegle.promptReset', 'Restore default')}
        </Button>
        {state === 'saved' && (
          <span role="status" className="text-xs text-muted-foreground">
            {t('meegle.promptSaved', 'Saved')}
          </span>
        )}
        {state === 'error' && (
          <span role="alert" className="text-xs text-destructive">
            {t('meegle.promptError', 'Could not save. Try again.')}
          </span>
        )}
      </div>
    </li>
  )
}
