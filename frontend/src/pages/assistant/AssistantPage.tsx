import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bot, Clapperboard, Download, Eraser, ListChecks, RefreshCw, Send, User } from 'lucide-react';
import { Button, Card, PageHeader } from '@/components/ui';
import { FLOW_STATUS_KEY } from '@/components/videos/FlowVideoBar';
import { useTranslators } from '@/hooks/useTranslators';
import { makeVideos, startFlowRun } from '@/lib/flowVideo';
import { ASSISTANT_CHAT_KEY, MAKE_VIDEOS_KEY, PICKED_POSTS_KEY, PICKED_SELECTION_KEY, WP_SITE_KEY } from '@/lib/storageKeys';
import { errorMessage, get, post } from '@/services/api';
import { sendToExtension } from '@/pages/posts/AutoCollectPanel';
import type { CollectJob, WordPressSite } from '@/types';

type Action =
  | { type: 'posts'; title: string; postIds: string[] }
  | { type: 'collect'; pageUrl: string; pageName: string | null; count: number; makeVideos: boolean; publishWordpress: boolean }
  | { type: 'makeVideos'; postIds: string[] }
  | { type: 'retryVideos'; videoIds: string[] };

interface Turn {
  role: 'user' | 'assistant';
  text: string;
  actions?: (Action & { done?: string })[];
  error?: boolean;
}

interface Chat {
  /** Gemini conversation (with tool calls), sent back on each message. */
  history: unknown[];
  turns: Turn[];
}

interface ChatReply {
  history: unknown[];
  reply: string;
  actions: Action[];
}

const EXAMPLES = [
  'Hôm nay collect được bao nhiêu bài, bao nhiêu bài có video?',
  'Lựa cho tôi 40 bài collect hôm nay có video',
  'Video nào lỗi mà nên thử lại? Chuẩn bị retry giúp tôi',
  'Bài nào hôm nay chưa có video? Làm video cho chúng',
  'Collect 20 bài từ nguồn mới nhất, có làm video',
];

function loadChat(): Chat {
  try {
    const c = JSON.parse(localStorage.getItem(ASSISTANT_CHAT_KEY) ?? '') as Chat;
    if (Array.isArray(c.history) && Array.isArray(c.turns)) return c;
  } catch {
    /* new chat */
  }
  return { history: [], turns: [] };
}

