import { useStore } from '@nanostores/react'
import { useMemo, useRef, useState } from 'react'

import { drawableProjectIcon, ProjectAppearancePicker } from '@/app/chat/sidebar/projects/project-appearance'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSearch,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { $panesFlipped } from '@/store/layout'

import { DEFAULT_WORKSPACE_ICON, type WorkspaceAppearancePatch, type WorkspaceEntry } from './model'
import { type WorkspacesCopy } from './workspaces-copy'

const SEARCH_THRESHOLD = 6

interface WorkspaceSwitcherProps {
  copy: WorkspacesCopy
  entries: readonly WorkspaceEntry[]
  loading: boolean
  onAppearance: (entry: WorkspaceEntry, patch: WorkspaceAppearancePatch) => void | Promise<void>
  onNew: () => void
  onSelect: (entry: WorkspaceEntry) => void
  selected: WorkspaceEntry | null
}

function WorkspaceIcon({ workspace }: { workspace: WorkspaceEntry['workspace'] | undefined }) {
  const name = drawableProjectIcon(workspace?.icon) ?? DEFAULT_WORKSPACE_ICON
  const style = workspace?.color ? { color: workspace.color } : undefined

  return <Codicon aria-hidden name={name} size="0.875rem" style={style} />
}

/** Workspace switcher (existing dropdown mechanism, like ConnectionSwitcher): every device's
 *  workspaces in one complete radio list, grouped by device, with search when long and
 *  "New workspace" at the foot. Beside it, the selected workspace's kebab menu opens its
 *  appearance picker (color + icon), matching a project folder's menu. */
