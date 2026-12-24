# A paid AI for the board's drafts

The app drafts minutes and packet summaries with the same free AI that [the Ask page](ask.md) uses. A board that wants better drafts can pay for Claude, an AI made by Anthropic, for those two jobs only. The community pays Cloudflare for what it uses, so nobody needs an account or a key anywhere else, and one setup covers everyone who opens the board room.

It is off until someone sets it up. Residents' questions, drafts of published answers and [suggestions for requests](requests.md#an-ais-suggestions) always use the free AI.

## What changes when it's on

- **Where the text goes.** The parts a person ticks, the list of who was there and the names of the board's projects go through Cloudflare to Anthropic. The page says so before anything is sent. With the free AI they stay with Cloudflare. Ask the board before you turn this on, because it's their meeting.
- **Every draft says which AI wrote it**, so two drafts can be compared.
- **Nothing else.** The same rules check the draft against the transcript, and a person still checks it and the board still approves it. A better AI makes fewer mistakes, not none.
- **If the paid AI turns a draft away**, the free one writes it and the page says so. That happens when the credit runs out, the month's limit is reached, or the AI declines. If it takes too long, the page asks the person to try again.

## What it costs

Claude Sonnet 5.6 is $2 for a million tokens it reads and $10 for a million it writes, thinking included (Cloudflare's price list, December 2026), and Cloudflare adds 5% when you buy credit. A token is about four letters, or three with the newest models. By that arithmetic an hour's meeting costs about 10 cents, and the longest one the app takes less than 30. These are estimates: the app writes the real counts to the Worker's log as `tokensRead` and `tokensWritten`, also for an answer it couldn't use.

## Set it up

In the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/ai/ai-gateway), under **AI**, **AI Gateway**:

1. **Make a gateway** for this alone, such as `board`. Keep its authentication on, which paid models need.
2. **Turn its logs off** (**Settings**, **Logs**). The app asks for no copy of each request anyway. Cloudflare still keeps a paid request's time, token counts and cost, without its text ([logging](https://developers.cloudflare.com/ai-gateway/observability/logging/)).
3. **Turn on zero data retention**, so Anthropic keeps no copy either ([how it works](https://developers.cloudflare.com/ai-gateway/features/unified-billing/#zero-data-retention-zdr)). It is a separate setting from the logs, and it works only for models marked "Zero data retention: Yes" in the [model list](https://developers.cloudflare.com/ai/models/). Claude Sonnet 5.6 is one.
4. **Set a monthly limit.** Under **Policies**, add one for everyone and all models with **Allow until capped**, an amount and a month, then **Publish changes**. For one board, $5 is plenty. The same form can add an alert, such as at half of it; say who gets the email under **Settings**, **Limits**, **Policy alert notifications**.
5. **Buy credit** (**Credits Available**, **Manage**). It takes a credit or debit card, not PayPal. Leave auto top-up off, so the credit is a limit too.

Then give the Worker both settings:

| Setting | What it does |
| --- | --- |
| `BOARD_AI_MODEL` | `anthropic/claude-sonnet-5.6`, or another Claude model from the list. |
| `BOARD_AI_GATEWAY` | The gateway's name, such as `board`. |

```jsonc
"vars": { "BOARD_AI_MODEL": "anthropic/claude-sonnet-5.6", "BOARD_AI_GATEWAY": "board" }
```

Try it with a made-up transcript first. The page where you tick the parts should name Claude, and so should the draft. If it doesn't, a setting is missing or the model isn't one the app can use. If the draft says the free AI wrote it, look for `turnedAway` in the Worker's log: `2045` is the spending limit. It holds a code or a kind of error and never the message, which can quote what was sent.

To stop, take either setting out.

## Good to know

- Only Claude works for now. Each company's models take a request in a form of their own, and the app speaks Anthropic's and Workers AI's.
- `BOARD_AI_MODEL` also takes a bigger model on Workers AI, such as one that starts with `@cf/`. It needs no gateway, and the text stays with Cloudflare.
- This hasn't been tried on a real account yet. The request follows Cloudflare's published examples, and the tests use a stand-in.
- The [public demo](demo.md) doesn't use it.
