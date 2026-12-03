import { BookOpen, LifeBuoy, LogOut, MessageSquare, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import type { User } from '../../shared/types';

interface Props {
  user: User;
  onSignOut: () => void;
  onNew: () => void;
  onDesign: () => void;
  onChat: () => void;
  chatOpen: boolean;
  aiProvider: string | null;
}

export default function Navbar({ user, onSignOut, onNew, onDesign, onChat, chatOpen, aiProvider }: Props) {
  const lead = user.role === 'TEAM_LEAD';
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center gap-3 px-4 py-2.5">
        <div className="flex items-center gap-2 font-semibold">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-white"><LifeBuoy className="h-5 w-5" /></span>
          Smart Support
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button onClick={onDesign} className="flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50">
            <BookOpen className="h-4 w-4" /> System Design &amp; Q&amp;A
          </button>
          <button onClick={onChat} aria-pressed={chatOpen}
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium ${chatOpen ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-300 hover:bg-slate-50'}`}>
            <MessageSquare className="h-4 w-4" /> Ask AI
            <span title={aiProvider ? `Using ${aiProvider}` : 'Deterministic parser (no API key)'}>
              <Sparkles className={`h-3.5 w-3.5 ${aiProvider ? 'text-indigo-500' : 'text-slate-400'}`} />
            </span>
          </button>
          <button onClick={onNew} className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700">
            <Plus className="h-4 w-4" /> New Request
          </button>

          <div className="ml-1 flex items-center gap-2 border-l border-slate-200 pl-3">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-800 text-xs font-bold text-white" aria-hidden>{user.avatar}</span>
            <div className="leading-tight">
              <div className="text-sm font-semibold">{user.name}</div>
              <div className={`flex items-center gap-1 text-[11px] font-medium ${lead ? 'text-indigo-700' : 'text-slate-500'}`}>
                {lead && <ShieldCheck className="h-3 w-3" />} {lead ? 'Team Lead' : 'Support Agent'}
              </div>
            </div>
            <button onClick={onSignOut} className="ml-1 flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-medium hover:bg-slate-50">
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
