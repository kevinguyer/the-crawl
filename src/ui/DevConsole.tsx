import { useEffect, useRef, useState } from 'preact/hooks';
import { runDevCommand, type DevContext } from '../app/devCommands';
import { consoleOpen } from './signals';

interface Line {
  id: number;
  kind: 'in' | 'out';
  text: string;
}

let nextLineId = 1;

export function DevConsole({ ctx }: { ctx: DevContext }) {
  const open = consoleOpen.value;
  const [lines, setLines] = useState<Line[]>([
    { id: 0, kind: 'out', text: 'Developer console. Type help. Close with ` or Esc.' },
  ]);
  const [value, setValue] = useState('');
  const history = useRef<string[]>([]);
  const historyAt = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const outRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const el = outRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  if (!open) return null;

  const submit = async () => {
    const text = value.trim();
    if (!text) return;
    setValue('');
    history.current.push(text);
    historyAt.current = history.current.length;
    const echo: Line = { id: nextLineId++, kind: 'in', text };
    setLines((prev) => [...prev, echo]);
    const out = await runDevCommand(text, ctx);
    if (out) {
      const line: Line = { id: nextLineId++, kind: 'out', text: out };
      setLines((prev) => [...prev, line].slice(-200));
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Enter') {
      e.preventDefault();
      void submit();
    } else if (e.code === 'Escape') {
      consoleOpen.value = false;
    } else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      e.preventDefault();
      const h = history.current;
      if (h.length === 0) return;
      const delta = e.code === 'ArrowUp' ? -1 : 1;
      historyAt.current = Math.max(0, Math.min(h.length, historyAt.current + delta));
      setValue(h[historyAt.current] ?? '');
    }
  };

  return (
    <div class="devconsole">
      <div class="devconsole-out" ref={outRef}>
        {lines.map((l) => (
          <pre key={l.id} class={`devconsole-${l.kind}`}>
            {l.kind === 'in' ? `> ${l.text}` : l.text}
          </pre>
        ))}
      </div>
      <div class="devconsole-in">
        <span>&gt;</span>
        <input
          ref={inputRef}
          value={value}
          spellcheck={false}
          autocomplete="off"
          aria-label="Developer console command"
          onInput={(e) => setValue((e.target as HTMLInputElement).value)}
          onKeyDown={onKeyDown}
        />
      </div>
    </div>
  );
}
