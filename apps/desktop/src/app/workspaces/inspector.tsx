import { useState } from 'react'

import { PageCard } from '@/app/redesign/page-section'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'

import type { WorkspaceEntry } from './model'
import type { WorkspacesCopy } from './workspaces-copy'

interface WorkspaceInspectorProps {
  copy: WorkspacesCopy
  entry: WorkspaceEntry
  onDelete: () => Promise<void>
  onSaveGoal: (goal: string) => Promise<void>
}

/** Workspace goal + details only (no member/item lists): the selected workspace's
 *  edits and device/owner metadata live in the right-hand inspector. */
export function WorkspaceInspector({ copy, entry, onDelete, onSaveGoal }: WorkspaceInspectorProps) {
  const { locale } = useI18n()
  const { workspace: ws } = entry
  const [goalDraft, setGoalDraft] = useState(ws.goal)
  const [editingGoal, setEditingGoal] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)

  const created = Number.isFinite(ws.created_at)
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(ws.created_at * 1000))
    : '—'

  return (
    <aside aria-label={copy.details} className="workspaces-inspector">
      <header className="workspaces-inspector-head">
        <h2 className="workspaces-inspector-title">{ws.name}</h2>
        <p className="workspaces-inspector-subtitle">{entry.authority.deviceLabel}</p>
      </header>

      <section className="workspaces-section">
        <div className="workspaces-section-head">
          <button className="workspaces-section-toggle" onClick={() => setEditingGoal(value => !value)} type="button">
            <Codicon
              aria-hidden
              className="workspaces-section-chevron"
              name={editingGoal ? 'chevron-down' : 'chevron-right'}
            />
            <span>{copy.goalLabel}</span>
          </button>
          <span className="workspaces-section-action">
            <Button
              aria-label={copy.goalLabel}
              onClick={() => setEditingGoal(value => !value)}
              size="icon-xs"
              type="button"
              variant="ghost"
            >
              <Codicon name="edit" />
            </Button>
          </span>
        </div>
        {editingGoal ? (
          <PageCard as="section" className="workspaces-card">
            <form
              className="workspaces-goal-form"
              onSubmit={e => {
                e.preventDefault()
                if (saving) {
                  return
                }
                setSaving(true)
                void onSaveGoal(goalDraft)
                  .then(() => setEditingGoal(false))
                  .finally(() => setSaving(false))
              }}
            >
              <Textarea
                maxLength={500}
                onChange={e => setGoalDraft(e.target.value)}
                placeholder={copy.goalPlaceholder}
                rows={4}
                value={goalDraft}
              />
              <div className="workspaces-form-actions">
                <Button disabled={saving} type="submit">
                  {copy.save}
                </Button>
                <Button
                  onClick={() => {
                    setEditingGoal(false)
                    setGoalDraft(ws.goal)
                  }}
                  type="button"
                  variant="ghost"
                >
                  {copy.cancel}
                </Button>
              </div>
            </form>
          </PageCard>
        ) : (
          <PageCard className="workspaces-card">
            <p className="workspaces-goal-text">{ws.goal || '—'}</p>
          </PageCard>
        )}
      </section>

      <section className="workspaces-section">
        <div className="workspaces-section-head">
          <span className="workspaces-section-toggle workspaces-section-static">{copy.details}</span>
        </div>
        <PageCard className="workspaces-card">
          <dl className="workspaces-details">
            <div className="workspaces-detail-row">
              <dt>{copy.deviceLabel}</dt>
              <dd>{entry.authority.deviceLabel}</dd>
            </div>
            <div className="workspaces-detail-row">
              <dt>{copy.createdLabel}</dt>
              <dd>{created}</dd>
            </div>
          </dl>
        </PageCard>
      </section>

      <div className="workspaces-danger">
        {confirmDelete ? (
          <Button onClick={() => void onDelete()} type="button" variant="destructiveOutline">
            {copy.deleteWorkspace}?
          </Button>
        ) : (
          <Button className="workspaces-delete" onClick={() => setConfirmDelete(true)} type="button" variant="ghost">
            {copy.deleteWorkspace}
          </Button>
        )}
      </div>
    </aside>
  )
}
