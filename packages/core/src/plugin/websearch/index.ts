import { WebSearchExa } from "./exa.js"
import { WebSearchFirecrawl } from "./firecrawl.js"
import { WebSearchParallel } from "./parallel.js"
import { WebSearchPerplexity } from "./perplexity.js"
import { WebSearchTavily } from "./tavily.js"
import { WebSearchRAI } from "./rai.js"
import { WebSearchTinyFish } from "./tinyfish.js"

export const WebSearchPlugins = [
  WebSearchExa.Plugin,
  WebSearchFirecrawl.Plugin,
  WebSearchParallel.Plugin,
  WebSearchPerplexity.Plugin,
  WebSearchTavily.Plugin,
  WebSearchTinyFish.Plugin,
  WebSearchRAI.Plugin,
] as const
