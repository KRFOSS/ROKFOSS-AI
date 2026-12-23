import { Plugin } from "@opencode/plugin/tui"
import { createMemo, createSignal, Match, Show, Switch } from "solid-js"
import { contextUsage, formatContextUsage } from "../../util/session"
import { useTerminalDimensions } from "../../util/terminal-dimensions"
import { TextAttributes } from "@opentui/core"
import { useInteractivity } from "../../context/interactivity"
import { stringWidth } from "../../util/string-width"
import { t } from "../../i18n"
import { createGoal, GoalStatus } from "./goal"
import { boundRoomTitle } from "../../component/rooms-nav"
import { localToolsDisabled } from "../../util/local-tools"
import { busyCounts, busyTab } from "../../routes/session/composer/tabs"
import { useConfig } from "../../config"

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

export function PromptFooter(props: {
  context: Plugin.Context
  sessionID?: string
  mode: "normal" | "shell"
  showDetails: boolean
  hints?: boolean
}) {
  const dimensions = useTerminalDimensions()
  const [liveHovered, setLiveHovered] = createSignal(false)
  const counts = createMemo(() =>
    props.sessionID
      ? busyCounts({ data: props.context.data, sessionID: props.sessionID, location: props.context.location })
      : { scripts: 0, images: 0, videos: 0, subagents: 0, shells: 0 },
  )
  const scripts = createMemo(() => label(counts().scripts, "{{count}} script", "{{count}} scripts"))
  const images = createMemo(() => label(counts().images, "{{count}} image", "{{count}} images"))
  const videos = createMemo(() => label(counts().videos, "{{count}} video", "{{count}} videos"))
  const subagents = createMemo(() => label(counts().subagents, "{{count}} subagent", "{{count}} subagents"))
  const shells = createMemo(() => label(counts().shells, "{{count}} shell", "{{count}} shells"))
  const room = createMemo(() => boundRoomTitle(props.sessionID))
  // A room-bound session always says whether its local tools are on, with the key that flips them; another session
  // only says so when they are off. A leader chord reads as "first key, then the next" so nobody holds ctrl through it.
  const localTools = createMemo(() => {
    if (!props.sessionID) return undefined
    const session = props.context.data.session.get(props.sessionID)
    if (!session) return undefined
    const off = localToolsDisabled(session.permissions)
    if (!off && !room()) return undefined
    const key = props.context.keymap.shortcuts("session.local_tools.toggle")[0]
    const [first, ...rest] = key ? key.split(" ") : []
    const hint = !key ? undefined : rest.length ? t("{{first}}, then {{next}}", { first, next: rest.join(" ") }) : key
    return { off, label: off ? t("Local tools off") : t("Local tools on"), hint }
  })
  const status = createMemo(() => {
    if (!props.sessionID) return { core: [] as string[], extras: [] as string[] }
    const session = props.context.data.session.get(props.sessionID)
    if (!session) return { core: [] as string[], extras: [] as string[] }
    const usage = contextUsage(
      props.context.data.session.message.list(props.sessionID),
      props.context.data.location.model.list(session.location),
      session.revert?.messageID,
    )
    const totalCost = props.context.data.session.cost(props.sessionID)
    const subagentCost = session.parentID ? 0 : Math.max(0, totalCost - (session.cost ?? 0))
    const core = [
      usage ? formatContextUsage(usage.tokens, usage.percent) : undefined,
      totalCost > 0 ? money.format(totalCost) : undefined,
    ].filter((item): item is string => Boolean(item))
    const extras = [
      usage?.cacheHitPercent !== undefined && !usage.coldStart
        ? t("{{percent}}% cache", { percent: usage.cacheHitPercent })
        : undefined,
      subagentCost > 0 ? t("{{cost}} sub", { cost: money.format(subagentCost) }) : undefined,
    ].filter((item): item is string => Boolean(item))
    return { core, extras }
  })
  const roomLabel = () => (room() ? t("Room {{room}} · recording", { room: room() ?? "" }) : undefined)
  const localToolsText = () => {
    const value = localTools()
    if (!value) return undefined
    return value.hint ? `${value.label} (${value.hint})` : value.label
  }
  // The fork's room / local-tools pieces are measured at the front of the status core (see `layout`): the
  // upstream layout sheds only extras, so they are never dropped individually. They are rendered separately
  // below because local tools needs its own color and click-to-toggle, not just its plain text.
  const forkDetails = createMemo(() =>
    [roomLabel(), localToolsText()].filter((item): item is string => Boolean(item)),
  )
  const live = createMemo(() =>
    [scripts(), images(), videos(), subagents(), shells()].filter((item): item is string => Boolean(item)),
  )
  const goal = createGoal(props.context, () => props.sessionID)
  // Prompt hints read as disabled while the session does not own input, e.g. while a side panel is focused.
  const interactive = useInteractivity()
  const shortcut = (id: string) => props.context.keymap.shortcuts(id)[0]
  const layout = createMemo(() => {
    const hints = props.hints !== false
    const command = hints ? shortcut("command.palette.show") : undefined
    const items = status()
    const fork = forkDetails()
    if (fork.length === 0 && items.core.length === 0 && items.extras.length === 0)
      return { usage: [] as string[], shortcuts: hints && dimensions().width >= 44 }
    return promptFooterLayout({
      width: Math.max(0, dimensions().width - 8),
      core: [...fork, ...items.core],
      extras: items.extras,
      shortcuts: command ? [`${command} ${t("commands")}`] : [],
    })
  })
  // Which pieces the layout kept: `usage` holds the fork pieces first, then the status core, then whichever
  // extras fit. The fork pieces render on their own below (local tools needs its color/click); the rest of
  // `usage` renders as the upstream status text.
  const roomVisible = createMemo(() => {
    const value = roomLabel()
    return value && layout().usage.includes(value) ? value : undefined
  })
  const localToolsVisible = createMemo(() => {
    const value = localTools()
    const text = localToolsText()
    return value && text && layout().usage.includes(text) ? value : undefined
  })
  const statusVisible = createMemo(() => layout().usage.filter((item) => !forkDetails().includes(item)))

  return (
    <Switch>
      <Match when={props.mode === "normal"}>
        <Switch>
          <Match
            when={
              goal() ||
              live().length > 0 ||
              status().core.length > 0 ||
              status().extras.length > 0 ||
              roomLabel() ||
              localTools()
            }
          >
            <box flexDirection="row" flexShrink={props.showDetails && layout().usage.length > 0 ? 0 : 1} minWidth={0}>
              <Show when={live().length > 0}>
                <box
                  flexShrink={0}
                  onMouseOver={() => setLiveHovered(true)}
                  onMouseOut={() => setLiveHovered(false)}
                  onMouseUp={() => props.context.keymap.dispatch("session.child.first", busyTab(counts()))}
                >
                  <text
                    fg={liveHovered() ? props.context.theme.text.base : props.context.theme.text.muted}
                    wrapMode="none"
                  >
                    <Show when={shortcut("session.child.first")}>
                      {(value) => <span style={{ fg: props.context.theme.text.base }}>{value()} </span>}
                    </Show>
                    {live().join(" · ")}
                  </text>
                </box>
              </Show>
              <Show when={props.sessionID && goal()}>
                <Show when={live().length > 0}>
                  <text fg={props.context.theme.text.muted} wrapMode="none" flexShrink={0}>
                    {" · "}
                  </text>
                </Show>
                <GoalStatus context={props.context} sessionID={props.sessionID ?? ""} goal={goal} />
              </Show>
              <Show when={props.showDetails && layout().usage.length > 0}>
                <Show when={roomVisible()}>
                  {(value) => (
                    <text fg={props.context.theme.text.muted} wrapMode="none" flexShrink={0}>
                      <Show when={live().length > 0 || goal()}> · </Show>
                      {value()}
                    </text>
                  )}
                </Show>
                <Show when={localToolsVisible()}>
                  {(value) => (
                    <box flexShrink={0} onMouseUp={() => props.context.keymap.dispatch("session.local_tools.toggle")}>
                      <text fg={props.context.theme.text.muted} wrapMode="none">
                        <Show when={live().length > 0 || goal() || roomVisible()}> · </Show>
                        <span
                          style={{
                            fg: value().off
                              ? props.context.theme.text.feedback.warning.base
                              : props.context.theme.text.feedback.success.base,
                          }}
                        >
                          {value().label}
                        </span>
                        <Show when={value().hint}>{(hint) => <> ({hint()})</>}</Show>
                      </text>
                    </box>
                  )}
                </Show>
                <Show when={statusVisible().length > 0}>
                  <text fg={props.context.theme.text.muted} wrapMode="none" flexShrink={0}>
                    <Show when={live().length > 0 || goal() || roomVisible() || localToolsVisible()}> · </Show>
                    {statusVisible().join(" · ")}
                  </text>
                </Show>
              </Show>
            </box>
          </Match>
          <Match when={props.showDetails && layout().shortcuts}>
            <text
              fg={interactive() ? props.context.theme.text.base : props.context.theme.text.action.primary.disabled}
              attributes={interactive() ? 0 : TextAttributes.DIM}
              flexShrink={0}
            >
              {shortcut("agent.cycle")}{" "}
              <span style={interactive() ? { fg: props.context.theme.text.muted } : {}}>{t("agents")}</span>
            </text>
          </Match>
        </Switch>
        <Show when={props.showDetails && layout().shortcuts}>
          <text
            fg={interactive() ? props.context.theme.text.base : props.context.theme.text.action.primary.disabled}
            attributes={interactive() ? 0 : TextAttributes.DIM}
            wrapMode="none"
            flexShrink={0}
          >
            {shortcut("command.palette.show")}{" "}
            <span style={interactive() ? { fg: props.context.theme.text.muted } : {}}>{t("commands")}</span>
          </text>
        </Show>
      </Match>
      <Match when={props.mode === "shell"}>
        <text fg={props.context.theme.text.base} flexShrink={0}>
          esc{" "}
          <span style={{ fg: props.context.theme.text.muted }}>
            {dimensions().width < 44 ? "shell" : "exit shell mode"}
          </span>
        </text>
      </Match>
    </Switch>
  )
}

