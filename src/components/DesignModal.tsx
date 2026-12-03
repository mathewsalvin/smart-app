import type { ReactNode } from 'react';
import design from '../../DESIGN.md?raw';
import { Modal } from './ui';

const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
    p.startsWith('**') && p.length > 4 ? <strong key={i}>{p.slice(2, -2)}</strong>
    : p.startsWith('`') && p.length > 2 ? <code key={i} className="rounded bg-slate-100 px-1 font-mono text-[0.9em]">{p.slice(1, -1)}</code>
    : <span key={i}>{p}</span>);

/** Renders DESIGN.md (the single source of truth) with a tiny block-level markdown pass. */
function Doc({ source }: { source: string }) {
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    const items = list;
    out.push(<ul key={out.length} className="my-2 list-disc space-y-1 pl-5">{items.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    list = [];
  };
  for (const line of source.split('\n')) {
    if (/^\s*[-*] /.test(line)) { list.push(line.replace(/^\s*[-*] /, '')); continue; }
    flush();
    if (line.startsWith('# ')) out.push(<h1 key={out.length} className="mb-2 text-xl font-bold">{inline(line.slice(2))}</h1>);
    else if (line.startsWith('## ')) out.push(<h2 key={out.length} className="mb-1 mt-5 text-base font-semibold text-indigo-900">{inline(line.slice(3))}</h2>);
    else if (line.startsWith('### ')) out.push(<h3 key={out.length} className="mt-3 font-semibold">{inline(line.slice(4))}</h3>);
    else if (line.trim()) out.push(<p key={out.length} className="my-1.5">{inline(line)}</p>);
  }
  flush();
  return <>{out}</>;
}

export default function DesignModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="System Design & Q&A" onClose={onClose} wide>
      <div className="max-h-[70vh] overflow-y-auto pr-2 text-sm leading-relaxed text-slate-700"><Doc source={design} /></div>
    </Modal>
  );
}
