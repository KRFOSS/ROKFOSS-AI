import { Api } from "../api.js"
import { OpenAIResponses } from "../protocols/openai-responses.js"
import { Provider } from "../provider.js"
import { retrying } from "../route/executor.js"
import { ProviderID } from "../schema/index.js"
import { statelessResponses } from "./open-responses-options.js"
import type { OpenAINativeOptionsInput } from "./openai-options.js"

/** Provider identity for the ROKFOSS AI gateway. */
export const id = ProviderID.make("rai")
/** Display name of this provider. */
export const displayName = "ROKFOSS AI"

/** Canonical gateway endpoint; a `baseURL` setting may name another path on the gateway itself. */
const baseURL = "https://project.krfoss.org/api/rai/v1"
/** The only host a key may travel to: the CDN rule and the API both live under this name (spec 5.9). */
const gatewayHost = "project.krfoss.org"

/**
 * Settings this provider takes: the connection settings and the Responses options every request sends, plus the
 * subscription owner forwarded as `X-RAI-Credential` and the earlier `providerOptions` name for `native`.
 */
export type RaiSettings = Provider.Settings<OpenAINativeOptionsInput> & {
  /** Subscription owner id forwarded to the gateway as `X-RAI-Credential`. */
  readonly credential?: string
  readonly providerOptions?: OpenAINativeOptionsInput
}

const CREDENTIAL_HEADER = "X-RAI-Credential"

/** Parses without throwing: an unparseable base URL is a rejection, not a crash. */
const parseURL = (value: string) => {
  try {
    return new URL(value)
  } catch {
    return undefined
  }
}

/**
 * Spec 5.9 (security): a key must never leave for a host other than the gateway, so a configured base URL is accepted
 * only when it is `https` on `project.krfoss.org` and names no other port. Anything else is `undefined`, which lets the
 * caller fall back to the canonical endpoint instead of sending credentials somewhere unintended.
 */
export function safeBaseURL(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  if (trimmed === "") return undefined
  const url = parseURL(trimmed)
  if (url === undefined) return undefined
  if (url.protocol !== "https:") return undefined
  if (url.hostname !== gatewayHost) return undefined
  // A non-default port is a different service on the same name, so the key is not sent to it either.
  if (url.port !== "") return undefined
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "")
}

/**
 * Spec 5.8: a request is served statelessly, so no caller option may turn server-side storage on. Applied to the body
 * the transport actually serializes, which is the only place a caller cannot reach past.
 */
const statelessBody = <Body>(body: Body): Body =>
  (typeof body === "object" && body !== null && !Array.isArray(body) ? { ...body, store: false } : body) as Body

/**
 * The gateway sits behind a CDN rule that answers `403` with an HTML page to every other user agent, so this header is
 * not cosmetic: it must contain `ROKFOSS` (case-sensitive) or each request is rejected before it reaches the API.
 */
export const userAgent = "ROKFOSS-CLI/v0.1 (opencode-rai)"

/** Caller headers merge over the credential header, so an explicit `X-RAI-Credential` still wins. */
const resolveHeaders = (given: Readonly<Record<string, string>> | undefined, credential: string | undefined) => {
  const headers: Record<string, string> = { ...given }
  const explicit = Object.keys(headers).some((name) => name.toLowerCase() === CREDENTIAL_HEADER.toLowerCase())
  // A blank owner id is not a credential; sending an empty header makes gateways reject the request.
  if (!explicit && credential?.trim()) headers[CREDENTIAL_HEADER] = credential
  // A caller that names its own user agent keeps it; anything else would turn every request into a 403.
  if (!Object.keys(headers).some((name) => name.toLowerCase() === "user-agent")) headers["User-Agent"] = userAgent
  return headers
}

/**
 * The gateway speaks OpenAI Responses over HTTP only, so this API reuses that protocol and its SSE transport instead
 * of OpenAI's WebSocket channel transport. It also owns the two deployment rules the gateway imposes: requests are
 * stateless (spec 5.8) and throttles are retried there (spec 5.9).
 */
const transport: typeof OpenAIResponses.httpTransport = {
  ...OpenAIResponses.httpTransport,
  // `http.body` overlays the compiled body inside the transport, so pinning only what the protocol produced would
  // leave that path open: both are forced here, immediately before the JSON is serialized.
  prepare: (input) =>
    OpenAIResponses.httpTransport.prepare({
      ...input,
      body: statelessBody(input.body),
      request:
        input.request.http?.body === undefined
          ? input.request
          : { ...input.request, http: { ...input.request.http, body: statelessBody(input.request.http.body) } },
    }),
  // Only this API retries. The HTTP transport sends through `Send.execute(runtime.http.execute, ...)`, applying its
  // timeout/TLS layer around whatever executor it is given, so wrapping `runtime.http` here puts the retry loop
  // inside that layer: each attempt is classified by the executor (status, body, code, Retry-After) before the
  // loop decides, and a successful response's stream is never consumed twice.
  execute: (prepared, request, runtime, options) =>
    OpenAIResponses.httpTransport.execute(prepared, request, { http: retrying(runtime.http) }, options),
}

/** Responses over plain HTTP/SSE for the gateway, with the stateless defaults every request starts from. */
const responses = Api.http({
  name: "responses",
  kind: "language",
  protocol: OpenAIResponses.protocol,
  path: OpenAIResponses.PATH,
  transport,
})

/**
 * The ROKFOSS AI provider. `statelessResponses` is the base options layer (spec 5.8: `store: false` plus the
 * encrypted-reasoning include), so a caller's own `include` still wins over it while `store` is pinned off again by
 * the transport after every merge. A rejected `baseURL` falls back to the canonical endpoint: the key is only ever
 * sent to the gateway (spec 5.9).
 */
export const rai = ({ credential, baseURL: requested, body, headers, ...settings }: RaiSettings = {}) =>
  Provider.make({
    id: "rai",
    baseURL: safeBaseURL(requested) ?? baseURL,
    auth: Provider.apiKey("RAI_API_KEY"),
    apis: {
      language: responses.with<OpenAINativeOptionsInput>({ options: statelessResponses }),
    },
  })({
    ...settings,
    baseURL: safeBaseURL(requested) ?? baseURL,
    headers: resolveHeaders(headers, credential),
    // A settings `body` is an overlay on the request body, so it is pinned here too (spec 5.8).
    body: body === undefined ? undefined : statelessBody(body),
  })

export type Settings = Provider.SettingsOf<typeof rai>

export const model = Provider.entrypoint(rai)

export * as RAI from "./rai.js"
