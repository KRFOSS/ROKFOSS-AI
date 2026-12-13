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
      : { scripts: 0, subagents: 0, shells: 0 },
  )
  const scripts = createMemo(() => {
    const count = counts().scripts
    return count ? t(count === 1 ? "{{count}} script" : "{{count}} scripts", { count }) : undefined
  })
  const subagents = createMemo(() => {
    const count = counts().subagents
    return count ? t(count === 1 ? "{{count}} subagent" : "{{count}} subagents", { count }) : undefined
  })
  const shells = createMemo(() => {
    const count = counts().shells
    return count ? t(count === 1 ? "{{count}} shell" : "{{count}} shells", { count }) : undefined
  })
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
    if (!props.sessionID) return []
    const session = props.context.data.session.get(props.sessionID)
    if (!session) return []
    const usage = contextUsage(
      props.context.data.session.message.list(props.sessionID),
      props.context.data.location.model.list(session.location),
      session.revert?.messageID,
    )
    const cost = props.context.data.session.cost(props.sessionID)
    return [
      usage ? formatContextUsage(usage.tokens, usage.percent) : undefined,
      cost > 0 ? money.format(cost) : undefined,
    ].filter((item): item is string => Boolean(item))
  })
  const roomLabel = () => (room() ? t("Room {{room}} · recording", { room: room() ?? "" }) : undefined)
  const localToolsText = () => {
    const value = localTools()
    if (!value) return undefined
    return value.hint ? `${value.label} (${value.hint})` : value.label
  }
  // Every piece of the details row, in order, for measuring and for deciding whether the row shows at all.
  const details = createMemo(() =>
    [roomLabel(), localToolsText(), ...status()].filter((item): item is string => Boolean(item)),
  )
  const live = createMemo(() => [scripts(), subagents(), shells()].filter((item): item is string => Boolean(item)))
  const goal = createGoal(props.context, () => props.sessionID)
  // Prompt hints read as disabled while the session does not own input, e.g. while a side panel is focused.
  const interactive = useInteractivity()
  const shortcut = (id: string) => props.context.keymap.shortcuts(id)[0]
  const layout = createMemo(() => {
    const hints = props.hints !== false
    const command = hints ? shortcut("command.palette.show") : undefined
    if (details().length === 0) return { usage: false, shortcuts: hints && dimensions().width >= 44 }
    return promptFooterLayout({
      width: Math.max(0, dimensions().width - 8),
      usage: details(),
      shortcuts: command ? [`${command} ${t("commands")}`] : [],
    })
  })

  return (
    <Switch>
      <Match when={props.mode === "normal"}>
        <Switch>
          <Match when={goal() || live().length > 0 || details().length > 0}>
            <box flexDirection="row" flexShrink={props.showDetails && layout().usage ? 0 : 1} minWidth={0}>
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
              <Show when={props.showDetails && layout().usage && details().length > 0}>
                <Show when={roomLabel()}>
                  {(value) => (
                    <text fg={props.context.theme.text.muted} wrapMode="none" flexShrink={0}>
                      <Show when={live().length > 0 || goal()}> · </Show>
                      {value()}
                    </text>
                  )}
                </Show>
                <Show when={localTools()}>
                  {(value) => (
                    <box flexShrink={0} onMouseUp={() => props.context.keymap.dispatch("session.local_tools.toggle")}>
                      <text fg={props.context.theme.text.muted} wrapMode="none">
                        <Show when={live().length > 0 || goal() || roomLabel()}> · </Show>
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
                <Show when={status().length > 0}>
                  <text fg={props.context.theme.text.muted} wrapMode="none" flexShrink={0}>
                    <Show when={live().length > 0 || goal() || roomLabel() || localTools()}> · </Show>
                    {status().join(" · ")}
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

function promptFooterLayout(input: { width: number; usage: string[]; shortcuts: string[] }) {
  const usage = input.usage.join(" · ")
  const shortcuts = input.shortcuts.join(" · ")
  const available = Math.max(0, input.width - Math.min(28, Math.floor(input.width / 2)))
  if (usage && shortcuts && stringWidth(`${usage} · ${shortcuts}`) <= available) {
    return { usage: true, shortcuts: true }
  }
  if (usage && stringWidth(usage) <= available) return { usage: true, shortcuts: false }
  if (!usage && shortcuts && stringWidth(shortcuts) <= available) return { usage: false, shortcuts: true }
  return { usage: false, shortcuts: false }
}

