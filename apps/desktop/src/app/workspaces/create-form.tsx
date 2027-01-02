import { useState } from 'react'

import { ProjectAppearancePicker } from '@/app/chat/sidebar/projects/project-appearance'
import { PageCard } from '@/app/redesign/page-section'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { DEFAULT_WORKSPACE_ICON, type WorkspaceListTarget } from './model'
import type { WorkspacesCopy } from './workspaces-copy'

export function CreateWorkspaceForm(props: {
  copy: WorkspacesCopy
  initialTarget: WorkspaceListTarget | null
  onCancel: () => void
  onCreate: (
    target: WorkspaceListTarget,
    name: string,
    goal: string,
    appearance: { color: null | string; icon: null | string }
  ) => Promise<void>
  targets: readonly WorkspaceListTarget[]
}) {
  const { copy } = props
  const [name, setName] = useState('')
  const [goal, setGoal] = useState('')
  const [color, setColor] = useState<null | string>(null)
  const [icon, setIcon] = useState<null | string>(null)
  const [targetKey, setTargetKey] = useState(() => props.initialTarget?.ownerKey ?? '')
  const [busy, setBusy] = useState(false)
  const target =
    props.targets.find(candidate => candidate.ownerKey === targetKey) ??
    props.targets.find(candidate => candidate.ownerKey === props.initialTarget?.ownerKey) ??
    props.targets[0] ??
    null

  return (
    <div className="workspaces-create">
      <h2 className="page-nav-title">{copy.createTitle}</h2>
      <PageCard as="section" className="workspaces-form-card">
        <form
          className="workspaces-form"
          onSubmit={e => {
            e.preventDefault()
            if (!target || !name.trim() || busy) {
              return
            }
            setBusy(true)
            void props.onCreate(target, name.trim(), goal, { color, icon }).finally(() => setBusy(false))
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
          <label className="workspaces-field">
            <span className="workspaces-field-label">{copy.deviceLabel}</span>
            <select
              aria-label={copy.deviceLabel}
              className="workspaces-select"
              onChange={event => setTargetKey(event.target.value)}
              value={target?.ownerKey ?? ''}
            >
              {props.targets.map(candidate => (
                <option key={candidate.ownerKey} value={candidate.ownerKey}>
                  {candidate.deviceLabel}
                </option>
              ))}
            </select>
          </label>
          <div className="workspaces-field">
            <span className="workspaces-field-label">{copy.appearance}</span>
            <ProjectAppearancePicker
              color={color}
              defaultIcon={{ label: copy.defaultIcon, name: DEFAULT_WORKSPACE_ICON }}
              icon={icon}
              noColorLabel={copy.noColor}
              onColor={setColor}
              onIcon={setIcon}
            />
          </div>
          <div className="workspaces-form-actions">
            <Button disabled={!target || !name.trim() || busy} type="submit">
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