/** The AI Assistant: ask in plain words; it looks things up and prepares actions you confirm. */
export function AssistantPage() {
  const status = useQuery({ queryKey: ['assistant', 'status'], queryFn: () => get<{ configured: boolean; model: string }>('/assistant/status') });
  const [chat, setChat] = useState<Chat>(loadChat);
  const [text, setText] = useState('');
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Keep the browser copy small: the server only reads the last turns anyway
    localStorage.setItem(ASSISTANT_CHAT_KEY, JSON.stringify({ history: chat.history.slice(-60), turns: chat.turns.slice(-80) }));
  }, [chat]);

  const send = useMutation({
    mutationFn: (message: string) => post<ChatReply>('/assistant/chat', { message, history: chat.history }),
    onMutate: (message) => setChat((c) => ({ ...c, turns: [...c.turns, { role: 'user', text: message }] })),
    onSuccess: (r) => setChat((c) => ({ history: r.history, turns: [...c.turns, { role: 'assistant', text: r.reply, actions: r.actions }] })),
    onError: (err) => setChat((c) => ({ ...c, turns: [...c.turns, { role: 'assistant', text: errorMessage(err), error: true }] })),
  });

  useEffect(() => {
    // Braces: newer Chrome returns a Promise from scrollIntoView, which must not become the effect's cleanup
    void bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.turns.length, send.isPending]);

  const submit = (e?: FormEvent, value = text) => {
    e?.preventDefault();
    const message = value.trim();
    if (!message || send.isPending) return;
    setText('');
    send.mutate(message);
  };
  const markDone = (turn: number, index: number, done: string) =>
    setChat((c) => ({
      ...c,
      turns: c.turns.map((t, i) => (i === turn ? { ...t, actions: t.actions?.map((a, j) => (j === index ? { ...a, done } : a)) } : t)),
    }));

  return (
    <>
      <PageHeader
        title="Assistant"
        description="Ask in your own words: find and pick posts, numbers for a day, prepare collections, videos and retries. Actions run only when you click their button."
        actions={
          chat.turns.length > 0 && (
            <Button variant="ghost" icon={<Eraser className="size-4" />} onClick={() => setChat({ history: [], turns: [] })} disabled={send.isPending}>
              New chat
            </Button>
          )
        }
      />
      {status.data && !status.data.configured ? (
        <Card className="p-6 text-sm text-slate-600">
          The Assistant needs a Gemini API key: add <code className="rounded bg-slate-100 px-1">GEMINI_API_KEY</code> to <code className="rounded bg-slate-100 px-1">backend/.env</code> (from aistudio.google.com/apikey) and restart the backend.
        </Card>
      ) : (
        <Card className="flex h-[calc(100vh-13rem)] min-h-[28rem] flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {chat.turns.length === 0 && (
              <div className="mx-auto max-w-xl space-y-3 py-6 text-center">
                <Bot className="mx-auto size-8 text-brand-500" />
                <p className="text-sm text-slate-500">Try one of these:</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {EXAMPLES.map((ex) => (
                    <button key={ex} type="button" onClick={() => submit(undefined, ex)} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:border-brand-300 hover:bg-brand-50">
                      {ex}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {chat.turns.map((t, i) => (
              <div key={i} className={`flex gap-3 ${t.role === 'user' ? 'flex-row-reverse' : ''}`}>
                <div className={`flex size-7 shrink-0 items-center justify-center rounded-full ${t.role === 'user' ? 'bg-slate-200 text-slate-600' : 'bg-brand-100 text-brand-700'}`}>
                  {t.role === 'user' ? <User className="size-4" /> : <Bot className="size-4" />}
                </div>
                <div className={`max-w-[80%] space-y-2 ${t.role === 'user' ? 'items-end text-right' : ''}`}>
                  <div
                    className={`inline-block whitespace-pre-wrap rounded-2xl px-4 py-2 text-left text-sm ${t.role === 'user' ? 'bg-brand-600 text-white' : t.error ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-800'}`}
                  >
                    {renderText(t.text)}
                  </div>
                  {t.actions?.map((a, j) => <ActionCard key={j} action={a} onDone={(done) => markDone(i, j, done)} />)}
                </div>
              </div>
            ))}
            {send.isPending && (
              <div className="flex items-center gap-3 text-sm text-slate-400">
                <div className="flex size-7 items-center justify-center rounded-full bg-brand-100 text-brand-700"><Bot className="size-4" /></div>
                Thinking…
              </div>
            )}
            <div ref={bottom} />
          </div>
          <form onSubmit={submit} className="flex gap-2 border-t border-slate-100 p-3">
            <input className="field flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask the Assistant… e.g. “lựa 40 bài có video”" disabled={send.isPending} autoFocus />
            <Button type="submit" icon={<Send className="size-4" />} loading={send.isPending} disabled={!text.trim()}>Send</Button>
          </form>
        </Card>
      )}
    </>
  );
}

/** **bold** in answers. */
function renderText(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : part));
}