export function WorkspaceSwitcher({
  copy,
  entries,
  loading,
  onAppearance,
  onNew,
  onSelect,
  selected
}: WorkspaceSwitcherProps) {
  const [open, setOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [query, setQuery] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const panesFlipped = useStore($panesFlipped)
  const searchable = entries.length >= SEARCH_THRESHOLD
  const normalizedQuery = query.trim().toLowerCase()

  const groups = useMemo(() => {
    const byOwner = new Map<string, { key: string; label: string; entries: WorkspaceEntry[] }>()
    for (const entry of entries) {
      const haystack = `${entry.workspace.name} ${entry.authority.deviceLabel}`.toLowerCase()
      if (normalizedQuery && !haystack.includes(normalizedQuery)) {
        continue
      }
      const group = byOwner.get(entry.authority.ownerKey)
      if (group) {
        group.entries.push(entry)
      } else {
        byOwner.set(entry.authority.ownerKey, {
          key: entry.authority.ownerKey,
          label: entry.authority.deviceLabel,
          entries: [entry]
        })
      }
    }
    return [...byOwner.values()]
  }, [entries, normalizedQuery])

  const choose = (key: string) => {
    const entry = entries.find(candidate => candidate.key === key)
    if (entry) {
      setOpen(false)
      setAppearanceOpen(false)
      onSelect(entry)
    }
  }

  const triggerLabel = selected ? `${copy.title}: ${selected.workspace.name}` : copy.title
  const appearanceTrigger = (
    <DropdownMenuTrigger asChild>
      <Button
        aria-label={copy.actions}
        className="h-9 w-8 shrink-0 rounded-[var(--portal-radius-control)] text-(--portal-text-tertiary) hover:bg-(--portal-sidebar-hover)"
        size="icon-sm"
        type="button"
        variant="ghost"
      >
        <Codicon name="kebab-vertical" size="0.75rem" />
      </Button>
    </DropdownMenuTrigger>
  )

  return (
    <Popover onOpenChange={setAppearanceOpen} open={appearanceOpen}>
      <div className="flex min-w-0 items-center gap-1">
        <DropdownMenu
          onOpenChange={next => {
            setOpen(next)
            if (!next) {
              setQuery('')
            }
          }}
          open={open}
        >
          <DropdownMenuTrigger asChild>
            <Button
              aria-busy={loading || undefined}
              aria-label={triggerLabel}
              className="h-9 min-w-0 flex-1 justify-start gap-2 rounded-[var(--portal-radius-control)] px-2.5 text-[length:var(--portal-type-ui-size)] font-medium text-(--portal-text-primary) hover:bg-(--portal-sidebar-hover)"
              size="sm"
              type="button"
              variant="ghost"
            >
              <WorkspaceIcon workspace={selected?.workspace} />
              <span className="min-w-0 truncate">{selected?.workspace.name ?? (loading ? '…' : copy.title)}</span>
              {selected && (
                <span className="min-w-0 truncate text-[length:var(--portal-type-meta-size)] font-normal text-(--portal-text-tertiary)">
                  {selected.authority.deviceLabel}
                </span>
              )}
              <Codicon
                aria-hidden
                className="ms-auto shrink-0 text-(--portal-text-tertiary)"
                name="chevron-down"
                size="0.75rem"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className={
              searchable ? 'min-w-[13rem] max-w-[20rem] w-64 overflow-hidden p-0' : 'min-w-[13rem] max-w-[20rem]'
            }
            collisionPadding={8}
            side="bottom"
          >
            {searchable && (
              <>
                <DropdownMenuSearch
                  aria-label={copy.searchPlaceholder}
                  onValueChange={setQuery}
                  placeholder={copy.searchPlaceholder}
                  value={query}
                />
                <DropdownMenuSeparator className="m-0" />
              </>
            )}
            <div className={searchable ? 'max-h-[min(18rem,50vh)] overflow-y-auto' : undefined} ref={listRef}>
              <DropdownMenuRadioGroup onValueChange={choose} value={selected?.key ?? ''}>
                {groups.map(group => (
                  <DropdownMenuGroup key={group.key}>
                    <DropdownMenuLabel className="[font-family:var(--portal-font-body)] text-[length:var(--portal-type-caption-size)] uppercase tracking-[var(--portal-tracking-caption)] text-(--portal-text-tertiary)">
                      {group.label}
                    </DropdownMenuLabel>
                    {group.entries.map(entry => (
                      <DropdownMenuRadioItem
                        aria-label={entry.workspace.name}
                        className="gap-2"
                        key={entry.key}
                        textValue={`${entry.workspace.name} ${entry.authority.deviceLabel}`}
                        value={entry.key}
                      >
                        <WorkspaceIcon workspace={entry.workspace} />
                        <span className="min-w-0 truncate">{entry.workspace.name}</span>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuGroup>
                ))}
              </DropdownMenuRadioGroup>
            </div>
            <DropdownMenuSeparator className="m-0" />
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => {
                setOpen(false)
                onNew()
              }}
            >
              <Codicon aria-hidden name="add" size="0.875rem" />
              {copy.createTitle}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {selected && (
          <DropdownMenu>
            <PopoverAnchor asChild>{appearanceTrigger}</PopoverAnchor>
            <DropdownMenuContent
              align="end"
              className="w-48"
              onCloseAutoFocus={event => event.preventDefault()}
              sideOffset={6}
            >
              <DropdownMenuItem onSelect={() => setAppearanceOpen(true)}>
                <Codicon name="symbol-color" size="0.875rem" />
                <span>{copy.appearance}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {selected && (
        <PopoverContent
          align="start"
          className="w-auto p-2"
          onClick={event => event.stopPropagation()}
          side={panesFlipped ? 'left' : 'right'}
          sideOffset={6}
        >
          <ProjectAppearancePicker
            color={selected.workspace.color ?? null}
            defaultIcon={{ label: copy.defaultIcon, name: DEFAULT_WORKSPACE_ICON }}
            icon={selected.workspace.icon ?? null}
            noColorLabel={copy.noColor}
            onColor={color => void onAppearance(selected, { color })}
            onIcon={icon => void onAppearance(selected, { icon })}
          />
        </PopoverContent>
      )}
    </Popover>
  )
}
