# AI features

An event's name and description can be written from the organiser's rough notes, in English or German, with "Write from notes" above the event form. The AI uses only what is in the notes, lists what they leave open, and saves nothing: a person checks the text first. An event can also have a version in each of the website's languages, translated by the AI or written by hand; visitors see the one in their language, and the organiser is told when the original has changed since. The AI features are off, and hidden on the website, until a model is set, with one of these in the `.env` file:

- **Claude:** `ANTHROPIC_API_KEY`, billed to your own account. `AI_MODEL` picks another model than Claude Opus 5.5.
- **Any server with an OpenAI-compatible API,** such as [Ollama](https://ollama.com) on your own machine: `AI_BASE_URL` (such as `http://localhost:11434/v1`; from Docker, an address the container can reach) and `AI_MODEL`, plus `AI_API_KEY` if the server needs one. `AI_REASONING_EFFORT=none` makes small local reasoning models answer in seconds. They write less well than Claude.

What the model gets depends on the feature: the organiser's notes or the event's text for writing and translating, the organisation's sales figures for questions about sales, what the public page says for visitors' questions, and a group's figures for orders worth a look. Doorline never adds buyers' names or email addresses. What people type into a question or notes is sent as it is. Doorline doesn't store questions and answers; how long the model's provider keeps them is up to its terms.

## Checking the AI's answers

The [tests](development.md#checks) never ask a real model. These do: they put the questions organisers and visitors ask to the model set in the `.env` file, through the API, and check the answers. The figures have to be right and looked up, nothing may be made up when the page or the report doesn't say, and buyers' names stay out.

```bash
cd server && set -a && . ../.env && set +a && AI_EVAL=1 \
  TEST_DATABASE_URL=postgres://doorline:doorline@localhost:5435/doorline_test \
  TEST_REDIS_URL=redis://localhost:6381/1 go test -count=1 -v -run ModelEval ./internal/httpapi
```

With Claude, a run of about 20 questions should cost well under a dollar of your own credit. Run it after changing a prompt or the model. Answers vary, so look at what failed before blaming the change. Small local models don't pass everything: `qwen3.5:9b` answers visitors well, but sometimes skips reading an event's report, and its German is weaker.
