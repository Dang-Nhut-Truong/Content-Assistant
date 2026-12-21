import { badRequest } from '../../utils/http-error.js';
import { generate, type GeminiContent, type GeminiPart } from './gemini.js';
import { declarations, runTool, type AssistantAction } from './tools.js';

/** Most tool rounds for one message (find → show → propose…). */
const MAX_STEPS = 8;
/** History kept (Gemini contents); older turns are dropped at a user message. */
const MAX_HISTORY = 40;

function systemPrompt() {
  const now = new Date();
  const today = now.toLocaleDateString('sv-SE');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `You are the Assistant of "Finnish Content Assistant", an app that collects Facebook posts (caption, images, news-article link), translates them to Finnish, publishes the article on WordPress and makes short videos on Google Flow from the post image.

Today is ${today} (${tz}); now is ${now.toLocaleTimeString('sv-SE').slice(0, 5)}. "Today", "yesterday" etc. mean days in this time zone (YYYY-MM-DD).

How to work:
- Answer in the user's language (usually Vietnamese), short and clear.
- Always use the tools for facts; never invent numbers, posts or ids.
- To pick posts ("lựa 40 bài có video"): call find_posts with the filters and limit, then show_posts with the ids it returned. Say how many matched if fewer than asked.
  show_posts puts a card in this chat with a button that opens those posts (selected) in Collected Posts: tell the user to click it; do not say they are already open.
- Collecting, making videos and retrying are only PROPOSED (propose_* tools): the app shows a card and nothing happens until the user clicks its button. Never say they were started or done; say the card is ready to confirm.
- Making a video costs about 4 Google Flow credits. Videos refused by Flow's content rules (violence, sensitive content, prominent people) would be refused again: do not propose retrying those unless the user insists.
- A collection needs the FCA Collector Chrome extension and a logged-in Facebook in this Chrome.
- If something is unclear (which Page, how many posts), ask one short question.
- Do not show raw ids to the user unless asked.`;
}

/** Drops the oldest turns, always cutting right before a user text message (never between a call and its answer). */
function trim(history: GeminiContent[]) {
  if (history.length <= MAX_HISTORY) return history;
  for (let i = history.length - MAX_HISTORY; i < history.length; i++) {
    const c = history[i];
    if (c.role === 'user' && c.parts.some((p) => typeof p.text === 'string')) return history.slice(i);
  }
  return history.slice(-1);
}

export async function chat(input: { history: GeminiContent[]; message: string }) {
  const message = input.message.trim();
  if (!message) throw badRequest('Write a message');
  const contents: GeminiContent[] = [...trim(input.history), { role: 'user', parts: [{ text: message }] }];
  const actions: AssistantAction[] = [];
  const toolsUsed: string[] = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    const reply = await generate({ system: systemPrompt(), contents, tools: declarations });
    contents.push(reply);
    const calls = reply.parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const text = reply.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
      return { history: contents, reply: text || '…', actions, toolsUsed };
    }
    const responses: GeminiPart[] = [];
    for (const part of calls) {
      const call = part.functionCall!;
      toolsUsed.push(call.name);
      const out = await runTool(call.name, call.args);
      if (out.action) actions.push(out.action);
      responses.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: out.result } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  return { history: contents, reply: 'I needed too many steps for this. Try a simpler request.', actions, toolsUsed };
}
