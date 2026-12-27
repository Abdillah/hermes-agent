import { useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'

export interface WorkspacePickerAgent {
  id: string
  label: string
}

export interface WorkspacePickerItem {
  agent: WorkspacePickerAgent
  id: string
  label: string
}

/** Agents with at least one offerable item, in first-seen order. */
function pickerAgents(items: readonly WorkspacePickerItem[]): WorkspacePickerAgent[] {
  const agents = new Map<string, WorkspacePickerAgent>()

  for (const item of items) {
    if (!agents.has(item.agent.id)) {
      agents.set(item.agent.id, item.agent)
    }
  }

  return [...agents.values()]
}

interface AddMemberDialogProps {
  addLabel: string
  agentFieldLabel: string
  cancelLabel: string
  itemFieldLabel: string
  items: readonly WorkspacePickerItem[]
  onAdd: (id: string) => void
  onClose: () => void
  title: string
}

/** Add a chat or room to a workspace: filter by Agent first, then pick the filtered item. */
export function AddMemberDialog(props: AddMemberDialogProps) {
  const agents = pickerAgents(props.items)
  const [agentId, setAgentId] = useState(() => agents[0]?.id ?? '')
  const [itemId, setItemId] = useState(() => props.items.find(item => item.agent.id === agents[0]?.id)?.id ?? '')
  const visibleItems = props.items.filter(item => item.agent.id === agentId)
  const chooseAgent = (nextId: string) => {
    setAgentId(nextId)
    setItemId(props.items.find(item => item.agent.id === nextId)?.id ?? '')
  }

  return (
    <Dialog
      onOpenChange={next => {
        if (!next) {
          props.onClose()
        }
      }}
      open
    >
      <DialogContent bodyClassName="gap-4" className="max-w-md">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription className="sr-only">{props.title}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <label className="workspaces-field">
            <span className="workspaces-field-label">{props.agentFieldLabel}</span>
            <select
              aria-label={props.agentFieldLabel}
              className="workspaces-select"
              onChange={event => chooseAgent(event.target.value)}
              value={agentId}
            >
              {agents.map(agent => (
                <option key={agent.id} value={agent.id}>
                  {agent.label}
                </option>
              ))}
            </select>
          </label>
          <label className="workspaces-field">
            <span className="workspaces-field-label">{props.itemFieldLabel}</span>
            <select
              aria-label={props.itemFieldLabel}
              className="workspaces-select"
              onChange={event => setItemId(event.target.value)}
              value={itemId}
            >
              {visibleItems.map(item => (
                <option key={`${item.agent.id}:${item.id}`} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <DialogFooter>
          <Button onClick={props.onClose} type="button" variant="ghost">
            {props.cancelLabel}
          </Button>
          <Button
            disabled={!itemId}
            onClick={() => {
              props.onAdd(itemId)
              props.onClose()
            }}
            type="button"
          >
            {props.addLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
