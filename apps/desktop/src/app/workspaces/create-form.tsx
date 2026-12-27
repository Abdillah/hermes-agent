import { useState } from 'react'

import { PageCard } from '@/app/redesign/page-section'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import type { WorkspacesCopy } from './workspaces-copy'

export function CreateWorkspaceForm(props: {
  copy: WorkspacesCopy
  onCancel: () => void
  onCreate: (name: string, goal: string) => Promise<void>
}) {
  const { copy } = props
  const [name, setName] = useState('')
  const [goal, setGoal] = useState('')
  const [busy, setBusy] = useState(false)

  return (
    <div className="workspaces-create">
      <h2 className="page-nav-title">{copy.createTitle}</h2>
      <PageCard as="section" className="workspaces-form-card">
        <form
          className="workspaces-form"
          onSubmit={e => {
            e.preventDefault()
            if (!name.trim() || busy) {
              return
            }
            setBusy(true)
            void props.onCreate(name.trim(), goal).finally(() => setBusy(false))
          }}
        >
          <label className="workspaces-field">
            <span className="workspaces-field-label">{copy.nameLabel}</span>
            <Input
              maxLength={25}
              onChange={e => setName(e.target.value)}
              placeholder={copy.namePlaceholder}
              value={name}
            />
          </label>
          <label className="workspaces-field">
            <span className="workspaces-field-label">{copy.goalLabel}</span>
            <Textarea
              maxLength={500}
              onChange={e => setGoal(e.target.value)}
              placeholder={copy.goalPlaceholder}
              rows={3}
              value={goal}
            />
          </label>
          <div className="workspaces-form-actions">
            <Button disabled={!name.trim() || busy} type="submit">
              {copy.create}
            </Button>
            <Button onClick={props.onCancel} type="button" variant="ghost">
              {copy.cancel}
            </Button>
          </div>
        </form>
      </PageCard>
    </div>
  )
}
