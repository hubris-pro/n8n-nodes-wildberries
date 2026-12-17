# n8n-nodes-wildberries

[n8n](https://n8n.io) community nodes for the [Wildberries](https://www.wildberries.ru) seller API. Answer feedbacks and questions, talk to buyers in the chat, read product cards, change prices and stocks, read FBS orders and the balance, and start workflows on new feedbacks, questions, chat messages and orders.

> Unofficial community node. Not affiliated with, endorsed by or sponsored by Wildberries.

The package contains two nodes:

- **Wildberries**: feedbacks, questions, buyer chat, products, prices, warehouses, stocks, FBS orders and balance. It can also be used as a tool by the AI Agent node.
- **Wildberries Trigger**: starts a workflow on a new feedback, question, chat message or FBS order. Wildberries sends no webhooks, so the trigger polls.

Russian version: [README.ru.md](README.ru.md)

## Installation

Go to *Settings → Community Nodes → Install*, enter `n8n-nodes-wildberries` and confirm.

## Credentials

1. In the seller account open *Profile → API integrations* ([seller.wildberries.ru/api-integrations](https://seller.wildberries.ru/api-integrations)) and click *Create token*, tab *For manual integration*.
2. Choose the token type:
   - **Personal**: for your own n8n (self-hosted or a server you rent). It has the full rate limits. WB asks you to accept that the token is not handed to third parties.
   - **Basic**: works too, but its limits are very low (see below): feedbacks and questions 5 requests per hour, the buyer chat 1 per hour.
   - **Test**: only for the sandbox.
3. Check the categories your workflows need: *Questions and Feedbacks*, *Buyers Chat*, *Content* (product cards), *Prices and Discounts*, *Marketplace* (warehouses, stocks, FBS orders), *Finance* (balance). Choose *Read and write* if the workflow answers feedbacks or changes prices and stocks.
4. Paste the token into a **Wildberries API** credential in n8n.

A token lives 180 days. The node reads the token itself (type, categories, read-only flag, expiry) and explains the problem before a request is sent: an expired token, a missing category, a read-only token for a write, a test token without the sandbox.

### Sandbox

Turn on **Sandbox** in the credential and use a test token. WB runs a sandbox only for *Content*, *Prices and Discounts*, *Marketplace* and *Questions and Feedbacks*; Chat and Finance operations stop with an error in the sandbox.

## Operations

**Feedback** (*Questions and Feedbacks*): Get Many (processed or not, by product and period), Get Many Archived, Get, Count Unanswered, Answer (2 to 5000 characters), Edit Answer (WB allows one edit within 60 days).

**Question** (*Questions and Feedbacks*): Get Many (at most 10 000), Get, Count Unanswered, Answer (also replaces an answer), Reject (hides the question; WB requires a text), Mark as Viewed.

**Chat** (*Buyers Chat*): Get Many (chats), Get Events (one page, or all with *Return All*; every item carries `next` for the next call), Send Message (text up to 1000 characters and JPEG, PNG or PDF files from binary fields, up to 5 MB each and 30 MB together; needs the chat's `replySign`), Download File (a file or image of a message as binary data).

**Product** (*Content*): Get Many (filters: text, photos, subjects, brands, labels), Get (by WB article `nmID` or seller article, exact match only).

**Price** (*Prices and Discounts*): Get Many, Update (up to 1000 products, in fields or as JSON; returns `uploadID`), Get Upload Status (processed or pending upload, with the errors of products).

**Warehouse** (*Marketplace*): Get Many. **Stock** (*Marketplace*): Get, Update (up to 1000 sizes, 0 to 100 000 each), Delete (irreversible). Sizes are identified by `chrtID` from the product card.

**Order (FBS)** (*Marketplace*): Get New, Get Many (at most 30 days per request), Get Statuses (up to 1000 orders).

**Finance** (*Finance*): Get Balance.

Lists return one item per element. All operations accept several input items, support *Continue On Fail* and keep item pairing. A date without a time zone is read in the workflow time zone.

### Example: an AI Agent answers feedbacks

1. **Wildberries Trigger**, event *New Feedback*, poll every 15 minutes or more.
2. **AI Agent** with a chat model and a prompt such as "Write a polite answer to this feedback in Russian, 2 to 4 sentences: {{ $json.text }} Pros: {{ $json.pros }} Cons: {{ $json.cons }} Rating: {{ $json.productValuation }}".
3. **Wildberries**, *Feedback → Answer*, Feedback ID `{{ $('Wildberries Trigger').item.json.id }}`, Text `{{ $json.output }}`.

Add a human check (for example a Telegram approval) before step 3 if answers must be reviewed.

## Wildberries Trigger

Events: **New Feedback**, **New Question** (unanswered ones), **New Chat Message** (option *Only Buyer Messages*, on by default), **New FBS Order**.

- Each poll sends exactly one request to WB.
- The first poll after activation only remembers the position and starts nothing, so the history is not replayed. After that, only items not seen before start the workflow; the trigger remembers the last 1000 IDs and a time mark.
- *Fetch Test Event* returns the newest item even if it is not new, to show the data. If there is none yet, it says so.
- New Feedback and New Question read the newest unanswered items (option *Items per Poll*, 500 by default). A feedback with only a rating counts as processed in WB and does not start the trigger. A feedback that gets an answer before the next poll is not reported.
- New Chat Message follows the `next` position of the chat event stream.

Choose the poll interval by the limits: with a basic token at least 12 minutes for feedbacks and questions and 1 hour for the chat. If WB answers "too many requests", the trigger fails at once with a hint instead of waiting.

## Rate limits

Limits per seller account, from the WB API docs. A request that WB answers with 4xx counts as 10 requests in Marketplace methods.

| Methods | Personal token | Basic token |
| --- | --- | --- |
| Questions and Feedbacks (all methods) | 3 per second, burst 6 | 5 per hour, burst 1 |
| Buyer chat: chats, events, send message | 10 per 10 s | 1 per hour |
| Buyer chat: download file | 10 per 10 s | 10 per hour |
| Prices and Discounts (all methods) | 10 per 6 s, burst 5 | 4 per hour, burst 1 |
| Product cards list | 80 per minute | 80 per minute |
| Warehouses, stocks, FBS orders | 300 per minute | 300 per minute |
| Stock delete | 10 per minute | 10 per minute |
| Balance | 1 per minute | 1 per 24 hours |
| Credential test (`/ping`) | 3 per 30 s | 3 per 30 s |

In the sandbox: 1 request per second per category.

How the node handles errors:

- 429: if WB asks to wait 10 seconds or less (`X-Ratelimit-Retry`), the node waits and repeats, at most twice. A longer wait fails at once with the time to wait (and a hint about the personal token if the token is basic).
- Other 4xx are never repeated.
- 5xx: reads are repeated twice (after 1 and 3 seconds); writes are not repeated.
- WB answers errors in several shapes, sometimes with HTTP 200 and `error: true`; the node shows the WB text and the request ID.

## Limits of Wildberries worth knowing

- Feedback answers and question answers go through WB moderation before they are published.
- An answer to a feedback or a question can be edited once within 60 days, and not while it is under moderation. WB accepts such an edit and keeps the old text, so Edit Answer reads the answer first and refuses when WB marks it as not editable.
- A section can be closed for a seller account even when the token has its category: WB then answers 401 "Access denied". If the credential test succeeds, the token is fine.
- WB does not check the feedback ID of Answer: a wrong ID gives no error.
- Stock Update: WB itself does not check parameter names; the node checks `chrtId` and `amount` before sending.
- Price updates are processed later; use Get Upload Status with the returned `uploadID`.
- A new product card syncs with prices and stocks for up to 30 minutes.
- FBS orders: Get Many returns orders of the last 3 months without status; use Get Statuses for the status.

## Request label

Every request of the node, the trigger and the credential test carries the header `User-Agent: Hubris (n8n-nodes-wildberries; +https://hubris.pro)`. Wildberries counts the sellers who use a service by this label, which Hubris, the maintainer of the package, needs for the WB catalog of business solutions. The header carries no data about you or your account; your token goes only to Wildberries.

## Checked against the live API

Every operation was run through a real n8n against the WB API in December 2026: reads on a live seller account (feedbacks, questions, chats and events, prices, warehouses, FBS orders, balance), writes in the WB sandbox (product cards, price upload and its status, stocks), and on the live account answers to feedbacks and a question, an answer edit and a chat message. The trigger was checked in manual mode for every event and in active mode, including rate-limit errors of a basic token. Download File was not checked live: the test account had no chat attachments.

## Compatibility

Requires n8n 1.x or later. Node.js 22 or newer.

## Maintainer

Developed and maintained by [Wildbots](https://wildbots.ru), the team behind [Hubris](https://hubris.pro). The source lives in our GitHub organization [hubris-pro](https://github.com/hubris-pro).

## License

MIT