function ActionCard({ action, onDone }: { action: Action & { done?: string }; onDone: (done: string) => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { engine } = useTranslators();
  const wpSites = useQuery({ queryKey: ['wordpress', 'sites'], queryFn: () => get<WordPressSite[]>('/wordpress/sites'), enabled: action.type === 'collect' });

  const run = useMutation({
    mutationFn: async (): Promise<string> => {
      if (action.type === 'collect') {
        const savedSite = localStorage.getItem(WP_SITE_KEY);
        const site = wpSites.data?.find((s) => s.id === savedSite) ?? wpSites.data?.[0];
        const { job, token } = await post<{ job: CollectJob; token: string }>('/collector/jobs', {
          pageUrl: action.pageUrl,
          count: action.count,
          targetLanguage: 'fi',
          requireArticle: true,
          language: 'auto',
          autoTranslate: true,
          translator: engine,
          wpSiteId: action.publishWordpress && site ? site.id : null,
          makeVideos: action.makeVideos,
        });
        try {
          await sendToExtension(job, token);
        } catch (err) {
          await post(`/collector/jobs/${job.id}/cancel`).catch(() => undefined);
          throw err;
        }
        if (action.makeVideos) localStorage.setItem(MAKE_VIDEOS_KEY, '1');
        qc.invalidateQueries({ queryKey: ['collect-jobs'] });
        return 'Collection started in a new Facebook tab';
      }
      if (action.type === 'makeVideos') {
        const r = await makeVideos(action.postIds);
        qc.invalidateQueries({ queryKey: FLOW_STATUS_KEY });
        return r.queued ? `${r.queued} video(s) queued — making them on Google Flow` : 'No video queued';
      }
      if (action.type === 'retryVideos') {
        let ok = 0;
        for (const id of action.videoIds) {
          await post(`/videos/${id}/retry`).then(() => ok++).catch(() => undefined);
        }
        if (ok) await startFlowRun();
        qc.invalidateQueries({ queryKey: FLOW_STATUS_KEY });
        return `${ok} video(s) queued again`;
      }
      return '';
    },
    onSuccess: (msg) => {
      toast.success(msg);
      onDone(msg);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const box = 'rounded-xl border border-slate-200 bg-white p-3 text-left text-sm shadow-sm';
  const done = action.done && <p className="text-xs font-medium text-emerald-700">✓ {action.done}</p>;

  if (action.type === 'posts') {
    const open = () => {
      sessionStorage.setItem(PICKED_POSTS_KEY, JSON.stringify(action.postIds));
      // A fresh open selects all the picked posts again (forget the last choice on this list)
      sessionStorage.removeItem(PICKED_SELECTION_KEY);
      navigate('/posts?picked=1');
    };
    return (
      <div className={box}>
        <p className="mb-2 flex items-center gap-2 font-medium text-slate-800"><ListChecks className="size-4 text-brand-600" /> {action.title}</p>
        <Button size="sm" onClick={open}>Open {action.postIds.length} post(s) in Collected Posts</Button>
      </div>
    );
  }
  if (action.type === 'collect') {
    return (
      <div className={box}>
        <p className="flex items-center gap-2 font-medium text-slate-800"><Download className="size-4 text-brand-600" /> Collect {action.count} post(s)</p>
        <p className="mt-1 break-all text-xs text-slate-500">{action.pageName ? `${action.pageName} · ` : ''}{action.pageUrl}</p>
        <p className="mt-1 text-xs text-slate-500">
          {action.publishWordpress ? 'Publish on WordPress' : 'No WordPress'} · {action.makeVideos ? 'Make videos on Google Flow' : 'No videos'}
        </p>
        <div className="mt-2">{done || <Button size="sm" loading={run.isPending} onClick={() => run.mutate()}>Start collecting</Button>}</div>
      </div>
    );
  }
  if (action.type === 'makeVideos') {
    return (
      <div className={box}>
        <p className="flex items-center gap-2 font-medium text-slate-800"><Clapperboard className="size-4 text-brand-600" /> Make {action.postIds.length} video(s) on Google Flow</p>
        <p className="mt-1 text-xs text-slate-500">About {action.postIds.length * 4} Flow credits. Keep a Flow tab open on the account with credits.</p>
        <div className="mt-2">{done || <Button size="sm" loading={run.isPending} onClick={() => run.mutate()}>Make videos</Button>}</div>
      </div>
    );
  }
  return (
    <div className={box}>
      <p className="flex items-center gap-2 font-medium text-slate-800"><RefreshCw className="size-4 text-brand-600" /> Retry {action.videoIds.length} failed video(s)</p>
      <p className="mt-1 text-xs text-slate-500">About {action.videoIds.length * 4} Flow credits (less if a video is found in its earlier Flow project).</p>
      <div className="mt-2">{done || <Button size="sm" loading={run.isPending} onClick={() => run.mutate()}>Retry videos</Button>}</div>
    </div>
  );
}