export default Plugin.define({
  id: "opencode.prompt.footer",
  setup(context) {
    context.ui.slot({
      append: "prompt.footer",
      render: (props) => {
        const config = useConfig().data
        return (
          <PromptFooter
            context={context}
            sessionID={props.sessionID}
            mode={props.mode}
            showDetails={props.showDetails}
            hints={config.prompt?.hints}
          />
        )
      },
    })
  },
})

function promptFooterLayout(input: { width: number; core: string[]; extras: string[]; shortcuts: string[] }) {
  const shortcuts = input.shortcuts.join(" · ")
  const available = Math.max(0, input.width - Math.min(28, Math.floor(input.width / 2)))
  // Progressively shed lower-priority extras (subagent breakdown, cache %) before hiding core context & cost.
  const candidates: string[][] = []
  for (let keep = input.extras.length; keep >= 0; keep--) {
    const items = [...input.core, ...input.extras.slice(0, keep)]
    if (items.length > 0) candidates.push(items)
  }
  for (const items of candidates) {
    const text = items.join(" · ")
    if (shortcuts && stringWidth(`${text} · ${shortcuts}`) <= available) {
      return { usage: items, shortcuts: true }
    }
  }
  for (const items of candidates) {
    const text = items.join(" · ")
    if (stringWidth(text) <= available) return { usage: items, shortcuts: false }
  }
  if (shortcuts && stringWidth(shortcuts) <= available) return { usage: [], shortcuts: true }
  return { usage: [], shortcuts: false }
}

// Upstream takes a bare noun and pluralizes it with "s"; the fork passes the full template keys instead so
// each count stays a static, translatable string in the Korean dictionary.
function label(count: number, singular: string, plural: string) {
  return count ? t(count === 1 ? singular : plural, { count }) : undefined
}

